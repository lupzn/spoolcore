// Units of the interface: currency and weight are chosen per device, the stock itself always counts in grams.
import test from 'node:test';
import assert from 'node:assert/strict';

const { pickUnits, makeFormat, CURRENCIES, WEIGHTS } = await import('../web/units.js');

test('without a stored choice: euro and grams, the region picks the currency', () => {
  assert.deepEqual(pickUnits(null, 'de-DE'), { currency: 'EUR', weight: 'metric' });
  assert.deepEqual(pickUnits(null, 'en-US'), { currency: 'USD', weight: 'metric' });
  assert.deepEqual(pickUnits(null, 'en-GB'), { currency: 'GBP', weight: 'metric' });
  assert.deepEqual(pickUnits(null, 'de-CH'), { currency: 'CHF', weight: 'metric' });
  assert.deepEqual(pickUnits(null, 'en'), { currency: 'EUR', weight: 'metric' });
  assert.deepEqual(pickUnits(null, ''), { currency: 'EUR', weight: 'metric' });
});

test('a stored choice wins, broken or unknown parts fall back', () => {
  assert.deepEqual(pickUnits('{"currency":"USD","weight":"imperial"}', 'de-DE'), { currency: 'USD', weight: 'imperial' });
  assert.deepEqual(pickUnits('{"currency":"XXX","weight":"stone"}', 'en-GB'), { currency: 'GBP', weight: 'metric' });
  assert.deepEqual(pickUnits('not json', 'de-DE'), { currency: 'EUR', weight: 'metric' });
  assert.ok(CURRENCIES.includes('EUR') && CURRENCIES.includes('USD'));
  assert.deepEqual(WEIGHTS, ['metric', 'imperial']);
});

test('metric: grams and kilograms as before', () => {
  const f = makeFormat({ locale: 'de-DE', currency: 'EUR', weight: 'metric' });
  assert.equal(f.gr(812.5), '812,5 g');
  assert.equal(f.gr(null), '–');
  assert.equal(f.kg(11100), '11,1 kg');
  assert.equal(f.signed(-38.4), '−38,4 g');
  assert.equal(f.signed(0), '±0 g');
  assert.deepEqual(f.big(11149), { value: '11,1', unit: 'kg', amount: 11.1 });
  assert.equal(f.wUnit, 'g');
  assert.equal(f.toG(812.5), 812.5);
  assert.equal(f.fromG(1000), 1000);
});

test('imperial: ounces for single spools, pounds for the whole stock', () => {
  const f = makeFormat({ locale: 'en-US', currency: 'USD', weight: 'imperial' });
  assert.equal(f.gr(1000), '35.3 oz');
  assert.equal(f.gr(28.349523125), '1 oz');
  assert.equal(f.kg(11100), '24.5 lb');
  assert.equal(f.signed(-28.349523125), '−1 oz');
  assert.deepEqual(f.big(11100), { value: '24.5', unit: 'lb', amount: 24.5 });
  assert.equal(f.wUnit, 'oz');
  assert.equal(Math.round(f.toG(35.3) * 10) / 10, 1000.7);
  assert.equal(f.toG(null), null);
  assert.equal(f.fromG(1000), 35.3);
  assert.equal(f.fromG(null), null);
});

test('money in the chosen currency, with its symbol for input fields', () => {
  const eur = makeFormat({ locale: 'de-DE', currency: 'EUR', weight: 'metric' });
  assert.equal(eur.money(175.92).replace(/\s/g, ' '), '175,92 €');
  assert.equal(eur.symbol, '€');
  const usd = makeFormat({ locale: 'en-US', currency: 'USD', weight: 'metric' });
  assert.equal(usd.money(175.92), '$175.92');
  assert.equal(usd.symbol, '$');
  const chf = makeFormat({ locale: 'de-DE', currency: 'CHF', weight: 'metric' });
  assert.equal(chf.symbol, 'CHF');
});
