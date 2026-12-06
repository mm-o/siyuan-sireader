package org.sireader.ttsbridge;

/** 长文本分句：优先在句末标点切，其次在句中停顿切，最后硬切。 */
final class TextChunker {
    private TextChunker() {}

    private static final String STRONG = "。！？；!?;\n\r";
    private static final String WEAK = "，、,：:";

    static java.util.List<String> chunk(String text, int max) {
        java.util.List<String> out = new java.util.ArrayList<>();
        if (text == null) return out;
        String rest = text.trim();
        if (rest.isEmpty()) return out;
        if (max < 40) max = 40;
        while (rest.length() > max) {
            int cut = -1;
            for (int i = max - 1; i >= Math.max(0, max / 3); i--) {
                if (STRONG.indexOf(rest.charAt(i)) >= 0) { cut = i + 1; break; }
            }
            if (cut < 0) {
                for (int i = max - 1; i >= Math.max(0, max / 3); i--) {
                    if (WEAK.indexOf(rest.charAt(i)) >= 0) { cut = i + 1; break; }
                }
            }
            if (cut < 0) cut = max;
            String seg = rest.substring(0, cut).trim();
            if (!seg.isEmpty()) out.add(seg);
            rest = rest.substring(cut).trim();
        }
        if (!rest.isEmpty()) out.add(rest);
        return out;
    }
}
