package de.lupzn.spoolcore;

/**
 * NFC stickers (NTAG213/215/216) for spools without a Bambu Lab chip. A sticker is known by its UID alone; the app
 * hands it to the page, which asks the server which spool carries it (a SpoolCore Pro feature).
 */
final class Sticker {

    private Sticker() {
    }

    /**
     * The UID as hex when the tag is a sticker, otherwise null. NTAG stickers have a 7-byte UID; a Bambu Lab chip is
     * MIFARE Classic with a 4-byte UID, which a phone without MIFARE support still sees as a bare NfcA tag.
     */
    static String uidOf(byte[] id) {
        if (id == null || id.length != 7) {
            return null;
        }
        for (byte b : id) {
            if (b != 0) {
                return BambuTag.hex(id, 0, id.length);
            }
        }
        return null;
    }
}
