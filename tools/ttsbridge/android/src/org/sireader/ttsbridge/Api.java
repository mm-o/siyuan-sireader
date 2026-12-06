package org.sireader.ttsbridge;

import android.util.Log;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/** 路由与业务：/health /engines /voices /tts */
final class Api implements HttpServer.Handler {
    private static final String TAG = "SiReaderTTS";
    static final String APP_ID = "org.sireader.ttsbridge";
    static final String APP_VERSION = "0.1.0";
    static final int API_VERSION = 1;

    private final EngineHub hub;
    private final HttpServer server;

    Api(EngineHub hub, HttpServer server) {
        this.hub = hub;
        this.server = server;
    }

    @Override
    public HttpServer.Response handle(HttpServer.Request req) throws BridgeException {
        String path = req.path == null ? "/" : req.path;
        if (path.length() > 1 && path.endsWith("/")) path = path.substring(0, path.length() - 1);
        switch (path) {
            case "/health":
                return health(req);
            case "/engines":
                return engines(req);
            case "/voices":
                return voices(req);
            case "/tts":
                return tts(req);
            case "/":
                return HttpServer.Response.json(200, new Json.Obj()
                        .put("app", APP_ID)
                        .put("version", APP_VERSION)
                        .put("apiVersion", API_VERSION)
                        .put("endpoints", "/health /engines /voices /tts")
                        .toString());
            default:
                throw new BridgeException(404, "not_found", "没有该接口：" + path);
        }
    }

    private HttpServer.Response health(HttpServer.Request req) throws BridgeException {
        if (!"GET".equals(req.method) && !"HEAD".equals(req.method)) {
            throw new BridgeException(400, "bad_request", "请用 GET");
        }
        String json = new Json.Obj()
                .put("ok", true)
                .put("app", APP_ID)
                .put("version", APP_VERSION)
                .put("apiVersion", API_VERSION)
                .put("port", server.port())
                .put("sdk", android.os.Build.VERSION.SDK_INT)
                .put("defaultEngine", hub.defaultEngine())
                .put("defaultEngineLabel", hub.engineLabel(hub.defaultEngine()))
                .toString();
        return HttpServer.Response.json(200, json);
    }

    private HttpServer.Response engines(HttpServer.Request req) throws BridgeException {
        String def = hub.defaultEngine();
        Json.Arr arr = new Json.Arr();
        for (android.speech.tts.TextToSpeech.EngineInfo info : hub.engineInfos()) {
            arr.add(new Json.Obj()
                    .put("name", info.name)
                    .put("label", info.label == null ? info.name : info.label)
                    .put("isDefault", info.name.equals(def))
                    .toString());
        }
        String json = new Json.Obj()
                .put("defaultEngine", def)
                .put("defaultEngineLabel", hub.engineLabel(def))
                .raw("engines", arr.toString())
                .toString();
        return HttpServer.Response.json(200, json);
    }

    private HttpServer.Response voices(HttpServer.Request req) throws BridgeException {
        String engine = req.query.get("engine");
        return HttpServer.Response.json(200, hub.voicesJson(engine));
    }

    private HttpServer.Response tts(HttpServer.Request req) throws BridgeException {
        String method = req.method == null ? "" : req.method;
        if (!"POST".equals(method) && !"GET".equals(method)) {
            throw new BridgeException(400, "bad_request", "请用 POST（body 为纯文本）或 GET（?text=）");
        }
        String text;
        if ("POST".equals(method)) {
            text = req.textBody();
            if (text == null || text.trim().isEmpty()) {
                throw new BridgeException(400, "bad_request", "请求体为空");
            }
        } else {
            text = req.query.get("text");
            if (text == null || text.trim().isEmpty()) {
                throw new BridgeException(400, "bad_request", "缺少 text 参数");
            }
        }

        String engine = trimmed(req.query.get("engine"));
        String voice = trimmed(req.query.get("voice"));
        String locale = trimmed(req.query.get("locale"));
        float rate = num(req.query.get("rate"), 1.0f);
        float pitch = num(req.query.get("pitch"), 1.0f);
        float volume = num(req.query.get("volume"), 1.0f);
        // sampleRate 参数在 v1 中接受但忽略（保留原生采样率）
        num(req.query.get("sampleRate"), 0f);

        long start = System.currentTimeMillis();
        WavUtil.Pcm pcm = hub.synthesize(text, engine, voice, locale, rate, pitch, volume);
        byte[] wav = WavUtil.wrap(pcm.data, pcm.sampleRate);

        Map<String, String> extra = new LinkedHashMap<>();
        extra.put("X-Engine", engine == null || engine.isEmpty() ? hub.defaultEngine() : engine);
        extra.put("X-Voice", voice == null ? "" : voice);
        extra.put("X-Sample-Rate", String.valueOf(pcm.sampleRate));
        extra.put("X-Audio-Duration-Ms", String.valueOf(pcm.durationMs()));
        extra.put("X-Elapsed-Ms", String.valueOf(System.currentTimeMillis() - start));
        Log.i(TAG, "tts ok voice=" + (voice == null ? "" : voice) + " bytes=" + wav.length
                + " ms=" + pcm.durationMs());
        return HttpServer.Response.wav(wav, extra);
    }

    private static String trimmed(String v) {
        return v == null ? null : v.trim();
    }

    private static float num(String v, float def) {
        if (v == null || v.trim().isEmpty()) return def;
        try {
            float f = Float.parseFloat(v.trim());
            if (Float.isNaN(f) || Float.isInfinite(f)) return def;
            return f;
        } catch (NumberFormatException e) {
            return def;
        }
    }
}
