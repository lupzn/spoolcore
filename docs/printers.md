# Printers

SpoolCore books filament by itself once it knows what the printer is doing. In the free version that works
with Bambu Lab printers, through Home Assistant and the community integration
[ha-bambulab](https://github.com/greghesp/ha-bambulab), or without Home Assistant through a
[direct connection](#without-home-assistant) in your home network. Without a printer connection SpoolCore is still a
complete inventory: you weigh spools, run inventories and book usage by hand. See the [manual](manual.md).

## What SpoolCore reads

The free version reads one AMS with four slots plus the external spool. In the app these are five slots:
Slot 1 to Slot 4 and External. For every print it takes the print status, the progress and the print weight,
which ha-bambulab splits into grams per AMS tray.

SpoolCore Pro also reads AMS 2 to 4, up to eight AMS HT units and the second external spool of the H2D. The
printer page then shows one row per AMS, followed by the AMS HT units and the external spools.

So far SpoolCore has been tested on one setup: an A1 with AMS lite. Every other line in the table below follows
from what the code reads and from what ha-bambulab reports. If you run one of the untested setups, a short
report in the issue tracker helps.

## Compatibility

| Printer | AMS | Status in the free version | Notes |
|---|---|---|---|
| A1 | AMS lite | Tested | The setup SpoolCore was built on. |
| A1 | none | Should work, untested | Only the External slot gets booked. |
| A1 mini | AMS lite or none | Should work, untested | |
| P1P, P1S | one AMS or none | Should work, untested | |
| X1, X1 Carbon, X1E | one AMS or none | Should work, untested | |
| P2S, H2S | one AMS with four slots | Should work, untested | The print weight needs extra setup on newer firmware, see step 1 below. |
| H2D, H2D Pro | any | Pro, untested | Both external spools and every AMS are read with SpoolCore Pro. |
| Any Bambu Lab printer | two to four AMS units | First AMS only; Pro, untested | See below. |
| Any Bambu Lab printer | AMS HT | Pro, untested | ha-bambulab lists no grams per AMS HT tray. SpoolCore books what the other trays do not account for to the AMS HT that was printing. |
| Printers of other makers | | Not supported yet | SpoolCore works as a plain inventory without a printer. |

The model matters less than the setup. In the free version that means one AMS with up to four slots and the
external spool. Other printers that ha-bambulab supports fall under the same rule. Its README has the current
list of models.

### What happens with a second AMS

Without Pro, SpoolCore manages the first AMS only. The grams a print draws from a further AMS, an AMS HT or a
second external spool are not booked to any spool. They wait in the log as open lines, for example
*AMS 2 · Slot 1*, and you book them to the right spool by hand. The printer page says how many further units the
printer reports.

With SpoolCore Pro every AMS gets its own row on the printer page. Bambu Lab spools are recognised by their Bambu tag
in every AMS, other spools you assign yourself, and prints are booked from every slot. Pro needs the two extra
fields of the blueprint, see step 4.

### Spools without a Bambu tag

The AMS recognises only Bambu Lab spools by their NFC tag, because it accepts signed Bambu tags only. Spools of
other brands work just as well, you assign them to their slot in SpoolCore yourself. With SpoolCore Pro such
spools can carry an NFC tag, so the app recognises them too (see the [manual](manual.md)).

## Without Home Assistant

SpoolCore can also read one Bambu Lab printer directly: MQTT over TLS on port 8883 for the state, and the print file
over FTPS on port 990 for the grams per slot. You set it under **Settings → Connect a printer directly** or with
the environment variables `BAMBU_HOST`, `BAMBU_SERIAL`, `BAMBU_ACCESS_CODE` and `BAMBU_NAME`. SpoolCore only reads;
it never sends the printer a command.

The printer has to run in LAN-only mode with developer mode on, which turns off Bambu Cloud and the phone app. The
[manual](manual.md#without-home-assistant) explains the rest. This path has been tested on an A1 with AMS lite;
a report from a P1, X1 or H2D in the issue tracker helps.

## Setup with Home Assistant

You need Home Assistant 2025.1.1 or later (the minimum ha-bambulab names) and a running SpoolCore that Home
Assistant can reach over the network.

### 1. Install ha-bambulab and add the printer

ha-bambulab is in the default HACS store. Its README describes the other ways to install it. Then add the
printer in Home Assistant, either with your Bambu Lab account (cloud) or in LAN mode with the printer's serial
number, IP address and access code.

Check the sensor *Print weight* once a print has started. Its attributes should list grams per tray, in the form
`AMS 1 Tray 1: 12.4`. SpoolCore books from exactly these values. According to the ha-bambulab documentation,
the print weight comes from the Bambu Lab account or from the print file on the printer. On the H2D, H2S and
P2S with newer firmware it also needs external storage switched on and a USB drive or SD card in the printer.

### 2. Add the rest_command

Copy the block from [`homeassistant/rest_command.yaml`](../homeassistant/rest_command.yaml) into your
`configuration.yaml`. If you already have a `rest_command:` section, merge it there. Then reload:
*Developer tools > YAML > RESTful commands*.

### 3. Import the blueprint

*Settings > Automations & scenes > Blueprints > Import blueprint*, then paste:

```
https://github.com/lupzn/spoolcore/blob/main/homeassistant/blueprints/spoolcore.yaml
```

### 4. Create an automation from it

Open the blueprint *SpoolCore: report the printer state* and create an automation.

For *Address of your SpoolCore* enter the address under which Home Assistant reaches SpoolCore, without a
slash at the end, for example `http://192.168.1.50:3080`. Use the network address of the machine.
`localhost` usually does not work, because Home Assistant runs in its own container or on its own device.

Then pick the sensors. The pickers only offer entities of ha-bambulab. Entity IDs start with the name of your
printer and end in a word that depends on the language Home Assistant had when the printer was added:

| Field | English ID ends with | German ID ends with |
|---|---|---|
| Print status | `print_status` | `druckstatus` |
| Print progress | `print_progress` | `druckfortschritt` |
| Print weight | `print_weight` | `gewicht_des_drucks` |
| AMS slot 1 to 4 | `tray_1` to `tray_4` | `slot_1` to `slot_4` |
| Task name (optional) | `task_name` | `name_der_aufgabe` |
| End time (optional) | `end_time` | `endzeit` |
| Active tray (optional) | `active_tray` | `aktiver_slot` |
| External spool (optional) | `external_spool` | `externe_spule` |

For the four AMS slots, take the trays of the first AMS (`ams_1_tray_1` and so on). The last field,
*External spool active*, is a binary sensor: the *Active* sensor that ha-bambulab creates for the external
spool.

The first four fields are required. The optional ones add the following:

- *Task name*: prints appear under their name in the log. SpoolCore also uses the name to notice when a new
  print starts before the end of the last one was reported.
- *End time*: the printer page shows when the print will be done.
- *Active tray*: SpoolCore notes which slot a print draws from. If the printer reports no weight, the log can
  then at least say which slot was used.
- *External spool*: the External slot shows what the printer reports for it.
- *External spool active*: marks the External slot as in use while it feeds the printer.
- *Further AMS units* (SpoolCore Pro): pick AMS 2 to 4 and every AMS HT as devices. ha-bambulab names them
  after the printer with `_AMS_2` and so on at the end, AMS HT units `_AMS_128` and up. SpoolCore finds their
  slots by itself. AMS 1 stays in the four slot fields.
- *Second external spool* (SpoolCore Pro, H2D): the second *External spool* sensor.

The automation sends the printer state whenever the status, the progress, the print weight or one of the four
trays changes, every ten minutes, and when Home Assistant starts. It sends only to the address you entered.
A spool swapped in a further AMS therefore shows up with the next status change or within ten minutes.

### Several printers

Create one automation per printer from the same blueprint. Every report names its printer: its Home Assistant
device, and the name you gave that device, otherwise its model. The integration's own device name ends in the
serial number, so SpoolCore never shows it. An automation made from an older version of the blueprint sends no
printer; import the blueprint again to update it.

Without Pro, SpoolCore follows the first printer that reports. The printer page names any other printer Home
Assistant reports, and its prints are not booked. After you replace a printer, press *Use … instead* there: the
new printer takes over the slots, and an assignment stays as long as the new printer reports the same filament in
that slot.

With SpoolCore Pro every printer gets its own section on the printer page, and its prints are booked like those
of the first one. The log names the printer of each print, and on a spool's page the slot buttons are grouped by
printer. A spool sits in one slot at a time: assigning it in another printer frees its old slot.

*Add printer* on the printer page connects a further one, either directly in the home network (address, serial
number, LAN access code) or through Home Assistant (a further automation from the blueprint, linked in the dialog).
The first printer is free, every further one needs Pro. A direct connection that has not reported yet is listed
with its state at the top of the printer page.

*Remove* stands next to every printer that is not printing. It frees the spools in its slots, deletes its direct
connection if it has one, and keeps the stock and the log. SpoolCore ignores the printer's reports from then on;
*Add printer → Through Home Assistant* lists it under *Removed printers* with *Take back*. Removing the first
printer moves the next one into its place with its spools.

An AMS keeps its place while the printer is off. Once the printer runs and no longer reports a unit, the printer
page offers *Remove* for it. That frees the spools in its slots, and the unit comes back with the printer's next
report. While the printer is off SpoolCore refuses to remove a unit, because then every unit looks gone.

### 5. Check that it works

1. Open **Printer** in SpoolCore. Within a few seconds it shows the five slots, each with what the printer
   reports there, for example *Printer reports PLA Basic Black (10101)*. If the page keeps saying
   *Home Assistant has not sent a printer state yet*, look at the troubleshooting part of the
   [manual](manual.md#troubleshooting).
2. Give every slot its spool with **Assign spool**. Bambu Lab spools whose Bambu tag SpoolCore already knows are
   assigned by themselves. When you assign a slot that holds a spool with a Bambu tag, SpoolCore remembers the tag and
   recognises that spool from then on.
3. Start a small print. The printer page shows *Printing:* with the name of the task, the grams the slicer
   calculated and the note *Usage is booked when the print ends.* Each slot in use shows *This print:* with its
   share.
4. When the print is done, the **Log** on the same page lists it as *Done*, with one line per slot, such as
   *12.4 g from Bambu Lab PLA Basic Black (10101)*. The spool in the stock has that much less.

## How the booking works

- A finished print books the grams the slicer calculated, per slot.
- A cancelled or failed print books the share that matches its progress. The log marks it *estimated*.
- If the printer goes from printing straight to ready, SpoolCore treats it like a cancelled print.
- If SpoolCore misses the end of a print (Home Assistant or the server was down) and then sees a new print
  start, it closes the old one as *Ended unclear at* its last progress and books that share.
- While the printer is off, an unfinished print stays open until the next report.
- If no spool is assigned to a slot, the usage stays in the log as an open item. You book it afterwards with
  **Pick spool**.
- If the printer reported no weight at all, the log says *Usage unknown, the printer reported no weight*. You
  enter the grams and pick the spool.
- Every booking in the log can be taken back with **Undo**.

SpoolCore keeps the slot assignment in step with the AMS. When the printer reports a different filament in a
slot than before, the assignment is dropped, because the spool was obviously swapped. An empty AMS slot drops it
too. Two cases keep an assignment. An AMS that starts up reports every slot empty until it has read its trays:
for two minutes after the printer comes on, a slot that reads empty and has not been read yet is left alone. And
a spool you assign while the printer is off or cannot be reached keeps its slot: the first report after that is
taken as the state of that spool, not as a swap. The External slot has no sensor that sees a spool, so its
assignment stays until you change it. If you
swap one spool without a Bambu tag for another and the printer still reports the same type and colour for that slot,
SpoolCore cannot notice the swap: assign the new spool yourself.
