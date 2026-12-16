package de.lupzn.spoolcore;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** The page translates a failed read by its code, so every reason needs one the page knows. */
public class ReasonCodeTest {

    @Test
    public void everyReasonHasTheCodeThePageExpects() {
        assertEquals("too_short", BambuTag.Reason.TOO_SHORT.code);
        assertEquals("not_bambu", BambuTag.Reason.NOT_BAMBU.code);
        assertEquals("no_mifare", BambuTag.Reason.NO_MIFARE.code);
        assertEquals("no_keys", BambuTag.Reason.UNREADABLE.code);
    }

    @Test
    public void thePageKnowsEveryCode() throws Exception {
        Path chip = Paths.get("..", "..", "web", "view-chip.js");
        String src = new String(Files.readAllBytes(chip), StandardCharsets.UTF_8);
        Matcher m = Pattern.compile("const ERRORS = \\[([^\\]]*)\\]").matcher(src);
        if (!m.find()) {
            throw new AssertionError("ERRORS list not found in view-chip.js");
        }
        for (BambuTag.Reason r : BambuTag.Reason.values()) {
            if (!m.group(1).contains("'" + r.code + "'")) {
                throw new AssertionError("view-chip.js does not know " + r.code);
            }
        }
    }
}
