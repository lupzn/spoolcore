# Changelog

## 1.2.0 (2026-12-18)

- Settings › Appearance: weights in grams and kilograms or in ounces and pounds, and the currency for prices
  and the remaining value (euro, dollar, pound, franc and more). Chosen per browser and phone like the
  language; without a choice the currency follows the region. The stock still counts in grams, prices are
  relabelled, not converted.

## 1.1.0 (2026-12-17)

- SpoolCore Pro: *Add printer* on the printer page connects further printers directly in the home network or
  through Home Assistant; *Remove* takes any printer off, including the first, and *Take back* returns it. The
  first printer stays free.

## 1.0.0 (2026-12-17)

First public release of LUPZN SpoolCore.

- Stock on top of Spoolman: reactor ring, colour spectrum, list or spool wall, a catalogue of more than
  10,000 filaments (SpoolmanDB) with the official Bambu Lab colour codes.
- Empty-spool library and weighing; an inventory mode that walks through the whole stock.
- Bambu Lab printers with one AMS or AMS lite plus the external spool, through Home Assistant (ha-bambulab)
  or directly in the home network (LAN-only mode with developer mode). Usage is booked per slot after every
  print, a cancelled print by what it used.
- Spool changes: the server keeps one open question per slot, and the Android app asks which spool went in.
- Android app (German and English): reads the NFC tag of Bambu Lab spools, shows the stock full screen,
  works at home and through a key-protected second port from outside.
- Interface in German and English, dark and light theme.
- Docker image and a compose file that starts SpoolCore together with Spoolman; Home Assistant blueprint.
- SpoolCore Pro (separate licence, in the official image): NFC stickers for spools without a Bambu tag,
  several AMS units and printers, costs and statistics.
