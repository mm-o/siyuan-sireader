package org.sireader.ttsbridge;

import android.util.Log;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UnsupportedEncodingException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 极小 HTTP/1.1 服务端（仅 loopback）：一行请求 + 头部 + 可选 body，响应后即关闭连接。
 * 负责 Host/Origin 校验、CORS 头、OPTIONS 预检，业务交给 {@link Api}。
 */
final class HttpServer {
    private static final String TAG = "SiReaderTTS";
    private static final int MAX_HEAD = 8192;
    private static final int MAX_BODY = 16384;
    private static final int SO_TIMEOUT_MS = 15000;

    private static final Pattern ORIGIN_OK =
            Pattern.compile("^http://(127\\.0\\.0\\.1|localhost|\\[::1\\])(:\\d+)?$");
    private static final Pattern HOST_OK =
            Pattern.compile("^(127\\.0\\.0\\.1|localhost|\\[::1\\])(:\\d+)?$");
    private static final String EXPOSE =
            "X-Api-Version, X-Engine, X-Voice, X-Sample-Rate, X-Audio-Duration-Ms, X-Elapsed-Ms";

    interface Handler {
        Response handle(Request req) throws BridgeException;
    }

    static final class Request {
        String method = "";
        String path = "/";
        final Map<String, String> query = new LinkedHashMap<>();
        final Map<String, String> headers = new LinkedHashMap<>();
        byte[] body = new byte[0];

        String header(String name) {
            return headers.get(name.toLowerCase(Locale.ROOT));
        }

        String textBody() {
            return new String(body, StandardCharsets.UTF_8);
        }
    }

    static final class Response {
        int status;
        String contentType;
        final Map<String, String> headers = new LinkedHashMap<>();
        byte[] body = new byte[0];

        static Response json(int status, String json) {
            Response r = new Response();
            r.status = status;
            r.contentType = "application/json; charset=utf-8";
            r.body = json.getBytes(StandardCharsets.UTF_8);
            return r;
        }

        static Response wav(byte[] wav, Map<String, String> extra) {
            Response r = new Response();
            r.status = 200;
            r.contentType = "audio/wav";
            r.body = wav;
            if (extra != null) r.headers.putAll(extra);
            return r;
        }

        static Response empty(int status) {
            Response r = new Response();
            r.status = status;
            return r;
        }
    }

    private final AtomicBoolean running = new AtomicBoolean(false);
    private volatile ServerSocket serverSocket;
    private volatile ExecutorService pool;
    private volatile int port;

    boolean isRunning() {
        return running.get() && serverSocket != null && !serverSocket.isClosed();
    }

    int port() {
        return port;
    }

    synchronized void start(int wantedPort, Handler handler) throws IOException {
        stop();
        ServerSocket ss = new ServerSocket();
        ss.setReuseAddress(true);
        ss.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), wantedPort), 16);
        serverSocket = ss;
        port = ss.getLocalPort();
        pool = Executors.newCachedThreadPool(r -> {
            Thread t = new Thread(r, "tts-http-" + System.nanoTime() % 1000);
            t.setDaemon(true);
            return t;
        });
        running.set(true);
        Thread accept = new Thread(() -> acceptLoop(ss, handler), "tts-http-accept");
        accept.setDaemon(true);
        accept.start();
        Log.i(TAG, "http listening on 127.0.0.1:" + port);
    }

    synchronized void stop() {
        running.set(false);
        ServerSocket ss = serverSocket;
        serverSocket = null;
        if (ss != null) {
            try {
                ss.close();
            } catch (IOException ignored) {
            }
        }
        ExecutorService p = pool;
        pool = null;
        if (p != null) p.shutdownNow();
    }

    private void acceptLoop(ServerSocket ss, Handler handler) {
        while (running.get() && !ss.isClosed()) {
            Socket sock;
            try {
                sock = ss.accept();
            } catch (SocketTimeoutException e) {
                continue;
            } catch (IOException e) {
                if (running.get()) Log.w(TAG, "accept: " + e);
                break;
            }
            ExecutorService p = pool;
            if (p == null) {
                closeQuietly(sock);
                continue;
            }
            try {
                p.execute(() -> handleConn(sock, handler));
            } catch (Throwable t) {
                closeQuietly(sock);
            }
        }
        Log.i(TAG, "http accept loop ended");
    }

    private void handleConn(Socket sock, Handler handler) {
        String origin = "";
        String path = "-";
        int status = 0;
        long start = System.currentTimeMillis();
        try {
            sock.setSoTimeout(SO_TIMEOUT_MS);
            sock.setTcpNoDelay(true);
            InputStream in = new BufferedInputStream(sock.getInputStream(), 4096);
            OutputStream out = new BufferedOutputStream(sock.getOutputStream(), 8192);

            Request req;
            try {
                req = readRequest(in);
            } catch (BridgeException e) {
                writeError(out, e, "");
                Log.w(TAG, "bad request: " + e.getMessage());
                return;
            }
            origin = req.header("origin") == null ? "" : req.header("origin").trim();
            path = req.path;

            Response resp;
            try {
                checkHost(req);
                checkOrigin(origin);
                if ("OPTIONS".equals(req.method)) {
                    resp = Response.empty(204);
                } else {
                    resp = handler.handle(req);
                }
            } catch (BridgeException e) {
                resp = errorToResponse(e);
            } catch (Throwable t) {
                Log.e(TAG, "internal: " + t, t);
                resp = errorToResponse(new BridgeException(500, "internal", "内部错误：" + t));
            }
            status = resp.status;
            writeResponse(out, resp, origin);
        } catch (Throwable t) {
            Log.w(TAG, "conn: " + t);
        } finally {
            closeQuietly(sock);
            Log.i(TAG, "origin=" + origin + " path=" + path + " status=" + status
                    + " elapsed=" + (System.currentTimeMillis() - start) + "ms");
        }
    }

    private static void checkHost(Request req) throws BridgeException {
        String host = req.header("host");
        if (host == null || host.trim().isEmpty()) {
            throw new BridgeException(403, "bad_host", "缺少 Host 头");
        }
        Matcher m = HOST_OK.matcher(host.trim().toLowerCase(Locale.ROOT));
        if (!m.matches()) {
            throw new BridgeException(403, "bad_host", "拒绝非本机 Host：" + host);
        }
    }

    private static void checkOrigin(String origin) throws BridgeException {
        if (origin == null || origin.isEmpty() || "null".equals(origin)) {
            if ("null".equals(origin)) {
                throw new BridgeException(403, "bad_origin", "拒绝 opaque origin");
            }
            return;
        }
        if (!ORIGIN_OK.matcher(origin).matches()) {
            throw new BridgeException(403, "bad_origin", "拒绝外部 origin：" + origin);
        }
    }

    private static Request readRequest(InputStream in) throws BridgeException {
        byte[] head;
        try {
            head = readHead(in);
        } catch (IOException e) {
            throw new BridgeException(400, "bad_request", "读取请求失败：" + e);
        }
        if (head == null) throw new BridgeException(400, "bad_request", "空请求");
        String text = new String(head, StandardCharsets.ISO_8859_1);
        String[] lines = text.split("\r\n");
        if (lines.length == 0 || lines[0].isEmpty()) {
            throw new BridgeException(400, "bad_request", "请求行缺失");
        }
        Request req = new Request();
        String[] parts = lines[0].split(" ");
        if (parts.length < 3) throw new BridgeException(400, "bad_request", "请求行格式错误");
        req.method = parts[0].toUpperCase(Locale.ROOT);
        String target = parts[1];
        for (int i = 1; i < lines.length; i++) {
            String line = lines[i];
            if (line.isEmpty()) continue;
            int idx = line.indexOf(':');
            if (idx <= 0) continue;
            String k = line.substring(0, idx).trim().toLowerCase(Locale.ROOT);
            String v = line.substring(idx + 1).trim();
            req.headers.put(k, v);
        }
        int q = target.indexOf('?');
        req.path = q < 0 ? target : target.substring(0, q);
        if (q >= 0) parseQuery(target.substring(q + 1), req.query);

        String cl = req.header("content-length");
        if (cl != null) {
            int len;
            try {
                len = Integer.parseInt(cl.trim());
            } catch (NumberFormatException e) {
                throw new BridgeException(400, "bad_request", "Content-Length 非法");
            }
            if (len < 0) throw new BridgeException(400, "bad_request", "Content-Length 非法");
            if (len > MAX_BODY) throw new BridgeException(413, "text_too_long", "请求体过大");
            if (len > 0) {
                byte[] body = new byte[len];
                int read = 0;
                try {
                    while (read < len) {
                        int n = in.read(body, read, len - read);
                        if (n < 0) break;
                        read += n;
                    }
                } catch (IOException e) {
                    throw new BridgeException(400, "bad_request", "读取请求体失败");
                }
                if (read < len) throw new BridgeException(400, "bad_request", "请求体不完整");
                req.body = body;
            }
        }
        return req;
    }

    private static byte[] readHead(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream(1024);
        int state = 0;
        while (true) {
            int b = in.read();
            if (b < 0) return buf.size() == 0 ? null : buf.toByteArray();
            buf.write(b);
            if ((state == 0 || state == 2) && b == '\r') state++;
            else if ((state == 1 || state == 3) && b == '\n') {
                state++;
                if (state == 4) return buf.toByteArray();
            } else state = (b == '\r') ? 1 : 0;
            if (buf.size() > MAX_HEAD) throw new IOException("请求头过大");
        }
    }

    private static void parseQuery(String qs, Map<String, String> out) {
        for (String pair : qs.split("&")) {
            if (pair.isEmpty()) continue;
            int eq = pair.indexOf('=');
            String k = eq < 0 ? pair : pair.substring(0, eq);
            String v = eq < 0 ? "" : pair.substring(eq + 1);
            try {
                k = URLDecoder.decode(k, "UTF-8");
                v = URLDecoder.decode(v, "UTF-8");
            } catch (UnsupportedEncodingException ignored) {
            } catch (IllegalArgumentException ignored) {
            }
            if (!out.containsKey(k)) out.put(k, v);
        }
    }

    private static void writeError(OutputStream out, BridgeException e, String origin) {
        try {
            writeResponse(out, errorToResponse(e), origin);
        } catch (IOException ignored) {
        }
    }

    static Response errorToResponse(BridgeException e) {
        Json.Obj obj = new Json.Obj()
                .put("error", e.code == null ? "internal" : e.code)
                .put("message", e.getMessage() == null ? "" : e.getMessage());
        if (e.detail != null) obj.put("detail", e.detail);
        Response r = Response.json(e.status <= 0 ? 500 : e.status, obj.toString());
        if (e.retryAfter > 0) r.headers.put("Retry-After", String.valueOf(e.retryAfter));
        return r;
    }

    private static void writeResponse(OutputStream out, Response resp, String origin) throws IOException {
        StringBuilder sb = new StringBuilder(256);
        sb.append("HTTP/1.1 ").append(resp.status).append(' ').append(reason(resp.status)).append("\r\n");
        if (resp.contentType != null) {
            sb.append("Content-Type: ").append(resp.contentType).append("\r\n");
        }
        sb.append("Content-Length: ").append(resp.body == null ? 0 : resp.body.length).append("\r\n");
        String allowOrigin = (origin == null || origin.isEmpty() || "null".equals(origin)) ? "*" : origin;
        sb.append("Access-Control-Allow-Origin: ").append(allowOrigin).append("\r\n");
        sb.append("Vary: Origin\r\n");
        sb.append("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n");
        sb.append("Access-Control-Allow-Headers: Content-Type\r\n");
        sb.append("Access-Control-Allow-Private-Network: true\r\n");
        sb.append("Access-Control-Max-Age: 600\r\n");
        sb.append("Access-Control-Expose-Headers: ").append(EXPOSE).append("\r\n");
        sb.append("X-Api-Version: 1\r\n");
        sb.append("Cache-Control: no-store\r\n");
        for (Map.Entry<String, String> h : resp.headers.entrySet()) {
            sb.append(h.getKey()).append(": ").append(h.getValue()).append("\r\n");
        }
        sb.append("Connection: close\r\n\r\n");
        out.write(sb.toString().getBytes(StandardCharsets.ISO_8859_1));
        if (resp.body != null && resp.body.length > 0) out.write(resp.body);
        out.flush();
    }

    private static String reason(int status) {
        switch (status) {
            case 200: return "OK";
            case 204: return "No Content";
            case 400: return "Bad Request";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 409: return "Conflict";
            case 413: return "Payload Too Large";
            case 415: return "Unsupported Media Type";
            case 500: return "Internal Server Error";
            case 502: return "Bad Gateway";
            case 503: return "Service Unavailable";
            case 504: return "Gateway Timeout";
            default: return "Status";
        }
    }

    private static void closeQuietly(Socket s) {
        try {
            s.close();
        } catch (Throwable ignored) {
        }
    }
}
