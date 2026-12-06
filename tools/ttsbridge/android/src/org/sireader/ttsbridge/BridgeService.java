package org.sireader.ttsbridge;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

import java.io.IOException;

/**
 * 前台服务：持有引擎池与 HTTP 服务，进程被杀时由系统拉起（START_STICKY）。
 */
public final class BridgeService extends Service {
    private static final String TAG = "SiReaderTTS";
    private static final String CHANNEL_ID = "bridge";
    private static final int NOTIF_ID = 1001;
    static final int DEFAULT_PORT = 18606;
    private static final int PORT_TRIES = 5;

    private static volatile BridgeService instance;

    private EngineHub hub;
    private HttpServer server;
    private volatile int actualPort = -1;
    private volatile String lastError = "";

    static boolean isRunning() {
        BridgeService s = instance;
        return s != null && s.server != null && s.server.isRunning();
    }

    static int port() {
        BridgeService s = instance;
        return s == null ? -1 : s.actualPort;
    }

    static String lastError() {
        BridgeService s = instance;
        return s == null ? "服务未启动" : s.lastError;
    }

    static String engineLabel() {
        BridgeService s = instance;
        if (s == null || s.hub == null) return "";
        String def = s.hub.defaultEngine();
        return def.isEmpty() ? "(系统默认)" : s.hub.engineLabel(def);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        hub = new EngineHub(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startForegroundCompat();
        if (server != null && server.isRunning()) {
            return START_STICKY;
        }
        server = new HttpServer();
        Api api = new Api(hub, server);
        int base = intent == null ? DEFAULT_PORT : intent.getIntExtra("port", DEFAULT_PORT);
        IOException last = null;
        for (int i = 0; i < PORT_TRIES; i++) {
            int p = base + i;
            try {
                server.start(p, api);
                actualPort = p;
                lastError = "";
                last = null;
                break;
            } catch (IOException e) {
                last = e;
                Log.w(TAG, "bind " + p + " failed: " + e);
            }
        }
        if (last != null) {
            actualPort = -1;
            lastError = "端口被占用，无法启动：" + last.getMessage();
            Log.e(TAG, lastError);
        } else {
            Log.i(TAG, "bridge ready on 127.0.0.1:" + actualPort
                    + " defaultEngine=" + engineLabel());
        }
        updateNotification();
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        Log.i(TAG, "service destroy");
        if (server != null) server.stop();
        if (hub != null) hub.shutdownAll();
        instance = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void startForegroundCompat() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "朗读桥", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("本机 TTS 朗读桥运行状态");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        Notification n = buildNotification();
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIF_ID, n);
        }
    }

    private void updateNotification() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) nm.notify(NOTIF_ID, buildNotification());
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, flags);
        String title = "朗读桥已运行";
        String text = actualPort > 0
                ? "http://127.0.0.1:" + actualPort + " · " + engineLabel()
                : lastError;
        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
        b.setContentTitle(title)
                .setContentText(text)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setOngoing(true)
                .setContentIntent(pi);
        if (Build.VERSION.SDK_INT >= 26) b.setShowWhen(false);
        return b.build();
    }
}
