# SpoolCore manual

This manual walks through LUPZN SpoolCore from the first start to everyday use. It describes the interface in
English; German speakers find the same content in the [Handbuch](handbuch.md). Which printers work, and how
to connect one, is in [Printers](printers.md).

## What SpoolCore is

SpoolCore keeps track of your filament. Every spool gets its own entry with a number, and SpoolCore knows how
much is left on it. You get that number in three ways: you weigh the spool, the printer reports what a print
used, or you book usage by hand.

It runs on your own server or a Raspberry Pi, next to [Spoolman](https://github.com/Donkie/Spoolman), which
stores the spools. SpoolCore adds a catalogue of more than 10,000 filaments, a library of empty spool weights,
an inventory mode, automatic booking for Bambu Lab printers through Home Assistant, and an Android app that
reads the NFC tags on Bambu Lab spools. There is no account and nothing is sent to a cloud of ours.

## Install with Docker Compose

You need a machine with Docker and Docker Compose. A Raspberry Pi is enough.

```bash
git clone https://github.com/lupzn/spoolcore.git
cd spoolcore
docker compose up -d --build
```

This starts two containers: `spoolman` with the spool database and `app` with SpoolCore. Open
`http://<your-server>:3080` in a browser, for example `http://192.168.1.50:3080`.

Port 3080 has no login. It is meant for your home network and must not be reachable from the internet. Access
from outside goes through a second port, see [Access from outside](#access-from-outside).

### Configuration

The settings live in `docker-compose.yml`, as environment variables of the `app` service. After a change,
`docker compose up -d` applies it.

| Variable | Value in docker-compose.yml | Meaning |
|---|---|---|
| `SPOOLMAN_URL` | `http://spoolman:8000` | Where Spoolman answers |
| `SPOOLCORE_LANG` | `en` | `de` or `en`. Language of new filament names in Spoolman and of server messages. The interface itself follows each browser. |
| `TZ` | `Europe/Berlin` | Time zone. Set it to yours. |
| `PORT` | `3080` | Home network port, no login |
| `DATA_DIR` | `/data` | Data folder inside the container |
| `PUBLIC_PORT` | off | Second port that requires the app key |
| `PUBLIC_URL` | none | Public HTTPS address of that port, handed to the Android app |
| `CATALOG_URL` | SpoolmanDB | Where the filament catalogue comes from |
| `BAMBU_COLORS_URL` | Bambu Studio on GitHub | Where the Bambu Lab colour codes come from |
| `BAMBU_HOST` | none | Printer IP address for the [direct connection](#without-home-assistant) without Home Assistant |
| `BAMBU_SERIAL` | none | Serial number of that printer |
| `BAMBU_ACCESS_CODE` | none | LAN access code of that printer |
| `BAMBU_NAME` | none | Name of the printer in SpoolCore, optional |

Spoolman's own interface stays closed by default. If you want it, remove the `#` in front of the two `ports`
lines of the `spoolman` service. It then answers on port 7912.

## First start

On its first start SpoolCore downloads the filament catalogue from SpoolmanDB and the official colour list of
Bambu Lab. That takes a few seconds and needs internet access. Until it is done, **Add spool** says
*The catalogue is loading for the first time. This takes a moment.* The page checks again by itself. Once
loaded, the catalogue sits in the data folder and is refreshed once a day. The side bar then shows how many
filaments it holds.

An empty stock shows *No spool in stock yet* and three buttons:

- **Add your first spool** opens the catalogue.
- **Take over from the printer** appears when a connected printer already reports spools in the AMS.
- **Set up empty spools** opens the library of empty spool weights.

It pays to set up the empty spools first. Weighing only works when SpoolCore knows what the empty spool weighs.

The interface is in German and English. Each browser picks the language it prefers. The **DE** and **EN**
buttons switch it; they sit at the bottom of the side bar on wide screens and below the page on small ones.

If you want to try SpoolCore with example data first, `node scripts/seed-demo.mjs http://192.168.1.50:3080`
fills an empty stock with a few spools. It needs Node 22 and refuses to touch a stock that already has spools.

The main navigation has five pages: **Stock**, **Inventory**, **Add spool**, **Printer** and **Empty spools**.
**Settings** sits at the bottom of the side bar on wide screens and behind the slider icon at the top right on
small ones.

### Settings

- **Theme**: *Dark*, *Light* or *Device*. Light reads better in a bright workshop, *Device* follows the setting
  of your phone or computer. The choice is stored per browser.
- **Language**: German or English for this device. The page reloads once.
- **About SpoolCore**: the version that runs and the size of the catalogue. **Check for updates** asks GitHub
  for the latest release, and only when you press it. If there is a newer one, the page shows what to run on
  the server (see [Updating](#updating)).
- **SpoolCore Pro**: paste the licence key from the email by Polar and press **Activate**. Your server sends the
  key and its installation ID once to lupzn.de and gets a licence back; after that it checks the licence
  offline. If the server has no internet, open lupzn.de/spoolcore/lizenz on another device under **Server
  without internet?** and paste the licence you get there. To move to another server, remove the licence here
  and activate the key there.
- **App** (only inside the Android app): sound and vibration on scan, connecting another stock, and app updates.
- **Support**, **Legal** and **Licences**: the donation link, imprint and privacy policy of LUPZN, and the
  licences of SpoolCore and the projects it builds on.

## Adding a spool

### From the catalogue

**Add spool** starts with the catalogue. Type what is on the label: a colour, a manufacturer, a Bambu Lab
colour code. *Bambu Light Gray*, *10104* and *Sunlu Black* all work. Weights and words like "filament" in a
pasted product name are ignored. Next to the search you can narrow it down by manufacturer and material, and
the colour chips below filter by colour family. Manufacturers you already have in stock come first in the list.

Bambu Lab filaments carry their official colour code. Where the label name differs from the name SpoolCore
shows, the original label name appears under it. The catalogue lists 1.75 mm filaments.

Tap a filament to open the form. If spools of that filament are already in stock, a note above the form lists
them with their numbers.

### Your own filament

If the search finds nothing, use **Not in the catalogue? Add your own filament** below the results. You then
enter the manufacturer, the material, a name or colour name, and the colour. For two-coloured filament, tick
*two colours* and pick the second one. SpoolCore reuses a filament of your own when you add another spool with
the same manufacturer, material, name and colour.

### The form

- **Net weight**: the filament on a full spool, usually 1000 g. If the catalogue knows several pack sizes,
  pick one under **Pack size**.
- **Empty spool**: what the filament is wound on. The first option is the empty weight from the database, the
  others come from your empty spools library, and **Enter another weight** takes a one-off value. Bambu Lab
  filament on a Sunlu spool or on a spool you printed yourself is fine, pick that spool here.
- **Condition**: **New and full** starts the stock at the net weight. **Opened, I will weigh it now** asks for
  the scale reading and subtracts the empty spool. **Opened, amount left estimated** takes a rough number that
  you correct later, for example during an inventory.
- **Number of identical spools**: only for new spools. Five sealed rolls of the same colour become five
  spools with five numbers.
- **Location**, **Price** and **Batch** are optional. The price is per spool, in euros. With prices, the stock
  page shows the value of what is left.
- **In the printer**: if the spool goes straight into the AMS, pick its slot.

**Add spool** saves it. The page then returns to the catalogue, so you can add the next one right away.

### Spool numbers

Every spool gets a number, shown as `#12`. Two opened rolls of the same colour stay two spools with two
numbers. Write the number on the spool, on a label or on the cardboard. You can search the stock for it.

A spool counts as *opened* as soon as less than 98 % of its net weight is left. It is *running low* below 15 %
or below 100 g.

### Bambu Lab spools and BambuMan

The fastest way to add a Bambu Lab spool is the SpoolCore Android app: read its NFC tag, tap **Add it now**, and
the form opens with the right filament. See [Reading NFC](#reading-nfc).

**Add spool** also explains how to use the Android app BambuMan instead. BambuMan writes directly into
Spoolman, so it needs Spoolman's own port 7912. That port is closed in the default `docker-compose.yml`, see
[Configuration](#configuration).

## The empty spools library

**Empty spools** holds the weight of every kind of empty spool you use. Weigh one empty spool of each kind once
and save it here: a name, the manufacturer if you like, the kind (*Plastic*, *Cardboard*, *Self-printed* or
*Other*) and the empty weight. For a printed spool you can also pick its colour.

A new stock starts with two reference values from the database, a Bambu Lab reusable spool (250 g) and a Sunlu
plastic spool (189 g). They are marked *reference value, please weigh* until you save a weight of your own.
After that they say *weighed yourself*.

Each entry shows how many spools use it. Change a weight and every spool wound on that kind follows; the
message says how many. **Remove** takes an entry out of the library after a second tap on *Really?*. The spools
that used it keep their weight.

## Weighing and inventory

### Weighing one spool

Tap any spool to open its panel. **Weigh** is at the top: put the spool with its filament on the scale, type the
reading and press **Apply**. Before you apply, the panel shows the calculation, the scale reading minus the
empty spool, and the difference to the current stock.

If the result is lower than the empty spool, the panel warns you. The empty spool is probably wrong. If it is
more than the net weight, it warns as well; SpoolCore then raises the net weight to fit. If the spool has no
empty weight yet, the field stays locked until you pick one under **Empty spool** and press **Save empty spool**.

### Inventory

**Inventory** weighs the whole stock in one go. **Start inventory** lists every spool that is not archived,
sorted by location. Type the weight from the scale and press Enter. SpoolCore books it, shows the book value
and the difference, and jumps to the next spool.

The tabs **Open**, **Weighed** and **All** show what is left to do. Spools without an empty weight cannot be
weighed and are marked *empty weight missing*. While an inventory runs, weighing in a spool panel counts towards
it too. You can stop in between and carry on later; the inventory stays open until you press
**Finish inventory**. The summary then says how many spools you weighed and the total difference. The last 30
inventories are listed under **Earlier inventories**.

## The stock view

**Stock** is the start page. At the top a sentence sums up the stock: how many spools, how much filament, from
how many manufacturers, how many are running low.

### The reactor ring

The ring shows the whole stock. Each segment is one filament, in its colour, and its width is the amount you
have. Identical spools share one segment. Manufacturers sit side by side around the ring, the biggest first,
with their name and total outside. The centre shows the total in kilograms.

Move the mouse over a segment, or drag a finger along the ring, and the centre shows that filament: name,
manufacturer, grams, number of spools. Tap a segment to filter the list below to that filament; the centre then
says *Filter on*. Tap it again to clear the filter. Tapping a manufacturer's name filters by manufacturer.

A short line inside the ring marks filaments that sit in the printer. A dot outside marks filaments running low.

Next to the ring you see the printer with its slots and status (tap it to open **Printer**), and the spools
that are running low. When usage from a print is waiting for a spool, a note there links to the log.

### The colour spectrum

Below the ring, every filament appears as a dot, grouped by colour family. A bigger dot means more filament.
Tap a family to show only those colours in the list. Tap it again to show everything.

### List and spools

The list below has two views. **List** is the dense one: one row per filament, with identical spools stacked
into it. Tap a stacked row to see the single spools with their numbers, whether they are full or opened, and
where they lie. **Spools** draws every spool as a card with its number and fill level.

Above the list:

- The search finds colour names, colour codes, manufacturers, locations, notes and numbers like `#12`.
- **Grouping** sorts the list into sections: by manufacturer and line, by material, by manufacturer, by colour,
  by location, or no groups. Sections fold away with a tap, and the app remembers which ones you closed.
- **Sorting**: by name, least left first, most left first, last used, or recently added.
- The filter buttons filter by material, show only opened spools, and bring in the archive with **Show archive**.

## One spool in detail

Tapping a spool anywhere opens its panel. Besides **Weigh** it has:

- **Empty spool**: which spool the filament sits on, with a link to **Manage empty spools**.
- **In the printer**: buttons for slot 1 to 4 and External. Tap one to put the spool there, tap it again to take
  it out. Prints from that slot are then booked to this spool.
- **Details**: location, price, net weight, the amount left by hand, batch and a note.
- **Filament and colour**: name, manufacturer, material and colour. Changes here apply to every spool of the
  same filament.
- **History**: every weighing and every print booked from this spool.
- **Book usage, archive, delete**: **Book usage by hand** takes grams off directly. **Archive** is for empty
  spools; they leave the stock but keep their history. **Delete** is for entries made by mistake and asks
  *Really delete?* first.

The panel also shows roughly how many metres are left, worked out from density and diameter.

## Printer connection and automatic booking

With a Bambu Lab printer, SpoolCore books every print by itself, through Home Assistant or
[directly in your home network](#without-home-assistant). Setup and the list of supported printers are in
[Printers](printers.md). Without a printer, skip this part: everything else works the
same.

### Slots

**Printer** shows five slots: Slot 1 to Slot 4 of the AMS and External. Each one shows what the printer
reports there and which spool from your stock is assigned to it. **Assign spool** opens a list with the best
match first. **Add new** opens the form with the filament the printer reports, and assigns the new spool to the
slot when you save it. **Take out** clears the slot.

Bambu Lab spools whose Bambu tag SpoolCore knows are assigned by themselves when they go into the AMS. When the
printer reports a different filament in a slot, SpoolCore drops the old assignment.

You can also load and assign spools while the printer is off. What the printer first reports for the slot after
it comes on then counts as the state of that spool, not as a swap. An AMS that starts up reports its slots empty
for some seconds. For the first two minutes after the printer comes on, the assignment therefore stays until the
AMS has read the slot.

### Several AMS (SpoolCore Pro)

With SpoolCore Pro, SpoolCore also manages AMS 2 to 4, AMS HT and the second external spool of the H2D. In the
Home Assistant blueprint you pick the further AMS units as devices (see [Printers](printers.md)). The printer
page then shows one row per AMS, followed by the AMS HT units and the external spools. On the spool page and in
the strip above the stock the slots are then called *2·3* for AMS 2, slot 3. The strip shows the AMS the
printer is drawing from.

An AMS the printer has reported keeps its place, also while the printer is off. Once you have taken it off, its
name gets a **Remove** link as soon as the printer runs and no longer reports it. For an AMS HT and the second
external spool the link sits in the card. The spools in it become free. Plug the AMS back in and it returns with
the next report.

Without Pro, SpoolCore stays with the first AMS. What a print takes from a further AMS is booked to no spool,
not to the external one either. It waits as an open line in the log, and you book it by hand.

### Several printers (SpoolCore Pro)

One printer is free; from the second one on you need SpoolCore Pro. On the printer page press **Add printer** and
pick how the printer is connected:

- **Directly in the home network**: enter the IP address, serial number, LAN access code and a name if you like,
  then **Connect**. The printer needs LAN-only mode with developer mode, see
  [Without Home Assistant](#without-home-assistant). Every printer has its own connection. Until it has reported,
  it is listed at the top of the printer page with its state, for example *Connecting …*.
- **Through Home Assistant**: create a further automation from the blueprint and pick the new printer in it. The
  dialog links the blueprint. The printer shows up as soon as Home Assistant reports it.

Each printer gets its own section on the printer page, under its name. SpoolCore takes the name from the form or
from Home Assistant, otherwise the model. The log names the printer of every print, and on a spool's page the
slots are grouped by printer. A spool sits in one slot at a time; assign it in the other printer and its old slot
is free.

**Remove** stands next to every printer that is not printing. The spools in its slots become free, the stock and
the log stay, and a direct connection is deleted with it. SpoolCore ignores the removed printer's reports from then
on. **Add printer → Through Home Assistant** lists it under *Removed printers*, and **Take back** returns it.
Removing the first printer moves the next one into its place with its spools.

Without Pro, SpoolCore follows the printer that reported first. If Home Assistant reports another one, the printer
page names it, but nothing it prints is booked. After you replace your printer, press **Use … instead** there. The
new printer takes over the slots, and each assignment stays as long as it reports the same filament in that slot.

### What happens after a print

While a print runs, the printer page shows the task, the progress, the grams the slicer calculated, and per
slot what this print will take. The usage is booked when the print ends:

- A finished print books the slicer's grams from each slot's spool. The log calls it *Done*.
- A cancelled print books the share that matches its progress. The log says *Cancelled at* and the progress,
  and marks the amount *estimated*.
- If SpoolCore missed the end of a print and sees the next one start, the old one is closed as
  *Ended unclear at* its last progress and booked by that share.

Every line in the **Log** says how much came off which spool. **Undo** takes a booking back.

### Usage without a spool

If no spool was assigned to a slot, the usage stays open: *not booked, no spool assigned*. **Pick spool** books
it afterwards. If the printer reported no weight at all, the line says
*Usage unknown, the printer reported no weight*; type the grams, then pick the spool. The stock page reminds you
of open usage until it is booked.

### Without Home Assistant

Without Home Assistant, SpoolCore can read a Bambu Lab printer directly in your home network. Under
**Settings → Connect a printer directly** you enter the printer's IP address, its serial number and the LAN access
code. The serial number is on the rating label; the printer shows the access code in the LAN part of its settings.
Give the printer a fixed IP address in your router, or SpoolCore loses it after a restart.

The printer has to run in LAN-only mode with developer mode on. Since the 2025 firmware versions that is the only
way it lets other programs read along. Bambu Cloud and the Bambu Lab phone app stop working in this mode; Bambu
Studio in your home network keeps working.

Switching to LAN-only mode logs the printer out of Bambu Cloud. To go back later, turn LAN-only mode off and log
the printer in to your Bambu account again on its screen.

SpoolCore then reads the same state as through Home Assistant: what sits in the slots, whether a print runs and how
far it is. It takes the grams per slot from the print file on the printer when each print starts. If you send the
print from Bambu Studio, SpoolCore also takes over which filament goes to which slot from the print job. That holds
even with two identical rolls in the AMS. If you start a print on the printer's screen, SpoolCore matches filament
and colour, and for a one-colour print takes the slot the printer draws from. If something stays unclear, the line
in the log stays open and you pick the spool yourself. If SpoolCore cannot find the print file, the server log says
so and you enter the grams in the log.

The access code stays in the data folder. The page never shows it again, and the setting is only reachable from the
home network, not through the public port. Prefer environment variables? Set `BAMBU_HOST`, `BAMBU_SERIAL` and
`BAMBU_ACCESS_CODE`, and `BAMBU_NAME` if you like. They win, and the settings page only shows the connection.

The direct connection has been tested on an A1 with AMS lite, with a print sent from Bambu Studio. Other models,
multi-colour prints and prints started on the printer's screen have not been checked yet. If your printer behaves
differently, a trace helps: with `SPOOLCORE_LAN_TRACE=1` SpoolCore writes the printer's messages to
`lan-trace.jsonl` in the data folder. The file names your print files, so look through it before you share it.

## Statistics (SpoolCore Pro)

With SpoolCore Pro the navigation shows **Statistics**, on a phone as a bar icon at the top right. Without a
licence the page only says what it would show and leads you to the settings.

- **At the top** you see what the filament in stock is worth and what you used this month. A gram costs the
  price of its spool divided by its net weight. Spools without a price count towards usage but not towards
  cost; amounts that include such spools read *at least*.
- **Buy again** lists filaments that are used up, below 200 g, or will not last another 30 days at the usage of
  the last 90 days. Clicking a line opens the newest spool of that filament; **Copy list** puts the shopping
  list on the clipboard.
- **By material** and **Usage per month** cover the last twelve months. Point at a bar or tab to it to see
  amount, cost and month. **As a table** lists every month.
- **Recent prints** shows the last 30 prints with booked usage and what they cost.

Usage comes from three sources: booked prints, usage you book by hand on a spool, and what a weighing found
missing against the booked weight. A spool that weighs more than booked does not count as usage. Usage booked by
hand is recorded from version 1.0 on, so older manual bookings are missing.

## The Android app

The app shows your stock full screen and reads the NFC tag of Bambu Lab spools. More details, including how to
build it yourself, are in [Android app](android-app.md).

### Install

1. Download `spoolcore.apk` from the [latest release](https://github.com/lupzn/spoolcore/releases/latest).
2. Open the file on the phone and allow the installation. Android warns about apps from outside the Play
   Store; that is expected.

Your server can offer the APK as well, at `http://192.168.1.50:3080/app/spoolcore.apk`, if you put the file into
`web/app/` before you build the container.

### Connect at home

The phone needs to be in the same network as the server. On first start the app shows
*Connect to your stock*. Type the address of the server, for example `192.168.1.50:3080`, and tap **Connect**.
`http://` and the slash at the end are added for you.

The other way: open `http://192.168.1.50:3080/#/chip` in the phone's browser and tap
**Connect the app with this stock**. The app opens and takes the address. If it was already connected to a
different stock, it asks *Switch stock?* first.

### Outside your home network

If your server has access from outside switched on, the app uses it by itself. Open the app once at home: it
fetches its key and the public address from the server. From then on it uses the home address at home and the
public address everywhere else, and it checks again whenever the phone changes networks. Without that setup,
the app works only at home.

### Reading NFC

Inside the app, the **NFC** button at the top opens *Read NFC*. Hold a Bambu Lab spool against the back of the
phone. Its NFC tag sits on the side of the spool, inside, at the cardboard core. Open foil bags first, the foil
shields the tag. Hold still until the phone vibrates. The app jumps to the NFC page by itself whenever it reads
a tag.

There are three possible answers:

- *This is spool* and its number: the Bambu tag is known. You see the fill level and can open the spool.
- Spools of this filament without a Bambu tag are in stock: pick the right one with **This is #12**. If there
  are several, weigh the roll; the spool with the matching amount left is the right one. **None of these, add a
  new one** opens the form instead.
- *This spool is not in stock yet*: **Add it now** opens the form with the filament already chosen. The tag is
  linked to the new spool when you save it.

Once a Bambu tag is linked, the AMS report finds that spool too, so it is assigned to its slot by itself.

Bambu tags are MIFARE Classic. The app derives the keys from the tag's ID and only reads; it never writes to a
tag. Phones whose NFC hardware cannot handle MIFARE Classic cannot read them, and the app says so. Spools of
other brands have no Bambu tag; you find them by their number, or with SpoolCore Pro by an NFC sticker.

### NFC stickers (SpoolCore Pro)

Spools without a Bambu tag get an NFC sticker of type NTAG213, NTAG215 or NTAG216. These are the common round
stickers. Put it on the outside of the spool's side wall, not on the filament.

1. Hold the new NFC sticker to the phone. The app recognises it and shows *An NFC sticker that belongs to no
   spool yet*.
2. **Link to a spool** opens the list of all spools without a Bambu tag. Find the spool and tap it.
3. From then on every scan of that sticker shows the spool with its number, what is left and where it is.

The app only reads the sticker's fixed ID and writes nothing to it, so stickers that are already written or
locked work too. If the spool is not in stock yet, add it first, then hold the sticker to the phone again.
SpoolCore gives no NFC sticker to a spool with a Bambu tag, because it would replace the tag's ID and the AMS
would no longer recognise the roll. A new sticker on a spool replaces the old one.

Keep the NFC sticker away from Bambu Lab rolls while scanning. Their tags sit on both sides near the hub, and the
phone easily reads the Bambu tag instead of the sticker.

## Access from outside

By default SpoolCore answers only in your home network. To use the Android app on the road, switch on the
second port in `docker-compose.yml`:

```yaml
    environment:
      - PUBLIC_PORT=3082
      - PUBLIC_URL=https://spoolcore.example.org/
    ports:
      - "3080:3080"
      - "127.0.0.1:3082:3082"
```

Then put an HTTPS reverse proxy or tunnel in front of `127.0.0.1:3082`. That port answers only requests that
carry the app key, which SpoolCore creates on first start and keeps in its data folder as `app-key`. A normal
browser without the key gets *No access.*, so this way in is meant for the app. Under a sub-path, put the path
into `PUBLIC_URL`, for example `https://spoolcore.example.org/spoolcore/`.

Step by step, with examples for Tailscale Funnel and Caddy: [Access from outside](remote-access.md). What the
app assumes about your network: [Security](../SECURITY.md).

## Backup

Your data lives in two Docker volumes.

The volume `spoolman-data` holds Spoolman's database: manufacturers, filaments and spools with their weights,
prices, locations, archive state and the NFC tag each spool is linked to.

The volume `app-data` is SpoolCore's data folder (`/data` in the container):

| File | Content |
|---|---|
| `store.json` | Empty spools library, which spool sits on which empty spool, slot assignments, print log, weighings, inventories |
| `app-key` | Key for access from outside (only with `PUBLIC_PORT`) |
| `app-log.jsonl` | Diagnostics of NFC scans from the Android app |
| `catalog.json`, `bambu-colors.json` | Catalogue cache, downloaded again if missing |

Back up both volumes together, with the containers stopped. Run this in the `spoolcore` folder:

```bash
docker compose stop
docker run --rm \
  -v spoolcore_spoolman-data:/spoolman:ro \
  -v spoolcore_app-data:/app-data:ro \
  -v "$PWD":/backup \
  alpine tar czf /backup/spoolcore-backup.tar.gz /spoolman /app-data
docker compose start
```

To restore, stop the containers and unpack the archive into the volumes:

```bash
docker compose stop
docker run --rm \
  -v spoolcore_spoolman-data:/spoolman \
  -v spoolcore_app-data:/app-data \
  -v "$PWD":/backup \
  alpine sh -c "rm -rf /spoolman/* /app-data/* && tar xzf /backup/spoolcore-backup.tar.gz -C /"
docker compose start
```

If SpoolCore ever cannot read `store.json` at start, it keeps a copy of the broken file next to it
(`store.json.defekt-` plus a time stamp) and starts with an empty one. Restore from your backup in that case.

## Updating

```bash
cd spoolcore
git pull
docker compose pull spoolman
docker compose up -d --build
```

Your data stays in the volumes. Do not add `-v` to `docker compose down`, that deletes the volumes. For the
Android app, install the new APK over the old one.

## Troubleshooting

### The catalogue does not load

**Add spool** keeps saying the catalogue is loading for the first time. SpoolCore could not download it. Look at
`docker compose logs app` for a line starting with *Catalogue download incomplete*. The server needs HTTPS
access to `donkie.github.io` and `raw.githubusercontent.com`. It tries again every hour by itself. If your server
cannot reach these hosts, point `CATALOG_URL` and `BAMBU_COLORS_URL` at a copy you host yourself.

### "Spoolman cannot be reached"

SpoolCore shows this when Spoolman does not answer. Check with `docker compose ps` that both containers run, and
read `docker compose logs spoolman`. If you run Spoolman somewhere else, `SPOOLMAN_URL` must point there.

### The direct connection does not work

**Settings → Connect a printer directly** shows the state. *The printer refuses the access code*: read the code on
the printer again and enter it. *Connection lost*: check that the printer is on, that its IP address is still the
same and that LAN-only mode and developer mode are on. *Waiting for the first report*: the connection is up but the
printer sends nothing. Usually the serial number is wrong.

While the connection is down, the **Printer** page shows the printer as off. SpoolCore keeps trying by itself, in
the end every five minutes, and reports the state anew as soon as the printer is back.

### The printer page stays empty

**Printer** says *Home Assistant has not sent a printer state yet*. Check in Home Assistant that the
`rest_command` was reloaded, that the automation exists and is switched on, and what its traces say. The address
in the automation must be the one Home Assistant reaches SpoolCore at, not `localhost`. To test the way from
Home Assistant to SpoolCore, run this from a terminal on the Home Assistant machine, while nothing is printing:

```bash
curl -X POST -H 'content-type: application/json' -d '{"status":"idle"}' http://192.168.1.50:3080/api/hook/printer
```

The answer `{"ok":true}` means SpoolCore is reachable and the problem is in the automation.

### A print was not booked

Open the **Log** on the printer page. *not booked, no spool assigned* means the slot had no spool: book it with
**Pick spool**, and assign spools to the slots before the next print. *Usage unknown, the printer reported no
weight* means the print weight sensor had no grams for the trays; enter them yourself. [Printers](printers.md)
explains when ha-bambulab provides the print weight.

### The log says "Ended unclear"

SpoolCore did not see the end of a print, because Home Assistant or the server was down, and only noticed when
the next print started. It booked the share of the last progress it knew. If that is wrong, **Undo** it and
book the right amount with **Book usage by hand** in the spool panel.

### The app does not find the server

The app says *Your stock is not reachable*. Check that the phone is in your home Wi-Fi, not in a guest network
or on mobile data, and that the address includes the port, like `192.168.1.50:3080`. Open
`http://192.168.1.50:3080/health` in the phone's browser: it should answer with a line that contains
`"spoolcore"`. If the browser cannot reach it either, look at the server's firewall. Correct the address on the
error screen and tap **Try again**.

### The app works at home but not on the road

Check that `PUBLIC_PORT` and `PUBLIC_URL` are set and the container was restarted. `PUBLIC_URL` must start with
`https://`, have the host in lowercase and end with a slash. Then open the app once at home so it picks up the
public address. From outside, `https://spoolcore.example.org/health` should answer with status 401 and
*No access.* (in German on an instance with `SPOOLCORE_LANG=de`). That shows the proxy reaches SpoolCore. If the app says its key no longer fits, open it once at home and it fetches the new
one.

### The phone does not read an NFC tag

NFC has to be switched on. Hold the spool still against the phone until it vibrates, and open foil bags first.
*This is not a Bambu tag, or this phone cannot read this tag type* means either a tag of another kind
or a phone without MIFARE Classic support. *The NFC tag cannot be unlocked* usually means it is not a Bambu Lab spool.
Every scan is logged on your server; `docker compose exec app tail -n 30 /data/app-log.jsonl` shows whether the
tag was found, read and answered.
