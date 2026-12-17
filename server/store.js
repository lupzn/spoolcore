// JSON store for everything Spoolman does not hold: empty-spool library, slot mapping,
// printer state, print log, weighings and the running stocktake.
import fs from 'node:fs';
import path from 'node:path';
import { INSTANCE_LANG, tr } from './i18n.js';

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
const FILE = path.join(DATA_DIR, 'store.json');
// The slots every installation manages: the first AMS and the external spool.
export const SLOT_KEYS = ['ams1', 'ams2', 'ams3', 'ams4', 'ext'];
// Every slot a Bambu Lab printer can report. AMS trays are numbered the way Home Assistant's integration counts
// them: AMS 1 holds ams1 to ams4, AMS 4 holds ams13 to ams16. AMS HT units have one tray each, the H2D has a
// second external spool. Slots beyond SLOT_KEYS are managed with SpoolCore Pro.
export const ALL_SLOT_KEYS = [...Array.from({ length: 16 }, (_, i) => 'ams' + (i + 1)), ...Array.from({ length: 8 }, (_, i) => 'ht' + (i + 1)), 'ext', 'ext2'];
export const isSlotKey = (k) => ALL_SLOT_KEYS.includes(k);
// Empty spools every new stock starts with. Their names follow the language of the request as long as
// nobody renamed them (see emptyView in server.js).
export const BUNDLED_EMPTIES = ['e-bambu', 'e-sunlu'];

function blank() {
  return {
    seq: 1,
    empties: [
      // Reference weights from SpoolmanDB; "verified" flips once the user saves an own measurement.
      { id: 'e-bambu', name: tr(INSTANCE_LANG, 'empty.e-bambu'), vendor: 'Bambu Lab', kind: 'plastic', weight: 250, color: null, verified: false, note: tr(INSTANCE_LANG, 'empty.note_reference') },
      { id: 'e-sunlu', name: tr(INSTANCE_LANG, 'empty.e-sunlu'), vendor: 'Sunlu', kind: 'plastic', weight: 189, color: null, verified: false, note: tr(INSTANCE_LANG, 'empty.note_reference') },
    ],
    spoolMeta: {},
    slots: Object.fromEntries(SLOT_KEYS.map((k) => [k, { spoolId: null, sig: undefined, since: null }])),
    printer: { snapshot: null, seenAt: null, job: null },
    log: [],
    weighings: [],
    uses: [], // usage booked by hand, for the Pro statistics
    ignoredPrinters: {}, // printers removed from the printer page, by id ('-': reports without one)
    slotChanges: [], // spools swapped in a slot that wait for an answer (which spool is it?)
    inventory: null,
    inventories: [],
  };
}

function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  try {
    const d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    const b = blank();
    for (const k of Object.keys(b)) if (d[k] === undefined) d[k] = b[k];
    for (const k of SLOT_KEYS) if (!d.slots[k]) d.slots[k] = { spoolId: null, sig: undefined, since: null };
    return d;
  } catch (e) {
    if (e.code !== 'ENOENT') {
      // Never start over a store we could not read: keep the broken file for inspection.
      const bad = FILE + '.defekt-' + Date.now();
      try { fs.copyFileSync(FILE, bad); } catch {}
      console.error(tr(INSTANCE_LANG, 'log.store_unreadable'), bad, e.message);
    }
    return blank();
  }
}

export const db = load();

let timer = null;
export function save() {
  if (timer) return;
  timer = setTimeout(() => { timer = null; flush(); }, 120);
}
export function flush() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, FILE);
}
export function nextId(prefix) {
  const id = prefix + db.seq++;
  save();
  return id;
}
export function slotOf(spoolId) {
  return Object.keys(db.slots).find((k) => db.slots[k].spoolId === spoolId) || null;
}
export const slotState = (key) => (db.slots[key] ||= { spoolId: null, sig: undefined, since: null });
