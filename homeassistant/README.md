# Printer connection through Home Assistant

The stock books filament by itself when it knows what the printer is doing. Home Assistant tells it:
the [ha-bambulab](https://github.com/greghesp/ha-bambulab) integration knows the print status, the grams per
AMS slot and which spool sits where, and a small automation passes that on.

Works with Bambu Lab printers with one AMS or AMS lite (four slots) plus the external spool. With SpoolCore Pro
also AMS 2 to 4, AMS HT and the second external spool of the H2D: pick them in the optional fields *Further AMS
units* (as devices) and *Second external spool*. Several printers need SpoolCore Pro and one automation each.

## Setup

1. **ha-bambulab** is installed and shows your printer.
2. **Add the rest_command.** Copy the block from [`rest_command.yaml`](rest_command.yaml) into your
   `configuration.yaml`. Then reload: *Developer tools > YAML > RESTful commands*.
3. **Import the blueprint.** *Settings > Automations & scenes > Blueprints > Import blueprint* and paste:

   ```
   https://github.com/lupzn/spoolcore/blob/main/homeassistant/blueprints/spoolcore.yaml
   ```

4. **Create an automation from it.** Enter the address of your SpoolCore as Home Assistant reaches it
   (for example `http://192.168.1.50:3080`) and pick the sensors of your printer. The pickers only offer
   Bambu Lab entities. The entity names depend on the language Home Assistant had when the printer was added:

   | Field | English name ends with | German name ends with |
   |---|---|---|
   | Print status | `print_status` | `druckstatus` |
   | Print progress | `print_progress` | `druckfortschritt` |
   | Print weight | `print_weight` | `gewicht_des_drucks` |
   | AMS slot 1 to 4 | `tray_1` … `tray_4` | `slot_1` … `slot_4` |
   | Task name | `task_name` | `name_der_aufgabe` |
   | End time | `end_time` | `endzeit` |
   | Active tray | `active_tray` | `aktiver_slot` |
   | External spool | `external_spool` | `externe_spule` |

5. Open **Printer** in SpoolCore. Within a few seconds it shows the printer and what the AMS reports.

## What gets sent, and where

Only to the address you entered, inside your network: print status, progress, task name, print weight with
the grams per tray, and for each slot the attributes ha-bambulab provides (filament type, colour, chip id).
Nothing goes anywhere else.

## How the booking works

- A print that finishes books the grams the slicer calculated, per slot.
- A print that fails or is cancelled books the share that matches its progress.
- If no spool is assigned to a slot, the print lands in the log as an open item, and you assign it afterwards.
- Spools with a Bambu Lab chip are recognised by the AMS and assigned by themselves once their chip is known.
