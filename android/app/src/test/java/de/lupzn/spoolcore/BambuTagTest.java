package de.lupzn.spoolcore;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import org.junit.Test;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

public class BambuTagTest {

    // uid, key of sector 0, 1, 2 and 15: reference values from Python's cryptography library (HKDF-SHA256)
    private static final String[][] VECTORS = {
            {"A34CC61C", "0700B2BDF55C", "F851647328BF", "15D35D3A9419", "FF52DA6124C9"},
            {"7AD43F1C", "7C6247A1F519", "EF436198CF7C", "9EB16AE63881", "56A426A90DD8"},
            {"00000000", "F050DDF30252", "FD81B584EDAE", "BB59BE29F68F", "B9747BC57CE0"}
    };
    private static final byte[] UID = bytes("A34CC61C");

    @Test
    public void derivesTheSameKeysAsTheReference() throws Exception {
        for (String[] v : VECTORS) {
            byte[][] keys = BambuTag.deriveKeys(bytes(v[0]));
            assertEquals(16, keys.length);
            assertEquals(v[1], BambuTag.hex(keys[0], 0, 6));
            assertEquals(v[2], BambuTag.hex(keys[1], 0, 6));
            assertEquals(v[3], BambuTag.hex(keys[2], 0, 6));
            assertEquals(v[4], BambuTag.hex(keys[15], 0, 6));
        }
    }

    @Test
    public void readsACleanCard() throws Exception {
        FakeCard card = new FakeCard(UID);
        BambuTag.Chip chip = BambuTag.readCard(UID, card);
        assertEquals("A34CC61C", chip.tagUid);
        assertEquals("A00-D0", chip.variantId);
        assertEquals("GFA00", chip.materialId);
        assertEquals("PLA", chip.type);
        assertEquals("PLA Basic", chip.detail);
        assertEquals("D1D3D5FF", chip.color);
        assertEquals(1000, chip.weight);
        assertEquals("14EB94D7B1224F9685CC1ECC6D82B44C", chip.trayUid);
        assertEquals("2025_01_07_13_10", chip.made);
        assertEquals(0, chip.retries);
        assertFalse("every sector gets its own key", card.wrongKeySeen);
    }

    /** A roll that sits badly on the phone drops single commands. One hiccup must not cost the whole scan. */
    @Test
    public void keepsReadingWhenACommandFailsOnce() throws Exception {
        FakeCard card = new FakeCard(UID);
        card.failAuths = 1;
        card.failReads = 1;
        BambuTag.Chip chip = BambuTag.readCard(UID, card);
        assertEquals("14EB94D7B1224F9685CC1ECC6D82B44C", chip.trayUid);
        assertEquals("D1D3D5FF", chip.color);
        assertTrue("the hiccups are counted for the log", chip.retries >= 2);
    }

    @Test
    public void aRollWithoutProductionDateStillReads() throws Exception {
        FakeCard card = new FakeCard(UID);
        card.deadSectors.add(3);
        BambuTag.Chip chip = BambuTag.readCard(UID, card);
        assertEquals("", chip.made);
        assertEquals("14EB94D7B1224F9685CC1ECC6D82B44C", chip.trayUid);
    }

    @Test
    public void aForeignCardIsNamedAsSuch() throws Exception {
        FakeCard card = new FakeCard(bytes("7AD43F1C")); // other keys than the UID we present
        try {
            BambuTag.readCard(UID, card);
            fail("a card with foreign keys must not read");
        } catch (BambuTag.ReadException e) {
            assertEquals(BambuTag.Reason.NOT_BAMBU, e.reason);
            assertTrue(e.diag, e.diag.contains("sector 0"));
        }
    }

    @Test
    public void aCardThatKeepsDroppingOutAsksForAnotherTry() throws Exception {
        FakeCard card = new FakeCard(UID);
        card.failReads = 99;
        try {
            BambuTag.readCard(UID, card);
            fail("a card that never answers must not read");
        } catch (BambuTag.ReadException e) {
            assertEquals(BambuTag.Reason.TOO_SHORT, e.reason);
            assertTrue(e.diag, e.diag.contains("block 1"));
        }
    }

    // ---------- helpers ----------

    /** Behaves like a MIFARE Classic card: a block only reads after its sector was unlocked, and a failed read drops the unlock. */
    private static final class FakeCard implements BambuTag.Card {
        private final byte[][] keys;
        private final Map<Integer, byte[]> blocks = new HashMap<>();
        final Set<Integer> deadSectors = new HashSet<>();
        int failAuths;
        int failReads;
        boolean wrongKeySeen;
        private int unlocked = -1;

        FakeCard(byte[] keyUid) throws Exception {
            keys = BambuTag.deriveKeys(keyUid);
            blocks.put(1, concat(text("A00-D0", 8), text("GFA00", 8)));
            blocks.put(2, text("PLA", 16));
            blocks.put(4, text("PLA Basic", 16));
            blocks.put(5, concat(bytes("D1D3D5FF"), new byte[]{(byte) 0xE8, 0x03}, new byte[10]));
            blocks.put(9, bytes("14EB94D7B1224F9685CC1ECC6D82B44C"));
            blocks.put(12, text("2025_01_07_13_10", 16));
        }

        @Override
        public boolean authenticate(int sector, byte[] keyA) {
            unlocked = -1;
            if (!Arrays.equals(keyA, keys[sector])) {
                wrongKeySeen = true;
                return false;
            }
            if (deadSectors.contains(sector)) {
                return false;
            }
            if (failAuths > 0) {
                failAuths--;
                return false;
            }
            unlocked = sector;
            return true;
        }

        @Override
        public byte[] readBlock(int block) throws IOException {
            if (unlocked != block / 4) {
                throw new IOException("sector not unlocked");
            }
            if (failReads > 0) {
                failReads--;
                unlocked = -1;
                throw new IOException("Tag was lost.");
            }
            return blocks.get(block);
        }
    }

    private static byte[] bytes(String hex) {
        byte[] out = new byte[hex.length() / 2];
        for (int i = 0; i < out.length; i++) {
            out[i] = (byte) Integer.parseInt(hex.substring(i * 2, i * 2 + 2), 16);
        }
        return out;
    }

    private static byte[] text(String s, int len) {
        return Arrays.copyOf(s.getBytes(StandardCharsets.US_ASCII), len);
    }

    private static byte[] concat(byte[]... parts) {
        int n = 0;
        for (byte[] p : parts) {
            n += p.length;
        }
        byte[] out = new byte[n];
        int at = 0;
        for (byte[] p : parts) {
            System.arraycopy(p, 0, out, at, p.length);
            at += p.length;
        }
        return out;
    }
}
