// The dictionaries of the web app and of the server: complete in German and English, same placeholders,
// every key the code uses exists, and t() behaves when a key is missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const web = await import('../web/i18n.js');
const server = await import('../server/i18n.js');

const placeholders = (text) => [...new Set([...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join(',');

function sameShape(name, de, en) {
  test(`${name}: every key exists in German and in English`, () => {
    assert.deepEqual(Object.keys(de).filter((k) => !(k in en)), [], 'missing in en');
    assert.deepEqual(Object.keys(en).filter((k) => !(k in de)), [], 'missing in de');
  });
  test(`${name}: both languages use the same placeholders`, () => {
    for (const k of Object.keys(de)) if (k in en) assert.equal(placeholders(en[k]), placeholders(de[k]), k);
  });
  test(`${name}: no text is empty`, () => {
    for (const [lang, dict] of [['de', de], ['en', en]]) {
      for (const [k, v] of Object.entries(dict)) assert.ok(typeof v === 'string' && v.trim() !== '', `${lang}: ${k}`);
    }
  });
  test(`${name}: plural keys come as a pair`, () => {
    for (const k of Object.keys(de)) {
      const m = /^(.*)\.(one|other)$/.exec(k);
      if (m) assert.ok(`${m[1]}.one` in de && `${m[1]}.other` in de, k);
    }
  });
}
sameShape('web', web.DICTS.de, web.DICTS.en);
sameShape('server', server.TEXTS.de, server.TEXTS.en);

// ---------- every key the code names exists ----------

// pro/web holds the views of SpoolCore Pro; their texts live in the same dictionaries. Pro is a separate, private
// repository checked out as pro/; without it its folders read as empty, and the check for unused entries is skipped
// (the texts Pro uses would look unused).
const HAS_PRO = fs.existsSync('pro/web');
const read = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => f.endsWith('.js')).map((f) => [f, fs.readFileSync(`${dir}/${f}`, 'utf8')]);
// String literals that look like a dictionary key ("nav.stock") or a key prefix ("slot.").
const literals = (src) => [...src.matchAll(/'([a-z][a-z0-9_]*(?:\.[a-z0-9_-]+)*\.?)'/g)].map((m) => m[1]).filter((s) => s.includes('.'));

function usedKeys(files, dict, extraPrefixes = []) {
  const spaces = new Set(Object.keys(dict).map((k) => k.split('.')[0]));
  const keys = new Set(), prefixes = new Set(extraPrefixes);
  for (const [, src] of files) {
    for (const lit of literals(src)) {
      if (!spaces.has(lit.split('.')[0])) continue; // 'fl.sort' and the like are not dictionary keys
      if (lit.endsWith('.')) prefixes.add(lit); else keys.add(lit);
    }
  }
  return { keys, prefixes };
}
const known = (dict, key) => key in dict || (`${key}.one` in dict && `${key}.other` in dict);

test('web: every key used in the code is in the dictionary', () => {
  const files = [...read('web'), ...read('pro/web'), ['index.html', '']];
  const { keys, prefixes } = usedKeys(files.filter(([f]) => f !== 'i18n.js'), web.DICTS.de);
  for (const m of fs.readFileSync('web/index.html', 'utf8').matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)) keys.add(m[1]);
  assert.ok(keys.size > 250, `only ${keys.size} keys found, the scan is broken`);
  for (const key of keys) assert.ok(known(web.DICTS.de, key), `unknown key ${key}`);
  for (const p of prefixes) assert.ok(Object.keys(web.DICTS.de).some((k) => k.startsWith(p)), `no key starts with ${p}`);
});

test('web: no dictionary entry is left unused', { skip: !HAS_PRO && 'needs pro/' }, () => {
  const { keys, prefixes } = usedKeys([...read('web'), ...read('pro/web')].filter(([f]) => f !== 'i18n.js'), web.DICTS.de,
    ['finish.', 'pattern.', 'spooltype.', 'unit.']); // by group name in view-neu.js (word('finish', …)); unit.* in i18n.js for {wunit}
  for (const m of fs.readFileSync('web/index.html', 'utf8').matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)) keys.add(m[1]);
  const unused = Object.keys(web.DICTS.de).filter((k) => !keys.has(k) && !keys.has(k.replace(/\.(one|other)$/, '')) && ![...prefixes].some((p) => k.startsWith(p)));
  assert.deepEqual(unused, []);
});

test('server: every key used in the code is in the dictionary', () => {
  const { keys, prefixes } = usedKeys([...read('server'), ...read('pro/server')].filter(([f]) => f !== 'i18n.js'), server.TEXTS.de);
  // i18n.js holds the dictionary itself; of its code only the tr(lang, 'key') calls count as use.
  for (const m of fs.readFileSync('server/i18n.js', 'utf8').matchAll(/\btr\(\s*\w+\s*,\s*'([^']+)'/g)) keys.add(m[1]);
  assert.ok(keys.size > 30, `only ${keys.size} keys found, the scan is broken`);
  for (const key of keys) assert.ok(key in server.TEXTS.de, `unknown key ${key}`);
  for (const p of prefixes) assert.ok(Object.keys(server.TEXTS.de).some((k) => k.startsWith(p)), `no key starts with ${p}`);
  if (!HAS_PRO) return; // the texts only Pro uses would look unused
  const unused = Object.keys(server.TEXTS.de).filter((k) => !keys.has(k) && ![...prefixes].some((p) => k.startsWith(p)));
  assert.deepEqual(unused, []);
});

// ---------- t() ----------

test('t() returns the text of the language asked for', () => {
  assert.equal(web.t('nav.stock', null, 'de'), 'Lager');
  assert.equal(web.t('nav.stock', null, 'en'), 'Stock');
  assert.equal(web.t('printer.slot_freed', { slot: 'Slot 2' }, 'de'), 'Slot 2 ist wieder frei.');
  assert.equal(web.t('printer.slot_freed', { slot: 'Slot 2' }, 'en'), 'Slot 2 is free again.');
});

test('t() gives an unknown key back as it is, so the gap shows', () => {
  assert.equal(web.t('no.such.key', null, 'de'), 'no.such.key');
  assert.equal(web.t('no.such.key', { n: 1 }, 'en'), 'no.such.key');
  assert.equal(web.hasText('no.such.key', 'de'), false);
  assert.deepEqual(web.tx('no.such.key', {}, 'en'), ['no.such.key']);
  assert.equal(server.tr('de', 'no.such.key'), 'no.such.key');
});

test('a key missing in German falls back to English, an unknown language too', () => {
  web.DICTS.en['zz.only_en'] = 'only {what}';
  server.TEXTS.en['zz.only_en'] = 'only {what}';
  try {
    assert.equal(web.t('zz.only_en', { what: 'here' }, 'de'), 'only here');
    assert.equal(server.tr('de', 'zz.only_en', { what: 'here' }), 'only here');
    assert.equal(server.tr('fr', 'err.unknown_route'), 'Unknown address.');
  } finally {
    delete web.DICTS.en['zz.only_en'];
    delete server.TEXTS.en['zz.only_en'];
  }
});

test('a placeholder nobody filled stays visible', () => {
  assert.equal(web.t('printer.slot_freed', {}, 'en'), '{slot} is free again.');
  assert.equal(server.tr('en', 'err.spoolman_down', {}), 'Spoolman cannot be reached ({code}).');
});

test('plural forms: one spool, many spools', () => {
  assert.equal(web.tn('n.spools', 1, null, 'de'), '1 Spule');
  assert.equal(web.tn('n.spools', 18, null, 'de'), '18 Spulen');
  assert.equal(web.tn('n.spools', 0, null, 'de'), '0 Spulen');
  assert.equal(web.tn('n.spools', 1, null, 'en'), '1 spool');
  assert.equal(web.tn('n.spools', 18, null, 'en'), '18 spools');
  assert.equal(web.tn('n.spools', 0, null, 'en'), '0 spools');
  assert.equal(web.tn('stock.open_usage', 1, null, 'de'), 'Ein Verbrauch wartet im Protokoll auf eine Spule.');
  assert.equal(web.tn('stock.open_usage', 3, null, 'en'), '3 entries in the log are waiting for a spool.');
  // the number shown may be formatted by the caller
  assert.equal(web.tn('cat.hits', 1234, { n: '1,234' }, 'en'), '1,234 results');
});

test('rich text keeps the order of the sentence and takes nodes as they are', () => {
  const link = { node: 'a' };
  assert.deepEqual(web.tx('stock.no_match', { link }, 'de'), ['Zu diesen Filtern liegt nichts im Lager. ', link]);
  assert.deepEqual(web.tx('new.bambuman_1', { link }, 'de'), [link, ' installieren.']);
  assert.deepEqual(web.tx('new.bambuman_1', { link }, 'en'), ['Install ', link, '.']);
  assert.deepEqual(web.txn('new.have', 1, { list: 'L' }, 'en'), ['You already have one spool of this filament in stock: ', 'L', '.']);
});

test('the interface language: stored choice first, then the browser, German only for German browsers', () => {
  assert.equal(web.pickLang('de', 'en-US'), 'de');
  assert.equal(web.pickLang('en', 'de-DE'), 'en');
  assert.equal(web.pickLang(null, 'de-DE'), 'de');
  assert.equal(web.pickLang(null, 'de'), 'de');
  assert.equal(web.pickLang(null, 'DE-at'), 'de');
  assert.equal(web.pickLang(null, 'en-GB'), 'en');
  assert.equal(web.pickLang(null, 'fr-FR'), 'en');
  assert.equal(web.pickLang('xx', 'de-CH'), 'de');
  assert.equal(web.pickLang(undefined, undefined), 'en');
});

// ---------- the weight unit in texts ----------

test('{wunit} names the weight unit of the device without being passed', () => {
  assert.equal(web.t('need.amount', null, 'en'), 'Please enter the amount in grams.');
  assert.equal(web.t('need.amount', null, 'de'), 'Bitte die Menge in Gramm eintragen.');
  assert.equal(web.t('a11y.gross', undefined, 'en'), 'Weight on the scale in grams');
});
