package org.sireader.ttsbridge;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Log;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.ReentrantLock;

/**
 * 系统 TTS 引擎池：负责枚举引擎/发音人、串行合成、WAV 规整。
 * 每个引擎包名对应一个 TextToSpeech 实例 + 一把锁（参数与合成不可并发切换）。
 */
final class EngineHub {
    private static final String TAG = "SiReaderTTS";
    private static final int INIT_TIMEOUT_MS = 8000;
    private static final int MAX_PENDING = 6;
    private static final int MAX_INFLIGHT = 2;
    private static final long IDLE_SHUTDOWN_MS = 10 * 60 * 1000L;

    private final Context ctx;
    private final Map<String, Slot> slots = new ConcurrentHashMap<>();
    private final Semaphore inflight = new Semaphore(MAX_INFLIGHT, true);
    private final AtomicInteger pending = new AtomicInteger(0);

    EngineHub(Context ctx) {
        this.ctx = ctx.getApplicationContext();
        Thread janitor = new Thread(() -> {
            while (true) {
                try {
                    Thread.sleep(60000);
                    long now = System.currentTimeMillis();
                    for (Map.Entry<String, Slot> e : slots.entrySet()) {
                        Slot s = e.getValue();
                        if (now - s.lastUsed > IDLE_SHUTDOWN_MS && s.lock.tryLock()) {
                            try {
                                if (now - s.lastUsed > IDLE_SHUTDOWN_MS) {
                                    if (s.tts != null) s.tts.shutdown();
                                    slots.remove(e.getKey());
                                }
                            } finally {
                                s.lock.unlock();
                            }
                        }
                    }
                } catch (InterruptedException ignored) {
                } catch (Throwable t) {
                    Log.w(TAG, "janitor: " + t);
                }
            }
        }, "tts-janitor");
        janitor.setDaemon(true);
        janitor.start();
    }

    void shutdownAll() {
        for (Slot s : slots.values()) {
            s.lock.lock();
            try {
                if (s.tts != null) s.tts.shutdown();
            } finally {
                s.lock.unlock();
            }
        }
        slots.clear();
    }

    private static final class Pending {
        final CountDownLatch done = new CountDownLatch(1);
        volatile int error = Integer.MIN_VALUE;
    }

    private static final class Slot {
        final String pkg;
        final CountDownLatch ready = new CountDownLatch(1);
        final ReentrantLock lock = new ReentrantLock();
        final Map<String, Pending> pendings = new ConcurrentHashMap<>();
        TextToSpeech tts;
        volatile boolean ok;
        volatile String error;
        volatile long lastUsed = System.currentTimeMillis();

        Slot(String pkg) {
            this.pkg = pkg;
        }
    }

    String defaultEngine() {
        try {
            String s = Settings.Secure.getString(ctx.getContentResolver(), "tts_default_synth");
            return s == null ? "" : s;
        } catch (Throwable t) {
            return "";
        }
    }

    String engineLabel(String pkg) {
        if (pkg == null || pkg.isEmpty()) return "系统默认引擎";
        for (TextToSpeech.EngineInfo info : engineInfos()) {
            if (pkg.equals(info.name)) return info.label == null ? pkg : info.label;
        }
        return pkg;
    }

    List<TextToSpeech.EngineInfo> engineInfos() {
        List<TextToSpeech.EngineInfo> list = new ArrayList<>();
        Map<String, TextToSpeech.EngineInfo> uniq = new LinkedHashMap<>();
        try {
            PackageManager pm = ctx.getPackageManager();
            Intent intent = new Intent(TextToSpeech.Engine.INTENT_ACTION_TTS_SERVICE);
            List<ResolveInfo> resolved;
            if (Build.VERSION.SDK_INT >= 33) {
                resolved = pm.queryIntentServices(intent, PackageManager.ResolveInfoFlags.of(0));
            } else {
                resolved = pm.queryIntentServices(intent, 0);
            }
            if (resolved != null) {
                for (ResolveInfo ri : resolved) {
                    if (ri.serviceInfo == null || ri.serviceInfo.packageName == null) continue;
                    String name = ri.serviceInfo.packageName;
                    if (uniq.containsKey(name)) continue;
                    TextToSpeech.EngineInfo info = new TextToSpeech.EngineInfo();
                    info.name = name;
                    String label;
                    try {
                        label = String.valueOf(ri.loadLabel(pm));
                    } catch (Throwable t) {
                        label = name;
                    }
                    info.label = label == null || label.isEmpty() ? name : label;
                    uniq.put(name, info);
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "query engines: " + t);
        }
        String def = defaultEngine();
        if (!def.isEmpty() && !uniq.containsKey(def)) {
            TextToSpeech.EngineInfo info = new TextToSpeech.EngineInfo();
            info.name = def;
            info.label = def;
            uniq.put(def, info);
        }
        list.addAll(uniq.values());
        Collections.sort(list, (a, b) -> String.valueOf(a.label).compareTo(String.valueOf(b.label)));
        return list;
    }

    private Slot slot(String requested) {
        String pkg = requested == null ? "" : requested.trim();
        if (pkg.isEmpty()) pkg = defaultEngine();
        String key = pkg.isEmpty() ? "<default>" : pkg;
        Slot existing = slots.get(key);
        if (existing != null) {
            existing.lastUsed = System.currentTimeMillis();
            return existing;
        }
        synchronized (slots) {
            Slot again = slots.get(key);
            if (again != null) return again;
            Slot s = new Slot(pkg);
            s.tts = new TextToSpeech(ctx, status -> {
                try {
                    if (status == TextToSpeech.SUCCESS) {
                        s.ok = true;
                        s.tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                            @Override public void onStart(String utteranceId) {}

                            @Override public void onDone(String utteranceId) {
                                Pending p = s.pendings.remove(utteranceId);
                                if (p != null) p.done.countDown();
                            }

                            @Override public void onError(String utteranceId) {
                                Pending p = s.pendings.remove(utteranceId);
                                if (p != null) {
                                    p.error = TextToSpeech.ERROR;
                                    p.done.countDown();
                                }
                            }

                            @Override public void onError(String utteranceId, int errorCode) {
                                Pending p = s.pendings.remove(utteranceId);
                                if (p != null) {
                                    p.error = errorCode;
                                    p.done.countDown();
                                }
                            }
                        });
                    } else {
                        s.ok = false;
                        s.error = "engine_init_failed";
                    }
                } finally {
                    s.ready.countDown();
                }
            }, pkg.isEmpty() ? null : pkg);
            slots.put(key, s);
            return s;
        }
    }

    private Slot awaitSlot(String requested) throws BridgeException {
        Slot s = slot(requested);
        try {
            if (!s.ready.await(INIT_TIMEOUT_MS, TimeUnit.MILLISECONDS)) {
                s.ok = false;
                s.error = "engine_init_failed";
                throw new BridgeException(503, "engine_init_failed", "引擎初始化超时：" + label(s.pkg));
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new BridgeException(503, "engine_init_failed", "引擎初始化被中断");
        }
        if (!s.ok) {
            slots.remove(s.pkg.isEmpty() ? "<default>" : s.pkg);
            throw new BridgeException(503, "engine_init_failed", "引擎无法初始化：" + label(s.pkg));
        }
        s.lastUsed = System.currentTimeMillis();
        return s;
    }

    private String label(String pkg) {
        return pkg == null || pkg.isEmpty() ? "系统默认引擎" : engineLabel(pkg);
    }

    /** /voices 结果：每个引擎一段 */
    String voicesJson(String requestedEngine) throws BridgeException {
        List<TextToSpeech.EngineInfo> infos = new ArrayList<>(engineInfos());
        String def = defaultEngine();
        if (requestedEngine != null && !requestedEngine.trim().isEmpty()) {
            List<TextToSpeech.EngineInfo> only = new ArrayList<>();
            for (TextToSpeech.EngineInfo info : infos) {
                if (info.name.equals(requestedEngine.trim())) only.add(info);
            }
            if (only.isEmpty()) {
                throw new BridgeException(404, "engine_not_found", "引擎未安装：" + requestedEngine);
            }
            infos = only;
        }

        Json.Arr engines = new Json.Arr();
        for (TextToSpeech.EngineInfo info : infos) {
            engines.add(voicesOfOne(info, def));
        }
        return new Json.Obj()
                .put("defaultEngine", def)
                .raw("engines", engines.toString())
                .toString();
    }

    private String voicesOfOne(TextToSpeech.EngineInfo info, String def) {
        Json.Obj obj = new Json.Obj()
                .put("name", info.name)
                .put("label", info.label == null ? info.name : info.label)
                .put("isDefault", info.name.equals(def));
        try {
            Slot s = awaitSlot(info.name);
            Set<Voice> voices;
            s.lock.lock();
            try {
                voices = s.tts.getVoices();
                if (voices == null || voices.isEmpty()) {
                    s.tts.setLanguage(Locale.getDefault());
                    voices = s.tts.getVoices();
                }
            } finally {
                s.lock.unlock();
            }
            Json.Arr arr = new Json.Arr();
            if (voices != null && !voices.isEmpty()) {
                List<Voice> sorted = new ArrayList<>(voices);
                Collections.sort(sorted, (a, b) -> String.valueOf(a.getName()).compareTo(String.valueOf(b.getName())));
                for (Voice v : sorted) {
                    Set<String> features = v.getFeatures();
                    boolean notInstalled = features != null && features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED);
                    boolean network;
                    try {
                        network = v.isNetworkConnectionRequired();
                    } catch (Throwable t) {
                        network = false;
                    }
                    Locale locale = v.getLocale();
                    arr.add(new Json.Obj()
                            .put("name", v.getName())
                            .put("locale", locale == null ? "" : locale.toLanguageTag())
                            .put("localeLabel", locale == null ? "" : locale.getDisplayName())
                            .put("network", network)
                            .put("notInstalled", notInstalled)
                            .put("quality", v.getQuality())
                            .put("latency", v.getLatency())
                            .toString());
                }
            } else {
                Set<Locale> langs;
                s.lock.lock();
                try {
                    langs = s.tts.getAvailableLanguages();
                } finally {
                    s.lock.unlock();
                }
                if (langs != null) {
                    for (Locale loc : langs) {
                        arr.add(new Json.Obj()
                                .put("name", "")
                                .put("locale", loc.toLanguageTag())
                                .put("localeLabel", loc.getDisplayName())
                                .put("network", false)
                                .put("notInstalled", false)
                                .put("quality", 0)
                                .put("latency", 0)
                                .toString());
                    }
                }
            }
            String defaultVoice = "";
            s.lock.lock();
            try {
                Voice dv = s.tts.getDefaultVoice();
                if (dv != null) defaultVoice = dv.getName();
            } finally {
                s.lock.unlock();
            }
            obj.put("ok", true).put("defaultVoice", defaultVoice).raw("voices", arr.toString());
        } catch (BridgeException e) {
            obj.put("ok", false).put("error", e.code).raw("voices", "[]");
        } catch (Throwable t) {
            obj.put("ok", false).put("error", "engine_init_failed").raw("voices", "[]");
        }
        return obj.toString();
    }

    /** 合成：返回单声道 16bit PCM WAV */
    WavUtil.Pcm synthesize(String text, String engine, String voiceName, String localeTag,
                           float rate, float pitch, float volume) throws BridgeException {
        if (text == null || text.trim().isEmpty()) {
            throw new BridgeException(400, "bad_request", "文本为空");
        }
        if (text.length() > 5000) {
            throw new BridgeException(413, "text_too_long", "单次合成文本超过 5000 字符");
        }
        if (pending.incrementAndGet() > MAX_PENDING) {
            pending.decrementAndGet();
            throw new BridgeException(503, "busy", "服务繁忙，请稍后重试", null, 1);
        }
        boolean acquired = false;
        try {
            acquired = inflight.tryAcquire(20, TimeUnit.SECONDS);
            if (!acquired) {
                throw new BridgeException(503, "busy", "服务繁忙，请稍后重试", null, 1);
            }
            Slot s = awaitSlot(engine);
            s.lock.lock();
            try {
                int r = s.tts.setSpeechRate(clamp(rate, 0.1f, 4.0f));
                if (r == TextToSpeech.ERROR) throw new BridgeException(502, "synth_failed", "设置语速失败");
                s.tts.setPitch(clamp(pitch, 0.25f, 4.0f));

                if (voiceName != null && !voiceName.trim().isEmpty()) {
                    Voice target = null;
                    Set<Voice> voices = s.tts.getVoices();
                    if (voices != null) {
                        for (Voice v : voices) {
                            if (voiceName.equals(v.getName())) {
                                target = v;
                                break;
                            }
                        }
                    }
                    if (target == null) {
                        throw new BridgeException(404, "voice_not_found", "该引擎没有此发音人：" + voiceName);
                    }
                    Set<String> features = target.getFeatures();
                    if (features != null && features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) {
                        throw new BridgeException(409, "voice_not_installed", "该发音人需要先在系统 TTS 设置中下载");
                    }
                    if (s.tts.setVoice(target) != TextToSpeech.SUCCESS) {
                        throw new BridgeException(404, "voice_not_found", "无法切换到该发音人：" + voiceName);
                    }
                } else if (localeTag != null && !localeTag.trim().isEmpty()) {
                    Locale loc = Locale.forLanguageTag(localeTag.trim());
                    int r2 = s.tts.setLanguage(loc);
                    if (r2 == TextToSpeech.LANG_MISSING_DATA || r2 == TextToSpeech.LANG_NOT_SUPPORTED) {
                        throw new BridgeException(400, "bad_request", "引擎不支持该语言：" + localeTag);
                    }
                }

                int maxChars = Math.min(500, Math.max(120, TextToSpeech.getMaxSpeechInputLength() - 8));
                List<String> parts = TextChunker.chunk(text, maxChars);
                if (parts.isEmpty()) throw new BridgeException(400, "bad_request", "文本为空");

                List<WavUtil.Pcm> pcms = new ArrayList<>();                int sampleRate = 0;
                long chars = 0;
                for (String part : parts) {
                    chars += part.length();
                    long timeout = Math.min(60000L, 10000L + 60L * Math.max(1, part.length()));
                    WavUtil.Pcm pcm = synthOne(s, part, timeout, volume);
                    if (sampleRate == 0) sampleRate = pcm.sampleRate;
                    else if (sampleRate != pcm.sampleRate) {
                        throw new BridgeException(500, "unsupported_format",
                                "引擎在分段间改变了采样率（" + sampleRate + " / " + pcm.sampleRate + "）");
                    }
                    pcms.add(pcm);
                }
                if (sampleRate <= 0) throw new BridgeException(502, "synth_failed", "没有产出音频");
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                for (WavUtil.Pcm p : pcms) bos.write(p.data, 0, p.data.length);
                byte[] only = bos.toByteArray();
                Log.i(TAG, "synth engine=" + label(s.pkg) + " voice=" + (voiceName == null ? "" : voiceName)
                        + " chars=" + chars + " parts=" + parts.size() + " sr=" + sampleRate + " ms=" + (only.length * 1000L / (sampleRate * 2)));
                return new WavUtil.Pcm(only, sampleRate);
            } finally {
                s.lock.unlock();
                s.lastUsed = System.currentTimeMillis();
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new BridgeException(503, "busy", "请求被中断");
        } finally {
            if (acquired) inflight.release();
            pending.decrementAndGet();
        }
    }

    private WavUtil.Pcm synthOne(Slot s, String part, long timeoutMs, float volume) throws BridgeException {
        File dir = new File(ctx.getCacheDir(), "tts");
        if (!dir.exists() && !dir.mkdirs()) {
            throw new BridgeException(500, "synth_failed", "无法创建临时目录");
        }
        File out = new File(dir, UUID.randomUUID().toString() + ".wav");
        String uid = UUID.randomUUID().toString();
        Pending p = new Pending();
        s.pendings.put(uid, p);
        try {
            Bundle params = new Bundle();
            params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, clamp(volume, 0f, 1f));
            int r = s.tts.synthesizeToFile(part, params, out, uid);
            if (r != TextToSpeech.SUCCESS) {
                throw new BridgeException(502, "synth_failed", "引擎拒绝合成（返回 " + r + "）");
            }
            boolean done;
            try {
                done = p.done.await(timeoutMs, TimeUnit.MILLISECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new BridgeException(504, "timeout", "合成被中断");
            }
            if (!done) {
                try {
                    s.tts.stop();
                } catch (Throwable ignored) {
                }
                throw new BridgeException(504, "timeout", "合成超时");
            }
            if (p.error != Integer.MIN_VALUE) {
                throw new BridgeException(502, "synth_failed", "引擎合成失败", "errorCode=" + p.error);
            }
            return WavUtil.read(out);
        } finally {
            s.pendings.remove(uid);
            //noinspection ResultOfMethodCallIgnored
            out.delete();
        }
    }

    private static float clamp(float v, float min, float max) {
        if (Float.isNaN(v)) return 1f;
        return Math.max(min, Math.min(max, v));
    }

    Map<String, String> health() {
        Map<String, String> m = new LinkedHashMap<>();
        m.put("defaultEngine", defaultEngine());
        return m;
    }
}
