package de.lupzn.spoolcore;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

public class ChangesTest {

    private static final String LIST = "[{\"id\":\"w7\",\"slot\":\"ams3\",\"spoolId\":null,\"chip\":false,"
            + "\"note\":{\"title\":\"Slot 3: neue Rolle eingelegt\",\"body\":\"Generic PLA #3F5443. Tippe, um die Spule aus dem Lager zu wählen.\"}},"
            + "{\"id\":\"w8\",\"slot\":\"ams4\",\"spoolId\":1,\"chip\":true,"
            + "\"note\":{\"title\":\"Slot 4: Rolle erkannt\",\"body\":\"Spule #1, PLA Basic Schwarz. Bitte bestätigen.\"}}]";

    @Test
    public void readsWhatTheServerSaysAndWhetherOnlyAConfirmationIsNeeded() throws Exception {
        List<Changes.Change> list = Changes.parse(LIST);
        assertEquals(2, list.size());
        assertEquals("w7", list.get(0).id);
        assertEquals("Slot 3: neue Rolle eingelegt", list.get(0).title);
        assertNull("pick a spool", list.get(0).spoolId);
        assertEquals(Long.valueOf(1), list.get(1).spoolId);
        assertEquals("Spule #1, PLA Basic Schwarz. Bitte bestätigen.", list.get(1).body);
    }

    @Test
    public void anEmptyListAndEntriesWithoutIdGiveNothing() throws Exception {
        assertTrue(Changes.parse("[]").isEmpty());
        assertTrue(Changes.parse("[{\"slot\":\"ams1\"}]").isEmpty());
    }

    @Test
    public void onlyNewChangesAreShownAndAnsweredOnesAreTakenBack() throws Exception {
        List<Changes.Change> now = Changes.parse(LIST);
        Set<String> shown = new HashSet<>(Arrays.asList("w7", "w5"));
        List<Changes.Change> fresh = Changes.fresh(now, shown);
        assertEquals(1, fresh.size());
        assertEquals("w8", fresh.get(0).id);
        assertEquals(new HashSet<>(Arrays.asList("w5")), Changes.gone(now, shown));
    }

    @Test
    public void theSameChangeAlwaysGetsTheSameNotification() {
        assertEquals(Changes.notificationId("w7"), Changes.notificationId("w7"));
        assertTrue(Changes.notificationId("w7") >= 1000);
    }
}
