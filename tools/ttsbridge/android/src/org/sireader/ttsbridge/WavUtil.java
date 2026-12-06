package org.sireader.ttsbridge;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;

/**
 * WAV 规整：把各引擎产出的文件统一解析为 16bit 单声道 PCM，并可拼装标准 44 字节头。
 * 不假设头长为 44 字节，逐个 chunk 解析。
 */
final class WavUtil {
    private WavUtil() {}

    static final class Pcm {
        final byte[] data;      // 16bit little-endian mono
        final int sampleRate;

        Pcm(byte[] data, int sampleRate) {
            this.data = data;
            this.sampleRate = sampleRate;
        }

        int durationMs() {
            int bytesPerSec = sampleRate * 2;
            return bytesPerSec <= 0 ? 0 : (int) (data.length * 1000L / bytesPerSec);
        }
    }

    static Pcm read(File file) throws BridgeException {
        byte[] all;
        try {
            try (RandomAccessFile raf = new RandomAccessFile(file, "r")) {
                long len = raf.length();
                if (len <= 0 || len > 64L * 1024 * 1024) {
                    throw new BridgeException(502, "synth_failed", "引擎没有产出音频");
                }
                all = new byte[(int) len];
                raf.readFully(all);
            }
        } catch (IOException e) {
            throw new BridgeException(502, "synth_failed", "读取合成音频失败", e.toString());
        }
        if (all.length < 12
                || !new String(all, 0, 4, StandardCharsets.US_ASCII).equals("RIFF")
                || !new String(all, 8, 4, StandardCharsets.US_ASCII).equals("WAVE")) {
            // 少数引擎直接吐裸 PCM，这里按 16bit 单声道 24k 兜底
            return new Pcm(all, 24000);
        }

        int format = 1;
        int channels = 1;
        int sampleRate = 24000;
        int bits = 16;
        int dataOffset = -1;
        int dataLength = 0;

        int pos = 12;
        while (pos + 8 <= all.length) {
            String id = new String(all, pos, 4, StandardCharsets.US_ASCII);
            int size = le32(all, pos + 4);
            int body = pos + 8;
            if (size < 0) break;
            if (id.equals("fmt ") && body + 16 <= all.length) {
                format = le16(all, body);
                channels = Math.max(1, le16(all, body + 2));
                sampleRate = le32(all, body + 4);
                bits = le16(all, body + 14);
                if (format == 0xFFFE && size >= 26) {
                    // WAVE_FORMAT_EXTENSIBLE：子格式 GUID 前两字节即真实 format
                    format = le16(all, body + 24);
                }
            } else if (id.equals("data")) {
                dataOffset = body;
                dataLength = Math.min(size, all.length - body);
                if (dataLength <= 0) dataLength = all.length - body;
            }
            int advance = body + size + (size & 1);
            if (advance <= pos) break;
            pos = advance;
        }

        if (dataOffset < 0 || dataLength <= 0) {
            throw new BridgeException(500, "unsupported_format", "合成结果里没有音频数据");
        }
        if (sampleRate <= 0) {
            throw new BridgeException(500, "unsupported_format", "合成结果采样率非法");
        }

        int bytesPerSample = Math.max(1, bits / 8);
        int frames = dataLength / (bytesPerSample * channels);
        byte[] out = new byte[frames * 2];

        if (format == 1 && bits == 16 && channels == 1) {
            System.arraycopy(all, dataOffset, out, 0, frames * 2);
            return new Pcm(out, sampleRate);
        }

        for (int f = 0; f < frames; f++) {
            int sum = 0;
            for (int ch = 0; ch < channels; ch++) {
                int off = dataOffset + (f * channels + ch) * bytesPerSample;
                int s;
                if (format == 3 && bits == 32) {
                    int raw = le32(all, off);
                    float v = Float.intBitsToFloat(raw);
                    s = (int) Math.max(-32768f, Math.min(32767f, v * 32767f));
                } else if (bits == 16) {
                    s = (short) le16(all, off);
                } else if (bits == 8) {
                    s = (all[off] & 0xFF) - 128;
                    s = s * 256;
                } else if (bits == 24) {
                    int raw = (all[off] & 0xFF) | ((all[off + 1] & 0xFF) << 8) | ((all[off + 2] & 0xFF) << 16);
                    if ((raw & 0x800000) != 0) raw |= 0xFF000000;
                    s = raw >> 8;
                } else if (bits == 32) {
                    s = le32(all, off) >> 16;
                } else {
                    throw new BridgeException(500, "unsupported_format", "不支持的位深：" + bits);
                }
                sum += s;
            }
            int mixed = sum / channels;
            if (mixed > 32767) mixed = 32767;
            if (mixed < -32768) mixed = -32768;
            out[f * 2] = (byte) (mixed & 0xFF);
            out[f * 2 + 1] = (byte) ((mixed >> 8) & 0xFF);
        }
        return new Pcm(out, sampleRate);
    }

    static byte[] concat(java.util.List<Pcm> parts, int sampleRate) {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        for (Pcm p : parts) bos.write(p.data, 0, p.data.length);
        return wrap(bos.toByteArray(), sampleRate);
    }

    static byte[] wrap(byte[] pcm, int sampleRate) {
        int dataLen = pcm.length;
        byte[] wav = new byte[44 + dataLen];
        ascii(wav, 0, "RIFF");
        le32w(wav, 4, 36 + dataLen);
        ascii(wav, 8, "WAVE");
        ascii(wav, 12, "fmt ");
        le32w(wav, 16, 16);
        le16w(wav, 20, 1);
        le16w(wav, 22, 1);
        le32w(wav, 24, sampleRate);
        le32w(wav, 28, sampleRate * 2);
        le16w(wav, 32, 2);
        le16w(wav, 34, 16);
        ascii(wav, 36, "data");
        le32w(wav, 40, dataLen);
        System.arraycopy(pcm, 0, wav, 44, dataLen);
        return wav;
    }

    /** 供 App 内自测与调试：把 WAV 文件读成 PCM 供 AudioTrack 播放 */
    static byte[] readPcmRaw(File file) throws IOException {
        byte[] all = new byte[(int) file.length()];
        try (FileInputStream in = new FileInputStream(file)) {
            int read = 0;
            while (read < all.length) {
                int n = in.read(all, read, all.length - read);
                if (n <= 0) break;
                read += n;
            }
        }
        return all;
    }

    private static void ascii(byte[] b, int off, String s) {
        for (int i = 0; i < s.length(); i++) b[off + i] = (byte) s.charAt(i);
    }

    private static int le16(byte[] b, int off) {
        if (off + 2 > b.length) return 0;
        return (b[off] & 0xFF) | ((b[off + 1] & 0xFF) << 8);
    }

    private static int le32(byte[] b, int off) {
        if (off + 4 > b.length) return 0;
        return (b[off] & 0xFF) | ((b[off + 1] & 0xFF) << 8) | ((b[off + 2] & 0xFF) << 16) | ((b[off + 3] & 0xFF) << 24);
    }

    private static void le16w(byte[] b, int off, int v) {
        b[off] = (byte) (v & 0xFF);
        b[off + 1] = (byte) ((v >> 8) & 0xFF);
    }

    private static void le32w(byte[] b, int off, int v) {
        b[off] = (byte) (v & 0xFF);
        b[off + 1] = (byte) ((v >> 8) & 0xFF);
        b[off + 2] = (byte) ((v >> 16) & 0xFF);
        b[off + 3] = (byte) ((v >> 24) & 0xFF);
    }
}
