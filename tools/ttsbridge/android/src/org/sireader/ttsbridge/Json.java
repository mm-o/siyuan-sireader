package org.sireader.ttsbridge;

/** 极简 JSON 文本构造：只需拼装与转义，不引入任何依赖。 */
final class Json {
    private Json() {}

    static String esc(String s) {
        if (s == null) return "null";
        StringBuilder b = new StringBuilder(s.length() + 8);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                default:
                    if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
                    else b.append(c);
            }
        }
        return b.toString();
    }

    static String str(String s) { return s == null ? "null" : "\"" + esc(s) + "\""; }

    /** 数量有限的键值拼装器 */
    static final class Obj {
        private final StringBuilder b = new StringBuilder("{");
        private boolean first = true;

        private StringBuilder sep() {
            if (!first) b.append(',');
            first = false;
            return b;
        }

        Obj put(String k, String v) { sep().append(str(k)).append(':').append(str(v)); return this; }
        Obj put(String k, long v) { sep().append(str(k)).append(':').append(v); return this; }
        Obj put(String k, double v) { sep().append(str(k)).append(':').append(v); return this; }
        Obj put(String k, boolean v) { sep().append(str(k)).append(':').append(v ? "true" : "false"); return this; }
        Obj raw(String k, String rawJson) { sep().append(str(k)).append(':').append(rawJson == null ? "null" : rawJson); return this; }

        @Override public String toString() { return b.toString() + "}"; }
    }

    /** 数组拼装器，元素是已序列化的 JSON 文本 */
    static final class Arr {
        private final StringBuilder b = new StringBuilder("[");
        private boolean first = true;

        Arr add(String rawJson) {
            if (!first) b.append(',');
            first = false;
            b.append(rawJson == null ? "null" : rawJson);
            return this;
        }

        boolean isEmpty() { return first; }
        @Override public String toString() { return b.toString() + "]"; }
    }
}
