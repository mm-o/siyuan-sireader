package org.sireader.ttsbridge;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

/** 单页 UI：状态、启停、打开系统 TTS 设置、忽略电池优化、复制地址。 */
public final class MainActivity extends Activity {
    private TextView status;
    private TextView detail;
    private Button toggle;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            render();
            handler.postDelayed(this, 1000);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ScrollView scroll = new ScrollView(this);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(20);
        root.setPadding(pad, pad, pad, pad);
        scroll.addView(root);

        TextView title = new TextView(this);
        title.setText("思阅朗读桥");
        title.setTextSize(22);
        title.setGravity(Gravity.START);
        root.addView(title);

        TextView sub = new TextView(this);
        sub.setText("把手机系统 TTS 暴露成本机 HTTP 接口，供思阅插件朗读使用。数据不出本机。");
        sub.setTextSize(13);
        sub.setPadding(0, dp(6), 0, dp(16));
        root.addView(sub);

        status = new TextView(this);
        status.setTextSize(15);
        status.setPadding(0, 0, 0, dp(4));
        root.addView(status);

        detail = new TextView(this);
        detail.setTextSize(13);
        detail.setPadding(0, 0, 0, dp(16));
        root.addView(detail);

        toggle = addButton(root, "启动服务", v -> {
            if (BridgeService.isRunning()) {
                stopService(new Intent(this, BridgeService.class));
                Toast.makeText(this, "已停止", Toast.LENGTH_SHORT).show();
            } else {
                Intent i = new Intent(this, BridgeService.class);
                i.putExtra("port", BridgeService.DEFAULT_PORT);
                if (Build.VERSION.SDK_INT >= 26) startForegroundService(i);
                else startService(i);
                Toast.makeText(this, "正在启动…", Toast.LENGTH_SHORT).show();
            }
            handler.postDelayed(this::render, 400);
        });

        addButton(root, "打开系统 TTS 设置", v -> openTtsSettings());
        addButton(root, "忽略电池优化（保持后台）", v -> requestIgnoreBattery());
        addButton(root, "复制接口地址", v -> {
            int p = BridgeService.port();
            String url = "http://127.0.0.1:" + (p > 0 ? p : BridgeService.DEFAULT_PORT);
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("tts-bridge", url));
            Toast.makeText(this, "已复制：" + url, Toast.LENGTH_SHORT).show();
        });
        addButton(root, "在思阅里检测（说明）", v -> Toast.makeText(this,
                "打开思源 → 思阅设置 → 朗读 → 「本机系统 TTS」，点「检测设备」即可。", Toast.LENGTH_LONG).show());

        setContentView(scroll);
        handler.post(ticker);
    }

    @Override
    protected void onResume() {
        super.onResume();
        render();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(ticker);
        super.onDestroy();
    }

    private Button addButton(LinearLayout parent, String label, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(10);
        b.setLayoutParams(lp);
        b.setOnClickListener(l);
        parent.addView(b);
        return b;
    }

    private void render() {
        boolean running = BridgeService.isRunning();
        int p = BridgeService.port();
        toggle.setText(running ? "停止服务" : "启动服务");
        if (running) {
            status.setText("运行中 · 127.0.0.1:" + p);
            String def = Settings.Secure.getString(getContentResolver(), "tts_default_synth");
            StringBuilder sb = new StringBuilder();
            sb.append("系统默认 TTS 引擎：").append(def == null || def.isEmpty() ? "(未设置)" : def).append('\n');
            sb.append("引擎名称：").append(BridgeService.engineLabel()).append('\n');
            sb.append("接口：http://127.0.0.1:").append(p)
                    .append("  (/health /engines /voices /tts)");
            detail.setText(sb.toString());
        } else {
            status.setText("未运行");
            detail.setText(BridgeService.lastError() + "\n\n" +
                    "提示：启动后请到「系统 TTS 设置」确认默认引擎与发音人已安装；\n" +
                    "若华为/小米限制后台，请一并允许自启动与后台运行。");
        }
    }

    private void openTtsSettings() {
        String[] actions = {
                "com.android.settings.TTS_SETTINGS",
                Settings.ACTION_SETTINGS
        };
        for (String a : actions) {
            try {
                Intent i = new Intent(a);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
                return;
            } catch (Throwable ignored) {
            }
        }
        Toast.makeText(this, "无法打开系统设置", Toast.LENGTH_SHORT).show();
    }

    private void requestIgnoreBattery() {
        try {
            Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:" + getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (Throwable t) {
            try {
                startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (Throwable t2) {
                Toast.makeText(this, "无法打开电池优化设置", Toast.LENGTH_SHORT).show();
            }
        }
    }

    private int dp(int v) {
        return Math.round(getResources().getDisplayMetrics().density * v);
    }
}
