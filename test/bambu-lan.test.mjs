// Reading a Bambu Lab printer directly in the LAN: merging its MQTT reports and turning them into the same
// report the Home Assistant blueprint sends.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { merge, toReport, printerId, filePaths, weightsFor, taskKey, mappingOf, fileFilaments } from '../server/bambu-lan.js';

const UUID = 'A1B2C3D4E5F60718293A4B5C6D7E8F90';
const full = () => ({
  print: {
    gcode_state: 'RUNNING', mc_percent: 37, subtask_name: 'Halter_v3', mc_remaining_time: 42,
    ams: {
      tray_now: '0',
      ams: [{ id: '0', tray: [
        { id: '0', tray_type: 'PLA', tray_sub_brands: 'PLA Basic', tray_color: 'C12E1FFF', tray_info_idx: 'GFA00', tray_uuid: UUID, tag_uid: '1234567890ABCDEF', cols: ['C12E1FFF'] },
        { id: '1' },
        { id: '2', tray_type: 'PETG', tray_sub_brands: '', tray_color: '2F6FDBFF', tray_info_idx: 'GFG99', tray_uuid: '0'.repeat(32), tag_uid: '0'.repeat(16) },
        { id: '3', tray_type: '' },
      ] }],
    },
    vt_tray: { id: '254', tray_type: '', tray_color: '00000000' },
  },
});

let normalize;
before(async () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spoolcore-lan-'));
  ({ normalize } = await import('../server/printer.js'));
});

test('a full report becomes the blueprint report: status, progress, task, the four trays and the external spool', () => {
  const r = toReport(merge({}, full()), { id: 'lan-1', name: 'A1' });
  assert.deepEqual(r.printer, { id: 'lan-1', name: 'A1' });
  assert.equal(r.status, 'running');
  assert.equal(r.progress, 37);
  assert.equal(r.task, 'Halter_v3');
  const n = normalize(r);
  assert.deepEqual(n.slots.ams1, { empty: false, name: 'Bambu PLA Basic', type: 'PLA', color: 'C12E1F', colors: null, trayUuid: UUID, rfid: true, filaId: 'GFA00' });
  assert.equal(n.slots.ams2.empty, true);
  assert.deepEqual(n.slots.ams3, { empty: false, name: 'Generic PETG', type: 'PETG', color: '2F6FDB', colors: null, trayUuid: null, rfid: false, filaId: 'GFG99' });
  assert.equal(n.slots.ams4.empty, true);
  assert.equal(n.slots.ext.empty, true);
  assert.equal(n.activeKey, 'ams1');
});

test('reports after the first carry only what changed; the merged state keeps the rest', () => {
  let s = merge({}, full());
  s = merge(s, { print: { mc_percent: 40 } });
  s = merge(s, { print: { ams: { ams: [{ id: '0', tray: [{ id: '1', tray_type: 'PETG', tray_sub_brands: 'PETG HF', tray_color: '1B1B1BFF', tray_info_idx: 'GFG02' }] }] } } });
  const n = normalize(toReport(s, { id: 'lan-1', name: 'A1' }));
  assert.equal(n.progress, 40);
  assert.equal(n.task, 'Halter_v3');
  assert.equal(n.slots.ams1.name, 'Bambu PLA Basic', 'tray 1 stays as it was');
  assert.equal(n.slots.ams2.name, 'Bambu PETG HF', 'tray 2 is filled now');
});

test('a tray that was taken out is empty again, even though the report only names its id', () => {
  let s = merge({}, full());
  s = merge(s, { print: { ams: { ams: [{ id: '0', tray: [{ id: '0' }] }] } } });
  assert.equal(normalize(toReport(s, {})).slots.ams1.empty, true);
});

test('printer states map to the words the blueprint uses', () => {
  const words = { IDLE: 'idle', PREPARE: 'prepare', SLICING: 'slicing', RUNNING: 'running', PAUSE: 'pause', FINISH: 'finish', FAILED: 'failed' };
  for (const [state, word] of Object.entries(words)) assert.equal(toReport(merge({}, { print: { gcode_state: state } }), {}).status, word);
  assert.equal(toReport({}, {}).status, 'unknown');
});

test('the active tray: AMS 1, the external spool, none, and a further AMS', () => {
  const at = (now) => normalize(toReport(merge(full(), { print: { ams: { tray_now: now } } }), {}));
  assert.equal(at('2').activeKey, 'ams3');
  assert.equal(at('254').activeKey, 'ext');
  assert.equal(at('255').activeKey, null);
  const r = toReport(merge(full(), { print: { ams: { tray_now: '5' } } }), {});
  assert.deepEqual(r.active, { ams_index: 1, tray_index: 1 });
});

test('further AMS units and an AMS HT come as units, numbered like the Home Assistant integration does', () => {
  const s = merge({}, full());
  const more = merge(s, { print: { ams: { ams: [
    { id: '1', tray: [{ id: '0', tray_type: 'PLA', tray_sub_brands: 'PLA Matte', tray_color: '1B1B1BFF', tray_info_idx: 'GFA01' }, { id: '1' }, { id: '2' }, { id: '3' }] },
    { id: '128', tray: [{ id: '0', tray_type: 'PA6-CF', tray_color: '2B2B2BFF', tray_info_idx: 'GFN98' }] },
  ] } } });
  const r = toReport(more, {});
  assert.deepEqual(r.units.map((u) => u.n), [2, 128]);
  assert.equal(r.units[0].trays[1].name, 'Bambu PLA Matte');
  assert.equal(r.units[0].trays[2].state, 'Empty');
  assert.equal(r.units[1].trays[1].type, 'PA6-CF');
  assert.ok(normalize(r).slots.ams1, 'AMS 1 is still there');
});

test('a printer without AMS reports no AMS trays, only the external spool', () => {
  const s = merge({}, { print: { gcode_state: 'IDLE', vt_tray: { id: '254', tray_type: 'PLA', tray_sub_brands: 'PLA Basic', tray_color: 'FFFFFFFF', tray_info_idx: 'GFA00' } } });
  const n = normalize(toReport(s, {}));
  assert.equal(n.slots.ams1, null);
  assert.equal(n.slots.ext.name, 'Bambu PLA Basic');
});

test('the printer id does not show the serial number', () => {
  const id = printerId('01P00A123456789');
  assert.match(id, /^lan-[0-9a-f]{12}$/);
  assert.equal(id, printerId('01P00A123456789'));
  assert.notEqual(id, printerId('01P00A123456780'));
});

// ---------- grams per tray from the print file ----------
const SLICE = `<config><plate><metadata key="index" value="1"/>
  <filament id="1" tray_info_idx="GFA00" type="PLA" color="#C12E1F" used_g="12.40"/>
  <filament id="2" tray_info_idx="GFG99" type="PETG" color="#2F6FDB" used_g="2.80"/>
  <filament id="3" tray_info_idx="GFL99" type="PLA" color="#000000" used_g="1.00"/>
</plate></config>`;

test('the print file is looked for where the printer keeps it, the reported path first', () => {
  assert.deepEqual(filePaths({ subtask_name: 'Kabelclip', gcode_file: 'Kabelclip.gcode.3mf' }),
    ['/Kabelclip.gcode.3mf', '/cache/Kabelclip.gcode.3mf', '/cache/Kabelclip.3mf', '/Kabelclip.3mf']);
  assert.deepEqual(filePaths({ subtask_name: 'Teil', gcode_file: '/data/Metadata/plate_1.gcode' }),
    ['/cache/Teil.gcode.3mf', '/Teil.gcode.3mf', '/cache/Teil.3mf', '/Teil.3mf']);
  assert.deepEqual(filePaths({}), []);
});

test('grams per tray from the print file, matched to the trays the printer reports', () => {
  const st = merge({}, full());
  const w = weightsFor(st.print, SLICE);
  assert.deepEqual(w.attrs, { 'AMS 1 Tray 1': 12.4, 'AMS 1 Tray 3': 2.8 });
  assert.equal(w.total, 16.2);
  assert.equal(w.open, 1, 'the black PLA sits in no tray');
  assert.equal(w.key, taskKey(st.print));
});

test('the report carries the grams for its own print only, and marks the rest as open', () => {
  const st = merge({}, full());
  const w = weightsFor(st.print, SLICE);
  const r = toReport(st, {}, w);
  assert.equal(r.weight, 16.2);
  assert.deepEqual(r.weight_attrs, { 'AMS 1 Tray 1': 12.4, 'AMS 1 Tray 3': 2.8 });
  assert.equal(r.weight_rest, 'open');
  const next = merge(st, { print: { subtask_name: 'Anderes Teil' } });
  assert.equal(toReport(next, {}, w).weight, '0', 'grams of an earlier print are not reused');
});

test('without a plate to read there are no grams', () => {
  const two = SLICE.replace('</plate></config>', '</plate><plate><metadata key="index" value="2"/></plate></config>');
  assert.equal(weightsFor(merge({}, full()).print, two), null);
});

test('the ams_mapping of a print job names the tray of each filament of the file', () => {
  // Seen on a real A1: filament id 2 of the file, ams_mapping [-1, 3], printed from slot 4.
  assert.deepEqual(mappingOf([-1, 3]), { 2: 'ams4' });
  assert.deepEqual(mappingOf([0, 254, 128, 5]), { 1: 'ams1', 2: 'ext', 3: 'ht1', 4: 'ams6' });
  assert.deepEqual(mappingOf([255, -1, 99]), {}, 'what names no tray is left out');
  assert.equal(mappingOf(undefined), null);
});

test('the plate the job names is read, also when the file holds several', () => {
  const two = `<config><plate><metadata key="index" value="1"/><filament id="1" tray_info_idx="GFA00" type="PLA" color="#000000" used_g="1.00"/></plate>
    <plate><metadata key="index" value="2"/><filament id="1" tray_info_idx="GFA00" type="PLA" color="#000000" used_g="9.00"/></plate></config>`;
  const p = { subtask_name: 'Teil', gcode_file: 'Teil.gcode.3mf' };
  assert.equal(fileFilaments(p, two), null, 'no hint and two plates: nothing to read');
  assert.deepEqual(fileFilaments(p, two, 'Metadata/plate_2.gcode').map((f) => f.grams), [9]);
});
