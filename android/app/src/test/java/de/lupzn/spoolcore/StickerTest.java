package de.lupzn.spoolcore;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

/** NTAG stickers are told apart from Bambu Lab chips by their UID: 7 bytes against the 4 of MIFARE Classic. */
public class StickerTest {

    @Test
    public void aSevenByteUidIsASticker() {
        byte[] uid = {0x04, (byte) 0xA1, (byte) 0xB2, (byte) 0xC3, (byte) 0xD4, (byte) 0xE5, (byte) 0xF6};
        assertEquals("04A1B2C3D4E5F6", Sticker.uidOf(uid));
    }

    @Test
    public void aBambuChipOnAPhoneWithoutMifareIsNoSticker() {
        // Phones without MIFARE Classic support see a Bambu chip as plain NfcA with a 4-byte UID.
        assertNull(Sticker.uidOf(new byte[]{0x12, 0x34, 0x56, 0x78}));
    }

    @Test
    public void noUidOrAnEmptyOneIsNoSticker() {
        assertNull(Sticker.uidOf(null));
        assertNull(Sticker.uidOf(new byte[7]));
    }
}
