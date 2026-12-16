// The catalogue in two languages: names, the name written to Spoolman, colour families as keys, search and filters.
// Runs on a small catalogue written to a temp folder, so nothing is downloaded.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spoolcore-catalog-'));
process.env.DATA_DIR = dir;
const sdb = (manufacturer, name, material, color_hex, more = {}) => ({
  id: `${manufacturer}_${material}_${name}_1000_175`.toLowerCase().replace(/[^a-z0-9_+]+/g, ''), manufacturer, name, material,
  density: 1.24, weight: 1000, spool_weight: 250, diameter: 1.75, color_hex, ...more,
});
fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify([
  sdb('Bambu Lab', 'Jade White', 'PLA', 'FFFFFF'),
  sdb('Bambu Lab', 'Matte Charcoal', 'PLA', '000000'),
  sdb('Bambu Lab', 'Red', 'PLA', 'C12E1F'),
  sdb('Sunlu', '2.0 Black', 'PLA+', '000000'),
  sdb('Sunlu', 'Light Brown', 'PLA', '8B4513'),
  sdb('eSun', 'ALMOND YELLOW', 'PLA+', 'DFD590'),
  sdb('Ambrosia', 'Rainbow', 'PLA', null, { color_hexes: ['EAAC67', '93BD84', 'DE8D91'], multi_color_direction: 'coaxial' }),
]));
fs.writeFileSync(path.join(dir, 'bambu-colors.json'), JSON.stringify({ data: [
  { fila_color_code: '10100', fila_type: 'PLA Basic', fila_id: 'GFA00', fila_color: ['#FFFFFFFF'], fila_color_name: { en: 'Jade White', de: 'Jade-Weiß' } },
  { fila_color_code: '11101', fila_type: 'PLA Matte', fila_id: 'GFA01', fila_color: ['#000000FF'], fila_color_name: { en: 'Charcoal', de: 'Kohlschwarz' } },
  { fila_color_code: '10200', fila_type: 'PLA Basic', fila_id: 'GFA00', fila_color: ['#C12E1FFF'], fila_color_name: { en: 'Red', de: 'Red' } }, // left untranslated by Bambu
] }));

const cat = await import('../server/catalog.js');
await cat.initCatalog();
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

// The catalogue also holds the project's own additions (server/extras.json); the tests look at the vendors written above.
const VENDORS = ['Bambu Lab', 'Sunlu', 'eSun', 'Ambrosia'];
const search = (o) => { const res = cat.searchCatalog({ limit: 200, ...o }); return res.items.filter((g) => VENDORS.includes(g.vendor)); };
const find = (lang, q) => search({ q, lang });
const names = (items) => items.map((g) => g.name);

test('a catalogue entry is named in the language of the request', () => {
  assert.deepEqual(names(find('de', 'bambu')).sort(), ['Jade-Weiß', 'Kohlschwarz', 'Rot']);
  assert.deepEqual(names(find('en', 'bambu')).sort(), ['Charcoal', 'Jade White', 'Red']);
  assert.deepEqual(names(find('de', 'sunlu')).sort(), ['2.0 Schwarz', 'Hellbraun']);
  assert.deepEqual(names(find('en', 'sunlu')).sort(), ['2.0 Black', 'Light Brown']);
  // English keeps the name on the label, as SpoolmanDB has it
  assert.deepEqual(names(find('en', 'esun')), ['ALMOND YELLOW']);
  assert.deepEqual(names(find('de', 'esun')), ['Mandelgelb']);
});

test('the colour code and the label name are the same in both languages', () => {
  const de = find('de', '11101')[0], en = find('en', '11101')[0];
  assert.equal(de.code, '11101');
  assert.equal(en.code, '11101');
  assert.equal(de.line, 'PLA Matte');
  assert.equal(en.line, 'PLA Matte');
  assert.equal(de.nameEn, 'Charcoal');
  assert.equal(en.nameEn, 'Charcoal');
  for (const g of [de, en]) for (const internal of ['s', 'key', 'nameDe', 'storeDe', 'storeEn']) assert.ok(!(internal in g), internal);
});

test('the name written to Spoolman follows the language, with product line and colour code for Bambu Lab', () => {
  const g = cat.catalogEntry('bambulab_pla_mattecharcoal_1000_175').g;
  assert.equal(cat.storeNameOf(g, 'de'), 'Matte Kohlschwarz (11101)');
  assert.equal(cat.storeNameOf(g, 'en'), 'Matte Charcoal (11101)');
  const basic = cat.catalogEntry('bambulab_pla_jadewhite_1000_175').g;
  assert.equal(cat.storeNameOf(basic, 'de'), 'Jade-Weiß (10100)');
  assert.equal(cat.storeNameOf(basic, 'en'), 'Jade White (10100)');
  const sunlu = cat.catalogEntry('sunlu_pla+_20black_1000_175').g;
  assert.equal(cat.storeNameOf(sunlu, 'de'), '2.0 Schwarz');
  assert.equal(cat.storeNameOf(sunlu, 'en'), '2.0 Black');
  // every one of these names marks a filament as "still named by the catalogue"
  assert.deepEqual(cat.catalogNames(g).sort(), ['Charcoal', 'Kohlschwarz', 'Matte Charcoal', 'Matte Charcoal (11101)', 'Matte Kohlschwarz (11101)']);
});

test('search finds an entry by its German and by its English name, whatever the language', () => {
  for (const lang of ['de', 'en']) {
    assert.equal(find(lang, 'kohlschwarz').length, 1, lang);
    assert.equal(find(lang, 'charcoal').length, 1, lang);
    assert.equal(find(lang, 'hellbraun').length, 1, lang);
    assert.equal(find(lang, 'light brown').length, 1, lang);
    assert.equal(find(lang, '10100').length, 1, lang);
  }
});

test('colour families filter by key and are labelled in the language of the request', () => {
  for (const lang of ['de', 'en']) {
    const black = search({ family: 'black', lang });
    assert.equal(black.length, 2, lang);
    assert.ok(black.every((g) => g.family === 'black'));
    assert.equal(search({ family: 'multi', lang }).length, 1);
    assert.equal(cat.searchCatalog({ family: 'Schwarz', lang }).total, 0, 'German words are no longer keys');
  }
  const label = (lang) => Object.fromEntries(cat.searchCatalog({ lang }).facets.families.map((f) => [f.name, f.label]));
  const { black, white, red, brown, yellow, multi } = label('de');
  assert.deepEqual({ black, white, red, brown, yellow, multi }, { black: 'Schwarz', white: 'Weiß', red: 'Rot', brown: 'Braun', yellow: 'Gelb', multi: 'Mehrfarbig' });
  const en = label('en');
  assert.deepEqual({ black: en.black, white: en.white, red: en.red, brown: en.brown, yellow: en.yellow, multi: en.multi }, { black: 'Black', white: 'White', red: 'Red', brown: 'Brown', yellow: 'Yellow', multi: 'Multicolour' });
  assert.equal(search({ family: 'black', lang: 'de' })[0].familyLabel, 'Schwarz');
  assert.equal(search({ family: 'black', lang: 'en' })[0].familyLabel, 'Black');
  // the family facet counts what the other filters leave, most frequent first
  assert.deepEqual(cat.searchCatalog({ vendor: 'Sunlu', lang: 'en' }).facets.families.map((f) => [f.name, f.count]), [['black', 1], ['brown', 1]]);
});

test('vendor and material filters work in both languages', () => {
  for (const lang of ['de', 'en']) {
    assert.equal(cat.searchCatalog({ vendor: 'Bambu Lab', lang }).total, 3, lang);
    assert.equal(search({ material: 'PLA+', lang }).length, 2, lang);
    assert.equal(cat.searchCatalog({ vendor: 'Sunlu', material: 'PLA+', family: 'black', lang }).total, 1, lang);
  }
});

test('within a vendor the list is sorted by the name shown', () => {
  const bambu = (lang) => names(search({ vendor: 'Bambu Lab', material: 'PLA', lang }));
  assert.deepEqual(bambu('de'), ['Jade-Weiß', 'Rot', 'Kohlschwarz']); // PLA Basic before PLA Matte, then by German name
  assert.deepEqual(bambu('en'), ['Jade White', 'Red', 'Charcoal']);
  const sunlu = (lang) => names(search({ vendor: 'Sunlu', lang }));
  assert.deepEqual(sunlu('de'), ['Hellbraun', '2.0 Schwarz']); // PLA before PLA+
  assert.deepEqual(sunlu('en'), ['Light Brown', '2.0 Black']);
});

test('the printer and the chip reader find a Bambu Lab filament regardless of language', () => {
  assert.equal(cat.findBambu('GFA01', '000000FF').code, '11101');
  assert.equal(cat.findBambuNear('GFA00', 'FEFEFEFF').code, '10100');
  assert.equal(cat.nameOf(cat.findBambu('GFA00', 'C12E1F'), 'de'), 'Rot');
  assert.equal(cat.nameOf(cat.findBambu('GFA00', 'C12E1F'), 'en'), 'Red');
});
