package de.lupzn.spoolcore;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.util.List;

public class DiagTest {

    @Test
    public void quotesWhatWouldBreakJson() {
        assertEquals("\"a \\\"b\\\" c\\\\d\"", Diag.quote("a \"b\" c\\d"));
        assertEquals("\"line1\\nline2\\ttab\"", Diag.quote("line1\nline2\ttab"));
        assertEquals("\"\\u0001\"", Diag.quote("\u0001"));
        assertEquals("\"\"", Diag.quote(null));
    }

    @Test
    public void handsOutEventsOnceAndTakesThemBackAfterAFailedUpload() {
        Diag d = new Diag();
        d.add("tag", "uid=AA");
        d.add("read ok", "ms=80");
        List<String> first = d.take();
        assertEquals(2, first.size());
        assertTrue(first.get(0), first.get(0).contains("\"e\":\"tag\"") && first.get(0).contains("\"n\":1"));
        assertTrue(d.take().isEmpty());

        d.add("deliver", "sent");
        d.putBack(first);
        List<String> again = d.take();
        assertEquals(3, again.size());
        assertTrue("older events stay in front", again.get(0).contains("\"n\":1") && again.get(2).contains("\"n\":3"));
    }

    @Test
    public void keepsOnlyTheNewestEventsWhenNothingCanBeUploaded() {
        Diag d = new Diag();
        for (int i = 0; i < Diag.MAX + 50; i++) {
            d.add("e", "x");
        }
        List<String> all = d.take();
        assertEquals(Diag.MAX, all.size());
        assertTrue(all.get(all.size() - 1).contains("\"n\":" + (Diag.MAX + 50)));
    }
}
