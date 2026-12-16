package de.lupzn.spoolcore;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Spools swapped in a slot, as the server lists them under /api/slot-changes, and which of them the phone still has
 * to show or take back. The server words the notification itself, in the language the app asked in.
 *
 * Plain Java plus org.json, so the unit test runs it without a phone.
 */
final class Changes {

    static final class Change {
        final String id;
        final String title;
        final String body;
        /** The spool a known chip put into the slot (only a confirmation is needed), or null: pick one. */
        final Long spoolId;

        Change(String id, String title, String body, Long spoolId) {
            this.id = id;
            this.title = title;
            this.body = body;
            this.spoolId = spoolId;
        }
    }

    private Changes() {
    }

    static List<Change> parse(String json) throws JSONException {
        JSONArray list = new JSONArray(json);
        List<Change> out = new ArrayList<>();
        for (int i = 0; i < list.length(); i++) {
            JSONObject c = list.getJSONObject(i);
            String id = c.optString("id", "");
            if (id.isEmpty()) {
                continue;
            }
            JSONObject note = c.optJSONObject("note");
            String title = note == null ? "" : note.optString("title", "");
            String body = note == null ? "" : note.optString("body", "");
            Long spool = c.isNull("spoolId") ? null : c.optLong("spoolId");
            out.add(new Change(id, title, body, spool));
        }
        return out;
    }

    /** What the phone has not shown yet. */
    static List<Change> fresh(List<Change> now, Set<String> shown) {
        List<Change> out = new ArrayList<>();
        for (Change c : now) {
            if (!shown.contains(c.id)) {
                out.add(c);
            }
        }
        return out;
    }

    /** Shown before but answered meanwhile (on the printer page, on another phone): take the notification back. */
    static Set<String> gone(List<Change> now, Set<String> shown) {
        Set<String> out = new LinkedHashSet<>(shown);
        for (Change c : now) {
            out.remove(c.id);
        }
        return out;
    }

    /** One notification per change, the same number every time it is shown or taken back. */
    static int notificationId(String changeId) {
        return 1000 + (changeId.hashCode() & 0xffff);
    }
}
