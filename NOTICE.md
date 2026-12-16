# Third-party material and trademarks

## What the MIT licence covers

Everything in this repository except the brand below. SpoolCore Pro is not part of this repository; it ships
in the official Docker image under its own licence, which comes with it.

## Brand

"LUPZN" and the LUPZN emblem (`web/img/`, the Android launcher icon) are the brand of Daniele Lupica.
They are not covered by the MIT license. If you publish a modified version, give it your own name and icon.

## Fonts (shipped in `web/fonts/`)

| Font | License | Notice |
|---|---|---|
| Inter | SIL Open Font License 1.1 | `web/fonts/licenses/OFL-inter.txt` |
| Orbitron | SIL Open Font License 1.1 | `web/fonts/licenses/OFL-orbitron.txt` |
| Rajdhani | SIL Open Font License 1.1 | `web/fonts/licenses/OFL-rajdhani.txt` |

## Services and data the app uses, but does not ship

| What | License | How it is used |
|---|---|---|
| [Spoolman](https://github.com/Donkie/Spoolman) | MIT | Runs as its own container and stores the spools. The app talks to its REST API. |
| [SpoolmanDB](https://github.com/Donkie/SpoolmanDB) | MIT | Filament catalogue, downloaded by your server at start and cached in its data folder. |
| Bambu Studio colour list (`filaments_color_codes.json` from [BambuStudio](https://github.com/bambulab/BambuStudio)) | AGPL-3.0 | Official colour codes and names, downloaded by your server at start and cached. Not part of this repository. |
| [ha-bambulab](https://github.com/greghesp/ha-bambulab) | MIT | Home Assistant integration that reports the printer state. Installed by you in Home Assistant. |

## Bambu Lab spool chips

The Android app reads the NFC chip of Bambu Lab spools. The chip layout and the key derivation follow the
community documentation in [Bambu-Research-Group/RFID-Tag-Guide](https://github.com/Bambu-Research-Group/RFID-Tag-Guide).
The app only reads chips. It does not write, clone or emulate them.

## Trademarks

Bambu Lab is a trademark of Shenzhen Tuozhu Technology Co., Ltd. Home Assistant is a trademark of the
Open Home Foundation. This project is independent and not affiliated with, endorsed by or sponsored by
either of them. Product names are used only to say what the software works with.
