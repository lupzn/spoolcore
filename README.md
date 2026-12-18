<p align="center"><img src="web/img/icon-192.png" width="96" height="96" alt="LUPZN"></p>

<h1 align="center">LUPZN SpoolCore</h1>

<p align="center">
  Self-hosted filament inventory for 3D printing.<br>
  Weigh your spools, let every print book its own usage, and read the NFC tags of Bambu Lab spools with your phone.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0a0e24" alt="License: MIT"></a>
  <a href="https://github.com/lupzn/spoolcore/releases/latest"><img src="https://img.shields.io/github/v/release/lupzn/spoolcore?color=d4a544" alt="Latest release"></a>
  <a href="https://www.paypal.com/donate/?hosted_button_id=X8MG6CZK2PETS"><img src="https://img.shields.io/badge/donate-PayPal-ffc439?logo=paypal&logoColor=003087" alt="Donate with PayPal"></a>
</p>

<p align="center">
  <img src="docs/img/stock-dark.png" width="49%" alt="Stock view with the reactor ring, dark theme">
  <img src="docs/img/stock-light.png" width="49%" alt="Stock view, light theme">
</p>
<p align="center">
  <img src="docs/img/printer.png" width="49%" alt="Printer page with the AMS slots">
  <img src="docs/img/app-nfc.png" width="24%" alt="Android app reading the NFC tag of a Bambu Lab spool">
  <img src="docs/img/inventory.png" width="24%" alt="Inventory on the phone">
</p>

## What it does

- **A stock you can read at a glance.** A reactor ring with one segment per filament, a colour spectrum that
  filters the list, and a dense list that stacks spools of the same kind.
- **Every spool has a number.** Two opened rolls of the same colour stay two spools.
- **A catalogue with more than 10,000 filaments from 88 brands** (built on SpoolmanDB). Bambu Lab colours
  carry their official colour code, like *Hellgrau (10104)*.
- **Weighing instead of guessing.** Store the empty weight of each spool type once: the original, another
  brand's spool, one you printed yourself. Put a roll on the scale and the app works out what is left.
  An inventory mode walks you through the whole stock.
- **Prints book themselves.** The printer state comes through Home Assistant or straight from the printer in
  your home network, and after each print the used grams come off the right spool. A failed print is booked by
  its progress.
- **An Android app that reads the NFC tag.** Hold a Bambu Lab roll to the phone and it tells you which spool
  that is and how much is left. At home and, if you want, on the road.
- **The phone asks when a roll changes.** Put another roll into the AMS and the Android app asks which spool
  it is. Bambu Lab spools the stock already knows are put in place by themselves and only wait for a confirmation.
- **Yours.** Runs on your own server or a Raspberry Pi. No account, no cloud of ours, no telemetry.
- **German and English, dark and light, your units.** Each browser and phone picks its language; the theme follows the
  device or your choice in the settings. Weights read in g/kg or oz/lb, prices in the currency you pick.

## How it fits together

```mermaid
flowchart LR
  phone["Android app<br>NFC reader"] --> app
  browser["Browser"] --> app
  ha["Home Assistant<br>+ ha-bambulab"] -- printer state --> app
  printer["Bambu Lab printer<br>in the home network"] -. or directly .-> app
  app["SpoolCore<br>Node 22, port 3080"] --> spoolman["Spoolman<br>spool database"]
  app -. at start .-> catalogue["SpoolmanDB<br>Bambu colour list"]
```

The app is a small API in front of [Spoolman](https://github.com/Donkie/Spoolman) plus a web app without a
build step. Spoolman keeps the spools, so other Spoolman tools keep working next to it.

## Quick start

You need Docker with Compose.

```bash
git clone https://github.com/lupzn/spoolcore.git
cd spoolcore
docker compose up -d --build
```

Open `http://<your-server>:3080`. The first start downloads the filament catalogue, which takes a few seconds.

## More

| | |
|---|---|
| [Manual](docs/manual.md) · [Handbuch](docs/handbuch.md) | Everything from the first start to backups, in English and German |
| [Printers](docs/printers.md) | Which Bambu Lab setups work, and how to connect one, with or without Home Assistant |
| [Android app](docs/android-app.md) | Install, connect, read NFC tags |
| [Home Assistant files](homeassistant/README.md) | The blueprint and the rest_command |
| [Access from outside](docs/remote-access.md) | Key-protected port behind HTTPS, no VPN on the phone |
| [Security](SECURITY.md) | What the app assumes about your network |
| [Changelog](CHANGELOG.md) | What changed |

## Configuration

Environment variables of the `app` container:

| Variable | Default | Meaning |
|---|---|---|
| `SPOOLMAN_URL` | `http://127.0.0.1:7912` | Where Spoolman answers. The compose file sets `http://spoolman:8000`. |
| `SPOOLCORE_LANG` | `en` | `de` or `en`: names of new filaments in Spoolman, server messages. The interface follows each browser. |
| `PORT` | `3080` | Home network port, no login |
| `DATA_DIR` | `/data` | Empty spools, print log, catalogue cache, app key |
| `PUBLIC_PORT` | off | Second port that requires the app key |
| `PUBLIC_URL` | none | Public HTTPS address of that port, handed to the Android app |
| `CATALOG_URL` | SpoolmanDB | Where the filament catalogue comes from |
| `BAMBU_COLORS_URL` | Bambu Studio on GitHub | Where the Bambu colour codes come from |

## What it supports today

- Printers: Bambu Lab with one AMS or AMS lite (four slots) plus the external spool, through Home Assistant or
  directly in the home network (the printer then runs in LAN-only mode with developer mode on).
  With SpoolCore Pro up to four AMS, AMS HT and the second external spool of the H2D. The
  [printer list](docs/printers.md) shows which models are tested.
- NFC: Bambu Lab spools carry a Bambu tag. Other brands have none; their spools are found by number, with Pro by an NFC
  tag.
- With SpoolCore Pro also several printers, added and removed on the printer page.
- Not yet: printers of other makers, a Play Store release.

## SpoolCore Pro

The core stays free and open source under MIT. Some larger features come as **SpoolCore Pro**, a one-time
purchase per installation, no subscription:

- Costs and statistics: what the stock is worth, usage and cost per month and per print, usage by material, and
  a shopping list of filaments that are used up, below 200 g or will not last another 30 days.
- NFC stickers (NTAG213/215/216) for spools without a Bambu tag, so every roll can be scanned with the app.
- Several AMS units on one printer: AMS 2 to 4, AMS HT and the second external spool of the H2D.
- Several printers, added and removed on the printer page (directly or through Home Assistant), each with its
  own slots, booked separately and named in the log.

Pro is not part of this repository and not open source. It ships in the official Docker image
(`ghcr.io/lupzn/spoolcore`) under its own licence and is unlocked with a key in the settings. To unlock, your
server sends the key and its installation ID once to lupzn.de; after that the licence is checked offline. A build
from this repository is the plain MIT version: everything above the Pro list, without the Pro pages.

## Support

SpoolCore is made by LUPZN. If it saves you time, a
[donation via PayPal](https://www.paypal.com/donate/?hosted_button_id=X8MG6CZK2PETS) helps. Bug reports and
printer reports in the issue tracker help just as much.

## Built with

Node 22 without dependencies. Plain ES modules, one stylesheet. An Android app in Java without libraries.
Tests run with `npm test` (server and web) and `gradle testGithubDebugUnitTest` (Android).

## Credits

[Spoolman](https://github.com/Donkie/Spoolman) and [SpoolmanDB](https://github.com/Donkie/SpoolmanDB) by Donkie,
[ha-bambulab](https://github.com/greghesp/ha-bambulab) by Greg Hesp, the
[RFID-Tag-Guide](https://github.com/Bambu-Research-Group/RFID-Tag-Guide) of the Bambu Research Group, and
[BambuMan](https://github.com/bambuman/BambuMan.App), whose way of handling the NFC reader on Android this app follows.
Details in [NOTICE.md](NOTICE.md).

## License

[MIT](LICENSE) for the code. The name LUPZN and the emblem are not part of that, see [NOTICE.md](NOTICE.md).

Bambu Lab is a trademark of Shenzhen Tuozhu Technology Co., Ltd. This project is independent and not affiliated
with Bambu Lab.

Made by [LUPZN](https://lupzn.de).
