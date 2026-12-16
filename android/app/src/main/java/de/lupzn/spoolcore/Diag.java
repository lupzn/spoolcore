package de.lupzn.spoolcore;

import java.util.ArrayList;
import java.util.List;

/**
 * Small event log for what happens around a chip scan. The phone is never on a cable, so the app
 * sends these lines to the stock server, where they can be read (data/app-log.jsonl).
 */
final class Diag {

    static final int MAX = 200;

    private final ArrayList<String> pending = new ArrayList<>();
    private int seq;

    /** One event as a JSON object: running number, time, name, detail. */
    synchronized void add(String event, String detail) {
        pending.add("{\"n\":" + (++seq) + ",\"t\":" + System.currentTimeMillis() + ",\"e\":" + quote(event) + ",\"d\":" + quote(detail) + "}");
        trim();
    }

    /** Events not uploaded yet. They are gone from the log unless {@link #putBack} returns them. */
    synchronized List<String> take() {
        List<String> out = new ArrayList<>(pending);
        pending.clear();
        return out;
    }

    /** The upload failed: keep the events for the next try, in front of newer ones. */
    synchronized void putBack(List<String> events) {
        pending.addAll(0, events);
        trim();
    }

    private void trim() {
        while (pending.size() > MAX) {
            pending.remove(0);
        }
    }

    static String quote(String s) {
        if (s == null) {
            return "\"\"";
        }
        StringBuilder sb = new StringBuilder(s.length() + 2).append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"':
                    sb.append("\\\"");
                    break;
                case '\\':
                    sb.append("\\\\");
                    break;
                case '\n':
                    sb.append("\\n");
                    break;
                case '\r':
                    sb.append("\\r");
                    break;
                case '\t':
                    sb.append("\\t");
                    break;
                default:
                    if (c < 0x20) {
                        sb.append(String.format("\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
            }
        }
        return sb.append('"').toString();
    }
}
