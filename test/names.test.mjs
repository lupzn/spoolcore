// Colour names in both languages, search tokens and colour families: the parts users notice first when they are wrong.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = path.join(os.tmpdir(), 'spoolcore-test-data');
const { germanName } = await import('../server/de.js');
const { searchTokens, colorFamily, familyLabel, FAMILIES } = await import('../server/catalog.js');

test('catalogue colour names are translated to German', () => {
  assert.equal(germanName('Jade White'), 'Jadeweiß');
  assert.equal(germanName('Light Gray'), 'Hellgrau');
  assert.equal(germanName('Wine Burgundy'), 'Burgunderrot');
  assert.equal(germanName('Matte Ivory White'), 'Matt Elfenbeinweiß');
  assert.equal(germanName('Light Brown'), 'Hellbraun');
  assert.equal(germanName('Black'), 'Schwarz');
});

test('search ignores punctuation, weights and filler words', () => {
  assert.deepEqual(searchTokens('Overture MATTE PLA - LIGHT BROWN 1kg'), ['overture', 'matte', 'pla', 'light', 'brown']);
  assert.deepEqual(searchTokens('bambu  PLA+ (rot)'), ['bambu', 'pla+', 'rot']);
});

test('colours fall into the family the spectrum filter shows', () => {
  const expected = { FF0000: 'red', '00AA00': 'green', '0000FF': 'blue', FFFFFF: 'white', '000000': 'black', '808080': 'grey', FFD400: 'yellow', '8B4513': 'brown' };
  for (const [hex, family] of Object.entries(expected)) assert.equal(colorFamily(hex), family, hex);
  assert.equal(colorFamily('FF0000', ['FF0000', '0000FF']), 'multi');
  assert.equal(colorFamily(''), 'none');
});

test('colour families are language-neutral keys with a word in each language', () => {
  for (const family of FAMILIES) {
    assert.match(family, /^[a-z]+$/);
    for (const lang of ['de', 'en']) assert.notEqual(familyLabel(family, lang), 'family.' + family, `${family} has no ${lang} label`);
  }
  assert.equal(familyLabel('red', 'de'), 'Rot');
  assert.equal(familyLabel('red', 'en'), 'Red');
  assert.equal(familyLabel('grey', 'de'), 'Grau');
  assert.equal(familyLabel('multi', 'en'), 'Multicolour');
});
