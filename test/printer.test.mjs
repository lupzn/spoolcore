// The printer bridge: Home Assistant reports the printer, SpoolCore keeps the slots in sync and books the
// filament a print used. Runs the real modules against a stand-in for Spoolman that records every booking.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';

const UUID1 = '11111111111111111111111111111111';
const UUID2 = '22222222222222222222222222222222';
const UUID3 = '33333333333333333333333333333333';

// ---------- Spoolman stand-in ----------
let spools = [];
let bookings = [];
const filament = (name, color) => ({ id: 1, name, material: 'PLA', color_hex: color, vendor: { name: 'Bambu Lab' }, external_id: null });
const freshSpools = () => [
  { id: 1, archived: false, used_weight: 0, extra: { tag: JSON.stringify(UUID1) }, filament: filament('Weiß', 'FFFFFF') },
  { id: 2, archived: false, used_weight: 0, extra: {}, filament: filament('Schwarz', '000000') },
  { id: 3, archived: false, used_weight: 0, extra: {}, filament: filament('Rot', 'FF0000') },
  { id: 4, archived: false, used_weight: 0, extra: { tag: JSON.stringify(UUID2) }, filament: filament('Blau', '0000FF') },
  { id: 5, archived: false, used_weight: 0, extra: { tag: JSON.stringify(UUID3) }, filament: filament('Grün', '00FF00') },
];
const stub = http.createServer(async (q, s) => {
  let raw = '';
  for await (const c of q) raw += c;
  const body = raw ? JSON.parse(raw) : null;
  const send = (status, data) => { s.writeHead(status, { 'content-type': 'application/json' }); s.end(JSON.stringify(data)); };
  const url = new URL(q.url, 'http://x');
  let m;
  if (q.method === 'GET' && url.pathname === '/api/v1/spool') return send(200, spools);
  if (q.method === 'GET' && url.pathname === '/api/v1/field/spool') return send(200, [{ key: 'tag' }]);
  if ((m = /^\/api\/v1\/spool\/(\d+)(\/use)?$/.exec(url.pathname))) {
    const sp = spools.find((x) => x.id === Number(m[1]));
    if (!sp) return send(404, { detail: 'no spool' });
    if (q.method === 'GET') return send(200, sp);
    if (q.method === 'PUT' && m[2]) { bookings.push({ id: sp.id, grams: body.use_weight }); sp.used_weight += body.use_weight; return send(200, sp); }
    if (q.method === 'PATCH') { Object.assign(sp, body, { extra: { ...sp.extra, ...(body.extra || {}) } }); return send(200, sp); }
  }
  send(500, { detail: 'stub says no' });
});

// ---------- what the Home Assistant blueprint sends ----------
const NONE = '0000000000000000';
const tray = ({ uuid = null, type = 'PLA', color = '#FFFFFFFF', name = 'Bambu PLA Basic' } = {}) => ({
  state: name, name, type, color, empty: false, cols: [color], tray_uuid: uuid || '0'.repeat(32), tag_uid: uuid ? 'AABBCCDD00000000' : NONE, filament_id: 'GFA00',
});
const EMPTY = { state: 'Empty', empty: true };
const report = ({ status = 'idle', progress = 0, task = 'Würfel', weight = 0, weights = {}, active = {}, extActive = 'off', slots = {}, ...more } = {}) => ({
  status, progress: String(progress), task, weight: String(weight), weight_attrs: weights, end: '', active, ext_active: extActive,
  slots: { ams1: EMPTY, ams2: EMPTY, ams3: EMPTY, ams4: EMPTY, ext: { state: 'unknown' }, ...slots }, ...more,
});

let dir, P, S;
before(async () => {
  stub.listen(0, '127.0.0.1');
  await once(stub, 'listening');
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spoolcore-printer-'));
  process.env.DATA_DIR = dir;
  process.env.SPOOLMAN_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.SPOOLCORE_LANG = 'de';
  S = await import('../server/store.js');
  P = await import('../server/printer.js');
});
// The store writes 120 ms after the last change: let that finish before the folder goes.
after(async () => { await new Promise((r) => setTimeout(r, 300)); stub.close(); fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => {
  spools = freshSpools();
  bookings = [];
  S.db.printer = { snapshot: null, seenAt: null, job: null };
  for (const k of Object.keys(S.db.slots)) S.db.slots[k] = { spoolId: null, sig: undefined, since: null };
  S.db.log = [];
  S.db.slotChanges = [];
  delete S.db.otherPrinters;
  delete S.db.proPrinters;
  S.db.ignoredPrinters = {};
});

const slotOfView = (key) => P.printerView().slots.find((s) => s.key === key);

test('a chipped Bambu Lab spool in the AMS is found by its tag and put into its slot', async () => {
  await P.ingest(report({ slots: { ams2: tray({ uuid: UUID1 }) } }));
  assert.equal(slotOfView('ams2').spoolId, 1);
  assert.equal(S.slotOf(1), 'ams2');
});

test('a finished print books the grams of each tray to the spool in it', async () => {
  const slots = { ams2: tray({ uuid: UUID1 }) };
  await P.ingest(report({ status: 'running', progress: 10, weight: 30, weights: { 'AMS 1 Tray 2': 30 }, active: { ams_index: 0, tray_index: 1 }, slots }));
  await P.ingest(report({ status: 'finish', progress: 100, slots }));
  assert.deepEqual(bookings, [{ id: 1, grams: 30 }]);
  const entry = S.db.log[0];
  assert.equal(entry.result, 'finish');
  assert.deepEqual(entry.items.map(({ slot, planned, grams, applied, spoolId }) => ({ slot, planned, grams, applied, spoolId })),
    [{ slot: 'ams2', planned: 30, grams: 30, applied: true, spoolId: 1 }]);
});

test('a print that fails halfway books the share it got through, marked as an estimate', async () => {
  const slots = { ams2: tray({ uuid: UUID1 }) };
  await P.ingest(report({ status: 'running', progress: 40, weight: 50, weights: { 'AMS 1 Tray 2': 50 }, slots }));
  await P.ingest(report({ status: 'failed', progress: 40, slots }));
  assert.deepEqual(bookings, [{ id: 1, grams: 20 }]);
  assert.equal(S.db.log[0].estimated, true);
});

test('what the trays do not account for came from the external spool', async () => {
  const slots = { ams2: tray({ uuid: UUID1 }), ext: tray({ type: 'PETG', color: '#000000FF' }) };
  await P.ingest(report({ slots }));
  await P.assignSlot('ext', 2);
  await P.ingest(report({ status: 'running', progress: 5, weight: 40, weights: { 'AMS 1 Tray 2': 25 }, slots }));
  await P.ingest(report({ status: 'finish', progress: 100, slots }));
  assert.deepEqual(bookings.sort((a, b) => a.id - b.id), [{ id: 1, grams: 25 }, { id: 2, grams: 15 }]);
});

test('a spool assigned by hand leaves its slot when the printer reports a different filament there', async () => {
  await P.ingest(report({ slots: { ams3: tray({ color: '#FF0000FF', name: 'Generic PLA' }) } }));
  await P.assignSlot('ams3', 3);
  assert.equal(slotOfView('ams3').spoolId, 3);
  await P.ingest(report({ slots: { ams3: tray({ color: '#00FF00FF', name: 'Generic PLA' }) } }));
  assert.equal(slotOfView('ams3').spoolId, null);
});

// ---------- a printer that is off, and one that starts up ----------
const UUID9 = '99999999999999999999999999999999';
const OFF = { state: 'unavailable' };
// The whole integration is gone (printer in LAN-only mode, Home Assistant cannot reach it): nothing is known.
const unreachable = () => report({ status: 'unavailable', slots: { ams1: OFF, ams2: OFF, ams3: OFF, ams4: OFF, ext: OFF } });
const BLACK = tray({ color: '#000000FF' });

test('a spool assigned while the printer cannot be reached stays when the printer comes back with what was loaded', async () => {
  // Seen on a real A1 on 15.12.2026: a grey spool in slot 3, slot 4 empty, then two black spools loaded and
  // assigned in the app while Home Assistant had no connection to the printer.
  await P.ingest(report({ slots: { ams3: tray({ color: '#D1D3D5FF' }) } }));
  await P.assignSlot('ams3', 3);
  await P.ingest(unreachable());
  await P.assignSlot('ams3', 2);
  await P.assignSlot('ams4', 3);
  await P.ingest(report({ slots: { ams3: BLACK, ams4: BLACK } }));
  assert.equal(slotOfView('ams3').spoolId, 2);
  assert.equal(slotOfView('ams4').spoolId, 3);
  // That report is the baseline from here on: another filament is a swap again.
  await P.ingest(report({ slots: { ams3: tray({ color: '#00FF00FF' }), ams4: BLACK } }));
  assert.equal(slotOfView('ams3').spoolId, null);
  assert.equal(slotOfView('ams4').spoolId, 3);
});

test('a spool assigned while the printer is off does not inherit the chip of the spool it replaced', async () => {
  const before = { ams2: tray({ uuid: UUID9 }) };
  await P.ingest(report({ slots: before }));
  // Switched off, Home Assistant keeps showing the last trays.
  await P.ingest(report({ status: 'offline', slots: before }));
  await P.assignSlot('ams2', 2);
  assert.deepEqual(spools.find((s) => s.id === 2).extra, {}, 'the chip in the old report is not this spool');
  await P.ingest(report({ slots: { ams2: tray({ color: '#000000FF', name: 'Generic PLA' }) } }));
  assert.equal(slotOfView('ams2').spoolId, 2);
});

test('a chip the printer reads after it comes back outranks a spool assigned while it was off', async () => {
  await P.ingest(unreachable());
  await P.assignSlot('ams2', 2);
  await P.ingest(report({ slots: { ams2: tray({ uuid: UUID1 }) } }));
  assert.equal(slotOfView('ams2').spoolId, 1);
});

test('the empty slots an AMS reports while it starts up do not cost a spool its slot', async () => {
  await P.ingest(report({ slots: { ams3: BLACK } }));
  await P.assignSlot('ams3', 2);
  await P.ingest(report({ status: 'offline', slots: { ams3: BLACK } }));
  // Switched on: for some seconds every slot reads empty, then the AMS has read its trays.
  await P.ingest(report());
  assert.equal(slotOfView('ams3').spoolId, 2);
  await P.ingest(report({ slots: { ams3: BLACK } }));
  assert.equal(slotOfView('ams3').spoolId, 2);
  // Once the slot has been read, empty means the spool was taken out.
  await P.ingest(report());
  assert.equal(slotOfView('ams3').spoolId, null);
});

test('a spool loaded and assigned with the printer off is still in its slot after the printer has started up', async () => {
  const grey = { ams3: tray({ color: '#D1D3D5FF' }) };
  await P.ingest(report({ slots: grey }));
  await P.ingest(report({ status: 'offline', slots: grey }));
  await P.assignSlot('ams3', 2);
  await P.ingest(report());
  await P.ingest(report({ slots: { ams3: BLACK } }));
  assert.equal(slotOfView('ams3').spoolId, 2);
});

test('a different filament after the start-up is still a swap', async () => {
  await P.ingest(report({ slots: { ams3: BLACK } }));
  await P.assignSlot('ams3', 2);
  await P.ingest(report({ status: 'offline', slots: { ams3: BLACK } }));
  await P.ingest(report());
  await P.ingest(report({ slots: { ams3: tray({ color: '#FF0000FF' }) } }));
  assert.equal(slotOfView('ams3').spoolId, null);
});

test('a slot that is still empty two minutes after the printer came on gives its spool up', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  await P.ingest(report({ slots: { ams3: BLACK } }));
  await P.assignSlot('ams3', 2);
  await P.ingest(report({ status: 'offline', slots: { ams3: BLACK } }));
  await P.ingest(report());
  t.mock.timers.tick(119 * 1000);
  await P.ingest(report());
  assert.equal(slotOfView('ams3').spoolId, 2);
  t.mock.timers.tick(2 * 1000);
  await P.ingest(report());
  assert.equal(slotOfView('ams3').spoolId, null);
});

test('a slot that goes empty while the printer is on gives its spool up at once', async () => {
  await P.ingest(report({ slots: { ams3: BLACK } }));
  await P.assignSlot('ams3', 2);
  await P.ingest(report());
  assert.equal(slotOfView('ams3').spoolId, null);
});

test('the bare "printer is off" of the direct connection keeps the spools and makes the next report a start-up', async () => {
  await P.ingest(report({ slots: { ams3: BLACK } }));
  await P.assignSlot('ams3', 2);
  // The direct connection knows only that the printer is gone: no slots, no print.
  await P.ingest({ status: 'offline' });
  assert.equal(P.printerView().on, false);
  assert.equal(slotOfView('ams3').spoolId, 2);
  await P.ingest(report());
  assert.equal(slotOfView('ams3').spoolId, 2);
  await P.ingest(report({ slots: { ams3: BLACK } }));
  assert.equal(slotOfView('ams3').spoolId, 2);
});

test('a print goes on and is booked when the direct connection drops for a moment', async () => {
  const slots = { ams2: tray({ uuid: UUID1 }) };
  await P.ingest(report({ status: 'running', progress: 10, weight: 30, weights: { 'AMS 1 Tray 2': 30 }, active: { ams_index: 0, tray_index: 1 }, slots }));
  await P.ingest({ status: 'offline' });
  await P.ingest(report({ status: 'running', progress: 60, weight: 30, weights: { 'AMS 1 Tray 2': 30 }, active: { ams_index: 0, tray_index: 1 }, slots }));
  await P.ingest(report({ status: 'finish', progress: 100, slots }));
  assert.deepEqual(bookings, [{ id: 1, grams: 30 }]);
  assert.equal(S.db.log.length, 1);
});

// ---------- a spool swapped in the AMS: the phone asks which spool it is ----------
const changes = () => P.slotChanges();

test('a spool without a chip put into a slot asks which spool it is, and the slot waits for the answer', async () => {
  await P.ingest(report({ slots: { ams3: BLACK } }));
  await P.assignSlot('ams3', 2);
  await P.ingest(report({ slots: { ams3: tray({ color: '#BC2726FF', name: 'Generic PLA' }) } }));
  const c = changes();
  assert.equal(c.length, 1);
  assert.equal(c[0].slot, 'ams3');
  assert.equal(c[0].spoolId, null);
  assert.equal(c[0].reported.color, 'BC2726');
  assert.equal(c[0].previous, 2, 'the spool that left the slot');
  await P.resolveSlotChange(c[0].id, 14);
  assert.equal(slotOfView('ams3').spoolId, 14);
  assert.deepEqual(changes(), []);
});

test('a known chip is put into its slot and only asks for a confirmation', async () => {
  await P.ingest(report({ slots: { ams2: BLACK } }));
  await P.ingest(report({ slots: { ams2: tray({ uuid: UUID1 }) } }));
  const [c] = changes();
  assert.equal(c.spoolId, 1);
  assert.equal(c.chip, true);
  assert.equal(slotOfView('ams2').spoolId, 1, 'already in place before anyone confirms');
  await P.resolveSlotChange(c.id, 1);
  assert.deepEqual(changes(), []);
  assert.equal(slotOfView('ams2').spoolId, 1);
});

test('nothing to ask the first time a slot is seen, when the printer starts up, or when a spool was assigned by hand first', async () => {
  await P.ingest(report({ slots: { ams1: BLACK, ams3: BLACK } }));
  assert.deepEqual(changes(), [], 'a fresh installation learns the slots without asking');
  await P.assignSlot('ams3', 2);
  await P.ingest(report({ status: 'offline', slots: { ams3: BLACK } }));
  await P.ingest(report());
  await P.ingest(report({ slots: { ams1: BLACK, ams3: BLACK } }));
  assert.deepEqual(changes(), [], 'the empty slots while it starts up are no swap');
  await P.ingest(unreachable());
  await P.assignSlot('ams3', 3);
  await P.ingest(report({ slots: { ams1: BLACK, ams3: tray({ color: '#FFFFFFFF' }) } }));
  assert.deepEqual(changes(), [], 'assigned with the printer off: the report is about that spool');
});

test('a slot taken empty or swapped again replaces the open question; assigning by hand answers it', async () => {
  await P.ingest(report({ slots: { ams3: BLACK } }));
  await P.ingest(report({ slots: { ams3: tray({ color: '#BC2726FF' }) } }));
  await P.ingest(report({ slots: { ams3: tray({ color: '#00FF00FF' }) } }));
  assert.equal(changes().length, 1);
  assert.equal(changes()[0].reported.color, '00FF00');
  await P.ingest(report());
  assert.deepEqual(changes(), [], 'the spool was taken out again');
  await P.ingest(report({ slots: { ams3: tray({ color: '#BC2726FF' }) } }));
  assert.equal(changes().length, 1);
  await P.assignSlot('ams3', 14);
  assert.deepEqual(changes(), []);
});

test('an answer can also be no spool from the stock, and an unknown or answered question is refused', async () => {
  await P.ingest(report({ slots: { ams3: BLACK } }));
  await P.ingest(report({ slots: { ams3: tray({ color: '#BC2726FF' }) } }));
  const [c] = changes();
  await P.resolveSlotChange(c.id, null);
  assert.deepEqual(changes(), []);
  assert.equal(slotOfView('ams3').spoolId, null);
  await assert.rejects(P.resolveSlotChange(c.id, 2), { status: 404 });
});

test('a question nobody answered for a day goes away by itself', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  await P.ingest(report({ slots: { ams3: BLACK } }));
  await P.ingest(report({ slots: { ams3: tray({ color: '#BC2726FF' }) } }));
  t.mock.timers.tick(25 * 3600 * 1000);
  assert.deepEqual(changes(), []);
});

test('usage from a second AMS is never booked to the external spool', async () => {
  // Without Pro the second AMS is not mapped, but its grams must not end up on the spool at the external holder.
  const slots = { ams2: tray({ uuid: UUID1 }), ext: tray({ type: 'PETG', color: '#000000FF' }) };
  await P.ingest(report({ slots }));
  await P.assignSlot('ext', 2);
  await P.ingest(report({ status: 'running', progress: 5, weight: 35, weights: { 'AMS 1 Tray 2': 25, 'AMS 2 Tray 1': 10 }, slots }));
  await P.ingest(report({ status: 'finish', progress: 100, slots }));
  assert.deepEqual(bookings, [{ id: 1, grams: 25 }]);
  const open = S.db.log[0].items.find((it) => it.slot === 'ams5');
  assert.deepEqual({ planned: open.planned, applied: open.applied, spoolId: open.spoolId }, { planned: 10, applied: false, spoolId: null });
});

test('the grams Home Assistant names for the external spool go there', async () => {
  const slots = { ext: tray({ type: 'PETG', color: '#000000FF' }) };
  await P.ingest(report({ slots }));
  await P.assignSlot('ext', 2);
  await P.ingest(report({ status: 'running', progress: 5, weight: 12, weights: { 'External Spool': 12 }, extActive: 'on', slots }));
  await P.ingest(report({ status: 'finish', progress: 100, slots }));
  assert.deepEqual(bookings, [{ id: 2, grams: 12 }]);
  assert.deepEqual(S.db.log[0].items.map((it) => it.slot), ['ext']);
});

// ---------- SpoolCore Pro: further AMS units, AMS HT, a second external spool ----------
// SpoolCore Pro is a separate, private repository, checked out as pro/. Without it these tests are skipped.
const HAS_PRO = fs.existsSync(new URL('../pro/server/printers.js', import.meta.url));
const proTest = HAS_PRO ? test : test.skip;
const withPro = async (fn) => {
  const { extraSlots, activeKey, printerRegistry } = await import('../pro/server/printers.js');
  P.extendPrinter({ active: () => true, slots: extraSlots, activeKey, ...printerRegistry(S.db) });
  try { await fn(); } finally { P.extendPrinter(null); }
};

proTest('with Pro a chipped spool in a second AMS gets its slot and the grams from it are booked', () => withPro(async () => {
  const units = [{ n: 2, trays: { 3: tray({ uuid: UUID2 }) } }];
  await P.ingest(report({ units }));
  assert.equal(slotOfView('ams7').spoolId, 4);
  assert.equal(slotOfView('ams7').label, 'AMS 2 · Slot 3');
  await P.ingest(report({ status: 'running', progress: 5, weight: 18, weights: { 'AMS 2 Tray 3': 18 }, active: { ams_index: 1, tray_index: 2 }, units }));
  await P.ingest(report({ status: 'finish', progress: 100, units }));
  assert.deepEqual(bookings, [{ id: 4, grams: 18 }]);
}));

proTest('with Pro an AMS HT gets the grams no tray accounts for while it was printing', () => withPro(async () => {
  // Home Assistant lists no grams for AMS HT trays, only the total.
  const units = [{ n: 128, trays: { 1: tray({ uuid: UUID3 }) } }];
  await P.ingest(report({ units }));
  assert.equal(slotOfView('ht1').spoolId, 5);
  await P.ingest(report({ status: 'running', progress: 5, weight: 20, active: { ams_index: 128, tray_index: 0 }, units }));
  await P.ingest(report({ status: 'finish', progress: 100, units }));
  assert.deepEqual(bookings, [{ id: 5, grams: 20 }]);
}));

proTest('with Pro the second external spool of an H2D books what Home Assistant names for it', () => withPro(async () => {
  const slots = { ext2: tray({ type: 'PETG', color: '#000000FF' }) };
  await P.ingest(report({ slots }));
  await P.assignSlot('ext2', 3);
  await P.ingest(report({ status: 'running', progress: 5, weight: 8, weights: { 'External Spool 2': 8 }, active: { ams_index: 254, tray_index: 0 }, slots }));
  await P.ingest(report({ status: 'finish', progress: 100, slots }));
  assert.deepEqual(bookings, [{ id: 3, grams: 8 }]);
}));

test('without Pro further units show up only as a hint and cannot get a spool', async () => {
  await P.ingest(report({ units: [{ n: 2, trays: { 1: tray({ uuid: UUID2 }) } }, { n: 128, trays: { 1: tray() } }] }));
  const view = P.printerView();
  assert.equal(view.more, 2);
  assert.deepEqual(view.slots.map((s) => s.key), ['ams1', 'ams2', 'ams3', 'ams4', 'ext']);
  await assert.rejects(P.assignSlot('ams5', 4), { status: 400 });
});

test('without Pro a print from an AMS HT is not booked to the external spool but left to book by hand', async () => {
  const slots = { ext: tray({ type: 'PETG', color: '#000000FF' }) };
  await P.ingest(report({ slots }));
  await P.assignSlot('ext', 2);
  await P.ingest(report({ status: 'running', progress: 5, weight: 20, active: { ams_index: 128, tray_index: 0 }, slots }));
  await P.ingest(report({ status: 'finish', progress: 100, slots }));
  assert.deepEqual(bookings, []);
  assert.deepEqual(S.db.log[0].items.map(({ slot, planned, applied }) => ({ slot, planned, applied })), [{ slot: null, planned: 20, applied: false }]);
});

proTest('with Pro a further AMS stays on the printer page while the printer is off', () => withPro(async () => {
  await P.ingest(report({ units: [{ n: 2, trays: { 1: tray({ uuid: UUID2 }) } }] }));
  // Switched off, Home Assistant only restores the sensors, without the attributes that name the slot.
  await P.ingest(report({ status: 'offline', units: [{ n: 2, trays: {} }] }));
  const s = slotOfView('ams5');
  assert.equal(s.spoolId, 4);
  await P.assignSlot('ams5', null);
  assert.ok(slotOfView('ams5'), 'an emptied slot of a known AMS is still listed');
  assert.equal(slotOfView('ams5').reported, null);
}));

// ---------- several printers: every blueprint automation names its printer ----------
const A1 = { id: 'dev-a1', name: 'A1' }, X1 = { id: 'dev-x1', name: 'X1C' };
const other = () => P.printerView().others?.[0];

test('the first printer that names itself is the main printer; reports without a name stay with it', async () => {
  await P.ingest(report({ printer: A1, slots: { ams2: tray({ uuid: UUID1 }) } }));
  assert.equal(P.printerView().name, 'A1');
  assert.equal(slotOfView('ams2').spoolId, 1);
  await P.ingest(report({ slots: { ams2: EMPTY } }));
  assert.equal(slotOfView('ams2').spoolId, null);
  // The integration's own device name carries the serial number: it never reaches the page or the log.
  await P.ingest(report({ printer: { id: 'dev-a1', name: 'A1_0123456789ABCDEF' } }));
  assert.equal(P.printerView().name, 'A1');
});

test('without Pro a second printer is only named, its prints are not booked, and it can take over', async () => {
  await P.ingest(report({ printer: A1, slots: { ams2: tray({ uuid: UUID1 }) } }));
  const slots = { ams1: tray({ uuid: UUID2 }) };
  await P.ingest(report({ printer: X1, slots }));
  const v = P.printerView();
  assert.deepEqual(v.unmanaged, [{ id: 'dev-x1', name: 'X1C' }]);
  assert.deepEqual(v.others, []);
  assert.equal(slotOfView('ams1').spoolId, null);
  assert.equal(slotOfView('ams2').spoolId, 1);
  await P.ingest(report({ printer: X1, status: 'running', progress: 5, weight: 9, weights: { 'AMS 1 Tray 1': 9 }, slots }));
  await P.ingest(report({ printer: X1, status: 'finish', progress: 100, slots }));
  assert.deepEqual(bookings, []);
  assert.equal(S.db.log.length, 0);
  await assert.rejects(P.assignSlot('p2:ams1', 4), { status: 400 });
  // A replaced printer: the new one becomes the main printer and keeps the slots that still match.
  P.useInstead('dev-x1');
  assert.equal(P.printerView().name, 'X1C');
  assert.deepEqual(P.printerView().unmanaged, [{ id: 'dev-a1', name: 'A1' }]);
  await P.ingest(report({ printer: X1, slots }));
  assert.equal(slotOfView('ams1').spoolId, 4);
  assert.throws(() => P.useInstead('dev-zz'), { status: 404 });
});

proTest('with Pro a second printer gets its own slots and books its own prints, named in the log', () => withPro(async () => {
  await P.ingest(report({ printer: A1, slots: { ams2: tray({ uuid: UUID1 }) } }));
  const slots = { ams1: tray({ uuid: UUID2 }) };
  await P.ingest(report({ printer: X1, slots }));
  assert.equal(other().name, 'X1C');
  assert.equal(other().slots.find((s) => s.key === 'p2:ams1').spoolId, 4);
  assert.equal(S.slotOf(4), 'p2:ams1');
  assert.equal(S.slotOf(1), 'ams2');
  assert.deepEqual(P.printerView().unmanaged, []);
  await P.ingest(report({ printer: X1, status: 'running', progress: 5, weight: 9, weights: { 'AMS 1 Tray 1': 9 }, active: { ams_index: 0, tray_index: 0 }, slots }));
  assert.equal(P.printerView().printing, false, 'the main printer is not printing');
  assert.equal(other().printing, true);
  assert.equal(other().slots.find((s) => s.key === 'p2:ams1').active, true);
  await P.ingest(report({ printer: X1, status: 'finish', progress: 100, slots }));
  assert.deepEqual(bookings, [{ id: 4, grams: 9 }]);
  assert.equal(S.db.log[0].printer, 'X1C');
  assert.equal(S.db.log[0].items[0].slot, 'p2:ams1');
}));

proTest('with Pro a spool put into the second printer leaves its slot in the first', () => withPro(async () => {
  await P.ingest(report({ printer: A1, slots: { ams3: tray({ color: '#FF0000FF', name: 'Generic PLA' }) } }));
  await P.assignSlot('ams3', 3);
  await P.ingest(report({ printer: X1, slots: { ams1: tray({ color: '#FF0000FF', name: 'Generic PLA' }) } }));
  await P.assignSlot('p2:ams1', 3);
  assert.equal(slotOfView('ams3').spoolId, null);
  assert.equal(S.slotOf(3), 'p2:ams1');
  await assert.rejects(P.assignSlot('p9:ams1', 3), { status: 400 });
  await assert.rejects(P.assignSlot('p2:nope', 3), { status: 400 });
}));

proTest('a printer that became the main printer is not listed a second time once Pro is back', async () => {
  await withPro(async () => {
    await P.ingest(report({ printer: A1 }));
    await P.ingest(report({ printer: X1 }));
  });
  await P.ingest(report({ printer: X1 }));
  P.useInstead('dev-x1');
  await withPro(async () => {
    await P.ingest(report({ printer: X1 }));
    const v = P.printerView();
    assert.equal(v.name, 'X1C');
    assert.deepEqual(v.others.map((o) => o.name), []);
  });
});

// ---------- forgetting an AMS unit or a printer that is gone ----------
proTest('with Pro an AMS that is gone can be forgotten: its slots go, its spools are free, and it returns when reported', () => withPro(async () => {
  const units = [{ n: 2, trays: { 1: tray({ uuid: UUID2 }) } }];
  await P.ingest(report({ units }));
  assert.equal(S.slotOf(4), 'ams5');
  await assert.rejects(async () => P.forget({ group: 'ams2' }), { status: 409 });
  await P.ingest(report());
  assert.ok(slotOfView('ams5'), 'a known AMS stays listed while it is not reported');
  P.forget({ group: 'ams2' });
  assert.equal(slotOfView('ams5'), undefined);
  assert.equal(S.slotOf(4), null);
  await P.ingest(report({ units }));
  assert.equal(S.slotOf(4), 'ams5');
  assert.throws(() => P.forget({ group: 'ams1' }), { status: 400 });
}));

proTest('with Pro a printer that is gone can be forgotten, but not while it prints, and never the main printer', () => withPro(async () => {
  await P.ingest(report({ printer: A1 }));
  const slots = { ams1: tray({ uuid: UUID2 }) };
  await P.ingest(report({ printer: X1, status: 'running', progress: 5, weight: 9, weights: { 'AMS 1 Tray 1': 9 }, slots }));
  assert.throws(() => P.forget({ printer: 'p2' }), { status: 409 });
  await P.ingest(report({ printer: X1, status: 'finish', progress: 100, slots }));
  P.forget({ printer: 'p2' });
  assert.deepEqual(P.printerView().others, []);
  assert.equal(S.slotOf(4), null);
  assert.equal(Object.keys(S.db.slots).filter((k) => k.startsWith('p2:')).length, 0);
  assert.throws(() => P.forget({ printer: 'p9' }), { status: 404 });
  assert.throws(() => P.forget({ printer: '' , group: null }), { status: 400 });
  await P.ingest(report({ printer: X1, slots }));
  assert.equal(P.printerView().others[0].key, 'p2', 'a printer that reports again comes back');
}));

test('without Pro nothing can be forgotten', () => {
  assert.throws(() => P.forget({ group: 'ams2' }), { status: 402 });
});

proTest('an AMS cannot be forgotten while the printer is off, because then every unit looks gone', () => withPro(async () => {
  const units = [{ n: 2, trays: { 1: tray({ uuid: UUID2 }) } }];
  await P.ingest(report({ units }));
  const off = { state: 'unavailable' };
  await P.ingest(report({ status: 'offline', slots: { ams1: off, ams2: off, ams3: off, ams4: off, ext: off } }));
  await assert.rejects(async () => P.forget({ group: 'ams2' }), { status: 409, message: /aus/ });
  assert.equal(S.slotOf(4), 'ams5');
  await P.ingest(report({ status: 'unavailable', slots: { ams1: off, ams2: off, ams3: off, ams4: off, ext: off } }));
  await assert.rejects(async () => P.forget({ group: 'ams2' }), { status: 409 });
}));

test('a rest the report marks as open stays an open line instead of going to the external spool', async () => {
  const slots = { ams2: tray({ uuid: UUID1 }), ext: tray({ type: 'PETG', color: '#000000FF' }) };
  await P.ingest(report({ slots }));
  await P.assignSlot('ext', 2);
  await P.ingest(report({ status: 'running', progress: 5, weight: 40, weights: { 'AMS 1 Tray 2': 25 }, weight_rest: 'open', slots }));
  assert.equal(P.printerView().slots.find((s) => s.key === 'ext').planned, null, 'the plan does not show the rest on the external spool');
  await P.ingest(report({ status: 'finish', progress: 100, weight: 40, weights: { 'AMS 1 Tray 2': 25 }, weight_rest: 'open', slots }));
  assert.deepEqual(bookings, [{ id: 1, grams: 25 }]);
  assert.deepEqual(S.db.log[0].items.map((it) => [it.slot, it.grams]), [['ams2', 25], [null, 15]]);
});

// ---------- removing a printer and taking it back (SpoolCore Pro) ----------
proTest('with Pro the main printer can be removed and the next one takes its place with its spools', () => withPro(async () => {
  await P.ingest(report({ printer: A1 }));
  await P.ingest(report({ printer: X1, slots: { ams1: tray({ uuid: UUID2 }) } }));
  S.db.slotChanges.push({ id: 'c1', slot: 'p2:ams1', at: Date.now() });
  assert.deepEqual(await P.removePrinter('main'), { id: 'dev-a1' });
  const v = P.printerView();
  assert.equal(v.name, 'X1C');
  assert.deepEqual(v.others, []);
  assert.equal(S.slotOf(4), 'ams1');
  assert.equal(Object.keys(S.db.slots).filter((k) => k.startsWith('p2:')).length, 0);
  assert.equal(S.db.slotChanges.find((c) => c.id === 'c1').slot, 'ams1');
  await P.ingest(report({ printer: A1 }));
  assert.equal(P.printerView().name, 'X1C');
  assert.deepEqual(P.printerView().ignored.map(({ id, name }) => ({ id, name })), [{ id: 'dev-a1', name: 'A1' }]);
}));

proTest('a removed printer stays away until it is taken back', () => withPro(async () => {
  await P.ingest(report({ printer: A1 }));
  await P.ingest(report({ printer: X1 }));
  assert.deepEqual(await P.removePrinter('p2'), { id: 'dev-x1' });
  await P.ingest(report({ printer: X1 }));
  assert.deepEqual(P.printerView().others, []);
  P.readdPrinter('dev-x1');
  assert.deepEqual(P.printerView().ignored, []);
  await P.ingest(report({ printer: X1 }));
  assert.equal(P.printerView().others[0].name, 'X1C');
  assert.throws(() => P.readdPrinter('dev-zz'), { status: 404 });
}));

proTest('removing the only printer also works when Home Assistant sends no printer id', () => withPro(async () => {
  const r = report({ slots: { ams2: tray({ uuid: UUID1 }) } });
  await P.ingest(r);
  assert.equal(S.slotOf(1), 'ams2');
  assert.deepEqual(await P.removePrinter('main'), { id: null });
  assert.equal(S.slotOf(1), null);
  await P.ingest(r);
  assert.equal(P.printerView().connected, false);
  assert.equal(P.printerView().ignored[0].id, '-');
  assert.equal(P.hasPrinter(), false);
  P.readdPrinter('-');
  await P.ingest(r);
  assert.equal(P.printerView().connected, true);
  assert.equal(P.hasPrinter(), true);
}));

proTest('a printer cannot be removed while it prints', () => withPro(async () => {
  await P.ingest(report({ printer: A1, status: 'running', progress: 5, weight: 9, weights: { 'AMS 1 Tray 1': 9 } }));
  await P.ingest(report({ printer: X1, status: 'running', progress: 5, weight: 9, weights: { 'AMS 1 Tray 1': 9 } }));
  await assert.rejects(() => P.removePrinter('p2'), { status: 409 });
  await assert.rejects(() => P.removePrinter('main'), { status: 409 });
  await assert.rejects(() => P.removePrinter('p9'), { status: 404 });
}));

test('removing a printer needs Pro', async () => {
  await assert.rejects(() => P.removePrinter('main'), { status: 402 });
});

test('a printer removed while Pro was active can be taken back without it', () => {
  S.db.ignoredPrinters = { 'dev-a1': { name: 'A1', seenAt: 1 } };
  P.readdPrinter('dev-a1');
  assert.deepEqual(P.printerView().ignored, []);
  assert.throws(() => P.readdPrinter('dev-a1'), { status: 404 });
});

proTest('the printer page sees each printer id, to match a direct connection that has not reported yet', () => withPro(async () => {
  await P.ingest(report({ printer: A1 }));
  await P.ingest(report({ printer: X1 }));
  assert.equal(P.printerView().id, 'dev-a1');
  assert.equal(P.printerView().others[0].id, 'dev-x1');
}));

proTest('a printer that takes the main place mid-print still books a roll that ran out', () => withPro(async () => {
  await P.ingest(report({ printer: A1 }));
  const slots = { ams1: tray({ uuid: UUID2 }) };
  const run = { printer: X1, status: 'running', progress: 50, weight: 20, weights: { 'AMS 1 Tray 1': 20 }, active: { ams_index: 0, tray_index: 0 } };
  await P.ingest(report({ ...run, slots }));
  await P.ingest(report({ ...run, slots: { ams1: EMPTY } }));
  await P.removePrinter('main');
  await P.ingest(report({ printer: X1, status: 'finish', progress: 100, slots: { ams1: EMPTY } }));
  assert.deepEqual(bookings, [{ id: 4, grams: 20 }]);
}));

proTest('a printer that dropped off mid-print can be removed, and its print is closed as unclear', () => withPro(async () => {
  await P.ingest(report({ printer: A1 }));
  await P.ingest(report({ printer: X1, status: 'running', progress: 40, weight: 10, weights: { 'AMS 1 Tray 1': 10 } }));
  const off = { state: 'unavailable' };
  await P.ingest(report({ printer: X1, status: 'offline', slots: { ams1: off, ams2: off, ams3: off, ams4: off, ext: off } }));
  await P.removePrinter('p2');
  assert.deepEqual(P.printerView().others, []);
  assert.equal(S.db.log[0].result, 'unklar');
  assert.equal(S.db.log[0].printer, 'X1C');
}));

proTest('the next main printer does not inherit AMS units of the removed one', () => withPro(async () => {
  await P.ingest(report({ printer: A1, units: [{ n: 2, trays: { 1: tray({ uuid: UUID1 }) } }] }));
  assert.equal(S.slotOf(1), 'ams5');
  await P.ingest(report({ printer: X1 }));
  await P.removePrinter('main');
  assert.deepEqual(P.printerView().slots.map((s) => s.key), ['ams1', 'ams2', 'ams3', 'ams4', 'ext']);
  assert.equal(S.slotOf(1), null);
}));
