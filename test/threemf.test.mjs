// Grams per tray from the print file: reading slice_info.config out of a 3MF and matching its filaments to trays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipEntry, sliceFilaments, plateOf, gramsPerTray } from '../server/threemf.js';
import { zip } from './zip-helper.mjs';

const SLICE = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <header><header_item key="X-BBL-Client-Type" value="slicer"/></header>
  <plate>
    <metadata key="index" value="1"/>
    <metadata key="weight" value="15.20"/>
    <filament id="1" tray_info_idx="GFA00" type="PLA" color="#C12E1F" used_m="4.10" used_g="12.40"/>
    <filament id="3" tray_info_idx="GFG99" type="PETG" color="#2F6FDB" used_m="0.90" used_g="2.80"/>
  </plate>
  <plate>
    <metadata key="index" value="2"/>
    <filament id="2" tray_info_idx="GFA00" type="PLA" color="#FFFFFF" used_m="10" used_g="30.00"/>
  </plate>
</config>`;

test('reads one entry out of a zip, deflated or stored', () => {
  const z = zip([['3D/3dmodel.model', '<model/>'], ['Metadata/slice_info.config', SLICE], ['Metadata/plate_1.json', '{}', true]]);
  assert.equal(zipEntry(z, 'Metadata/slice_info.config').toString(), SLICE);
  assert.equal(zipEntry(z, 'Metadata/plate_1.json').toString(), '{}');
  assert.equal(zipEntry(z, 'nope'), null);
  assert.equal(zipEntry(Buffer.from('not a zip'), 'x'), null);
});

test('reads the filaments of one plate with their grams', () => {
  assert.deepEqual(sliceFilaments(SLICE, 1), [
    { id: 1, idx: 'GFA00', type: 'PLA', color: 'C12E1F', grams: 12.4 },
    { id: 3, idx: 'GFG99', type: 'PETG', color: '2F6FDB', grams: 2.8 },
  ]);
  assert.deepEqual(sliceFilaments(SLICE, 2).map((f) => f.grams), [30]);
  assert.deepEqual(sliceFilaments(SLICE, 9), []);
});

test('the plate comes from the gcode file name, otherwise the only plate', () => {
  assert.equal(plateOf('/data/Metadata/plate_2.gcode', SLICE), 2);
  assert.equal(plateOf('Kabelclip.gcode.3mf', SLICE), null, 'two plates and no hint');
  assert.equal(plateOf('', SLICE.replace(/<plate>\s*<metadata key="index" value="2"\/>[\s\S]*?<\/plate>/, '')), 1);
});

const trays = {
  ams1: { idx: 'GFA00', color: 'C12E1F' }, ams2: null, ams3: { idx: 'GFG99', color: '2F6FDB' }, ams4: { idx: 'GFA00', color: 'FFFFFF' },
  ext: null,
};

test('every filament goes to the one tray with the same filament and colour', () => {
  assert.deepEqual(gramsPerTray(sliceFilaments(SLICE, 1), trays), { attrs: { 'AMS 1 Tray 1': 12.4, 'AMS 1 Tray 3': 2.8 }, total: 15.2, open: 0 });
});

test('a filament two trays could feed stays open instead of being guessed', () => {
  const two = { ...trays, ams2: { idx: 'GFA00', color: 'C12E1F' } };
  assert.deepEqual(gramsPerTray(sliceFilaments(SLICE, 1), two), { attrs: { 'AMS 1 Tray 3': 2.8 }, total: 15.2, open: 12.4 });
});

test('a one-colour print uses the tray the printer drew from when nothing matches', () => {
  const plain = [{ id: 1, idx: 'GFL99', type: 'PLA', color: '000000', grams: 7 }];
  assert.deepEqual(gramsPerTray(plain, trays, 'ams4'), { attrs: { 'AMS 1 Tray 4': 7 }, total: 7, open: 0 });
  assert.deepEqual(gramsPerTray(plain, trays, null), { attrs: {}, total: 7, open: 7 });
});

test('trays of further AMS units and the external spool get the names the blueprint uses', () => {
  const t = { ams6: { idx: 'GFA00', color: 'C12E1F' }, ext: { idx: 'GFG99', color: '2F6FDB' } };
  assert.deepEqual(gramsPerTray(sliceFilaments(SLICE, 1), t).attrs, { 'AMS 2 Tray 2': 12.4, 'External Spool': 2.8 });
});

test('two trays with the same filament: a one-colour print goes to the one the printer draws from', () => {
  // A real A1 with two black Bambu PLA Basic spools without a chip: nothing but the active tray tells them apart.
  const twins = { ams1: null, ams2: null, ams3: { idx: 'GFA00', color: '000000' }, ams4: { idx: 'GFA00', color: '000000' }, ext: null };
  const black = [{ id: 1, idx: 'GFA00', type: 'PLA', color: '000000', grams: 21.5 }];
  assert.deepEqual(gramsPerTray(black, twins, 'ams4'), { attrs: { 'AMS 1 Tray 4': 21.5 }, total: 21.5, open: 0 });
  assert.deepEqual(gramsPerTray(black, twins, null), { attrs: {}, total: 21.5, open: 21.5 }, 'without an active tray it stays open');
  assert.deepEqual(gramsPerTray(black, twins, 'ams1'), { attrs: {}, total: 21.5, open: 21.5 }, 'an active tray that does not fit decides nothing');
  const two = [...black, { id: 2, idx: 'GFA00', type: 'PLA', color: '000000', grams: 3 }];
  assert.equal(gramsPerTray(two, twins, 'ams4').open, 24.5, 'with several filaments the active tray says nothing about each of them');
});

test('the tray mapping of the print job wins over guessing by filament and colour', () => {
  const twins = { ams1: null, ams2: null, ams3: { idx: 'GFA00', color: '000000' }, ams4: { idx: 'GFA00', color: '000000' }, ext: null };
  const two = [{ id: 1, idx: 'GFA00', type: 'PLA', color: '000000', grams: 5 }, { id: 2, idx: 'GFA00', type: 'PLA', color: '000000', grams: 13 }];
  assert.deepEqual(gramsPerTray(two, twins, null, { 1: 'ams3', 2: 'ams4' }), { attrs: { 'AMS 1 Tray 3': 5, 'AMS 1 Tray 4': 13 }, total: 18, open: 0 });
  // The slicer decided: the mapped tray is taken even if it reports another filament than the file names.
  assert.deepEqual(gramsPerTray([two[1]], { ...twins, ams4: { idx: 'GFG99', color: 'FFFFFF' } }, null, { 2: 'ams4' }).attrs, { 'AMS 1 Tray 4': 13 });
  // A filament the mapping does not name is matched as before.
  assert.deepEqual(gramsPerTray(two, { ...twins, ams3: { idx: 'GFA00', color: 'FF0000' } }, null, { 1: 'ext' }).attrs, { 'External Spool': 5, 'AMS 1 Tray 4': 13 });
});

test('a one-colour print from the external spool goes there, though the printer knows nothing about that spool', () => {
  const trays = { ams1: { idx: 'GFA00', color: 'FFFFFF' }, ams2: null, ams3: null, ams4: null, ext: null };
  const black = [{ id: 1, idx: 'GFL99', type: 'PLA', color: '000000', grams: 8 }];
  assert.deepEqual(gramsPerTray(black, trays, 'ext').attrs, { 'External Spool': 8 });
});
