package de.lupzn.spoolcore;

import android.nfc.Tag;
import android.nfc.tech.MifareClassic;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.Arrays;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * Reads the NFC chip of a Bambu Lab filament roll (MIFARE Classic 1K).
 * Format and key derivation follow the community documentation at
 * https://github.com/Bambu-Research-Group/RFID-Tag-Guide (BambuLabRfid.md, deriveKeys.py).
 *
 * A roll rarely sits perfectly on the phone, so single commands fail now and then. Unlocking and
 * reading are therefore tried up to three times each, the way the BambuMan app does it.
 */
final class BambuTag {

    /** Why a read failed. The app turns it into a sentence in the phone's language. */
    /** Why a read failed. {@code code} is what the page looks up its own wording by (chip.err.<code>). */
    enum Reason {
        TOO_SHORT("too_short"), NOT_BAMBU("not_bambu"), NO_MIFARE("no_mifare"), UNREADABLE("no_keys");

        final String code;

        Reason(String code) {
            this.code = code;
        }
    }

    /** A problem the user can act on. {@code diag} says where it happened, for the log. */
    static final class ReadException extends Exception {
        final Reason reason;
        final String diag;

        ReadException(Reason reason, String diag) {
            super(reason.name() + ": " + diag);
            this.reason = reason;
            this.diag = diag;
        }
    }

    /** The two card commands the read needs. MifareClassic on the phone, a fake in the unit test. */
    interface Card {
        boolean authenticate(int sector, byte[] keyA) throws IOException;

        byte[] readBlock(int block) throws IOException;
    }

    /** What the chip says about the roll. */
    static final class Chip {
        String tagUid = "";
        String variantId = "";
        String materialId = "";
        String type = "";
        String detail = "";
        String color = "";
        int weight;
        String trayUid = "";
        String made = "";
        /** How many commands had to be repeated. */
        int retries;
    }

    private static final byte[] MASTER = {
            (byte) 0x9a, 0x75, (byte) 0x9c, (byte) 0xf2, (byte) 0xc4, (byte) 0xf7, (byte) 0xca, (byte) 0xff,
            0x22, 0x2c, (byte) 0xb9, 0x76, (byte) 0x9b, 0x41, (byte) 0xbc, (byte) 0x96};
    private static final byte[] CONTEXT_A = "RFID-A\0".getBytes(StandardCharsets.US_ASCII);
    private static final int KEY_LEN = 6;
    private static final int KEY_COUNT = 16;
    private static final int ATTEMPTS = 3;
    private static final int PAUSE_MS = 2;

    private BambuTag() {
    }

    /** HKDF-SHA256 (RFC 5869): the tag's UID is the key material, the master key the salt. One A key per sector. */
    static byte[][] deriveKeys(byte[] uid) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(MASTER, "HmacSHA256"));
        byte[] prk = mac.doFinal(uid);

        byte[] okm = new byte[KEY_LEN * KEY_COUNT];
        byte[] block = new byte[0];
        int filled = 0;
        for (int counter = 1; filled < okm.length; counter++) {
            mac.init(new SecretKeySpec(prk, "HmacSHA256"));
            mac.update(block);
            mac.update(CONTEXT_A);
            mac.update((byte) counter);
            block = mac.doFinal();
            int n = Math.min(block.length, okm.length - filled);
            System.arraycopy(block, 0, okm, filled, n);
            filled += n;
        }
        byte[][] keys = new byte[KEY_COUNT][KEY_LEN];
        for (int i = 0; i < KEY_COUNT; i++) {
            System.arraycopy(okm, i * KEY_LEN, keys[i], 0, KEY_LEN);
        }
        return keys;
    }

    /** Phone side: connect to the chip, read it, let go of it again. Blocks, so never call it on the main thread. */
    static Chip read(Tag tag) throws ReadException {
        final MifareClassic mfc = MifareClassic.get(tag);
        if (mfc == null) {
            throw new ReadException(Reason.NO_MIFARE, "no MifareClassic, techs=" + Arrays.toString(tag.getTechList()));
        }
        try {
            mfc.connect();
            return readCard(tag.getId(), new Card() {
                @Override
                public boolean authenticate(int sector, byte[] keyA) throws IOException {
                    return mfc.authenticateSectorWithKeyA(sector, keyA);
                }

                @Override
                public byte[] readBlock(int block) throws IOException {
                    return mfc.readBlock(block);
                }
            });
        } catch (IOException e) {
            throw new ReadException(Reason.TOO_SHORT, "connect/unlock: " + e.getClass().getSimpleName() + ": " + e.getMessage());
        } catch (RuntimeException e) {
            // e.g. SecurityException "Tag is out of date" when the roll left the field in between
            throw new ReadException(Reason.TOO_SHORT, e.getClass().getSimpleName() + ": " + e.getMessage());
        } finally {
            try {
                if (mfc.isConnected()) {
                    mfc.close();
                }
            } catch (IOException | RuntimeException ignored) {
                // nothing to do, the tag is gone
            }
        }
    }

    /** Sector 0: material ids and type. 1: detailed type, colour, weight. 2: tray UID. 3: production date. */
    static Chip readCard(byte[] uid, Card card) throws ReadException, IOException {
        byte[][] keys;
        try {
            keys = deriveKeys(uid);
        } catch (GeneralSecurityException e) {
            throw new ReadException(Reason.UNREADABLE, "key derivation: " + e);
        }
        Chip chip = new Chip();
        byte[][] s0 = readSector(card, keys, 0, new int[]{1, 2}, true, chip);
        byte[][] s1 = readSector(card, keys, 1, new int[]{4, 5}, true, chip);
        byte[][] s2 = readSector(card, keys, 2, new int[]{9}, true, chip);
        byte[][] s3 = readSector(card, keys, 3, new int[]{12}, false, chip);

        chip.tagUid = hex(uid, 0, uid.length);
        chip.variantId = ascii(s0[0], 0, 8);
        chip.materialId = ascii(s0[0], 8, 8);
        chip.type = ascii(s0[1], 0, 16);
        chip.detail = ascii(s1[0], 0, 16);
        chip.color = hex(s1[1], 0, 4);
        chip.weight = (s1[1][4] & 0xff) | ((s1[1][5] & 0xff) << 8);
        chip.trayUid = hex(s2[0], 0, 16);
        chip.made = s3 == null ? "" : ascii(s3[0], 0, 16);
        return chip;
    }

    /** Unlocks one sector and reads the given blocks of it. Null when an optional sector does not unlock. */
    private static byte[][] readSector(Card card, byte[][] keys, int sector, int[] blocks, boolean required, Chip chip)
            throws ReadException, IOException {
        boolean unlocked = false;
        for (int attempt = 0; attempt < ATTEMPTS && !unlocked; attempt++) {
            if (attempt > 0) {
                chip.retries++;
                pause();
            }
            unlocked = card.authenticate(sector, keys[sector]);
        }
        if (!unlocked) {
            if (!required) {
                return null;
            }
            throw new ReadException(Reason.NOT_BAMBU, "sector " + sector + " did not unlock in " + ATTEMPTS + " tries");
        }
        byte[][] out = new byte[blocks.length][];
        for (int i = 0; i < blocks.length; i++) {
            out[i] = readBlock(card, keys, sector, blocks[i], chip);
        }
        return out;
    }

    private static byte[] readBlock(Card card, byte[][] keys, int sector, int block, Chip chip) throws ReadException {
        String last = "no data";
        for (int attempt = 0; attempt < ATTEMPTS; attempt++) {
            try {
                if (attempt > 0) {
                    // A failed read drops the unlock, so unlock again before the next try.
                    chip.retries++;
                    pause();
                    card.authenticate(sector, keys[sector]);
                }
                byte[] data = card.readBlock(block);
                if (data != null && data.length >= 16) {
                    return data;
                }
                last = "short answer";
            } catch (IOException e) {
                last = e.getClass().getSimpleName() + ": " + e.getMessage();
            }
        }
        throw new ReadException(Reason.TOO_SHORT, "block " + block + " failed " + ATTEMPTS + " times, last: " + last);
    }

    private static void pause() {
        try {
            Thread.sleep(PAUSE_MS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private static String ascii(byte[] data, int from, int len) {
        int end = from;
        while (end < from + len && data[end] != 0) {
            end++;
        }
        return new String(data, from, end - from, StandardCharsets.US_ASCII).trim();
    }

    static String hex(byte[] data, int from, int len) {
        StringBuilder sb = new StringBuilder(len * 2);
        for (int i = from; i < from + len; i++) {
            sb.append(String.format("%02X", data[i] & 0xff));
        }
        return sb.toString();
    }
}
