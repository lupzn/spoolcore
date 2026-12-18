// Units of the interface: which currency prices are shown in and whether weights read in grams or in ounces.
// Chosen per device, like the language. The stock itself always counts in grams; only what is shown and typed changes.
// Prices are never converted: switching the currency relabels them.

const KEY = 'spoolcore-units';
export const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'CAD', 'AUD', 'PLN', 'CZK', 'SEK', 'NOK', 'DKK', 'JPY'];
export const WEIGHTS = ['metric', 'imperial'];
const OZ = 28.349523125;
const LB = 453.59237;

// The currency of the reader's region, else euro. Weight starts metric everywhere: filament is sold and sliced in grams.
const BY_REGION = { US: 'USD', GB: 'GBP', CH: 'CHF', LI: 'CHF', CA: 'CAD', AU: 'AUD', PL: 'PLN', CZ: 'CZK', SE: 'SEK', NO: 'NOK', DK: 'DKK', JP: 'JPY' };

export function pickUnits(stored, browser) {
  let s = {};
  try { s = JSON.parse(stored) || {}; } catch { s = {}; }
  const region = (/-([A-Za-z]{2})\b/.exec(String(browser || '')) || [])[1]?.toUpperCase();
  return {
    currency: CURRENCIES.includes(s.currency) ? s.currency : BY_REGION[region] || 'EUR',
    weight: WEIGHTS.includes(s.weight) ? s.weight : 'metric',
  };
}

// Formatting for one set of units. Pure, so the tests can try every combination.
export function makeFormat({ locale, currency, weight }) {
  const nf1 = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const nfm = new Intl.NumberFormat(locale, { style: 'currency', currency });
  const imperial = weight === 'imperial';
  const small = imperial ? (g) => g / OZ : (g) => g;
  const wUnit = imperial ? 'oz' : 'g';
  const symbol = nfm.formatToParts(0).find((p) => p.type === 'currency')?.value || currency;
  return {
    wUnit,
    symbol,
    gr: (g) => (g == null ? '–' : nf1.format(small(g)) + ' ' + wUnit),
    kg: (g) => (imperial ? nf1.format(g / LB) + ' lb' : nf1.format(g / 1000) + ' kg'),
    signed: (g) => (g > 0 ? '+' : g < 0 ? '−' : '±') + nf1.format(Math.abs(small(g))) + ' ' + wUnit,
    // The big total of the stock, number and unit apart: one decimal, in kilograms or pounds.
    big: (g) => {
      const amount = Math.round((g / (imperial ? LB : 1000)) * 10) / 10;
      return { value: nf1.format(amount), unit: imperial ? 'lb' : 'kg', amount };
    },
    money: (n) => nfm.format(n),
    // Typed into a field (in the unit shown next to it) to grams, and grams to what a field shows.
    toG: (v) => (v == null ? null : imperial ? v * OZ : v),
    fromG: (g) => (g == null ? null : imperial ? Math.round((g / OZ) * 10) / 10 : g),
  };
}

const inBrowser = typeof document !== 'undefined';
const readStored = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const units = inBrowser ? pickUnits(readStored(), navigator.language) : pickUnits(null, '');

// Switching stores the choice and loads the page again, so every number follows.
export function setUnits(next) {
  const merged = { ...units, ...next };
  if (merged.currency === units.currency && merged.weight === units.weight) return;
  try { localStorage.setItem(KEY, JSON.stringify(merged)); } catch {}
  location.reload();
}
