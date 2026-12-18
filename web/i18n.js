// Language of the interface: which one, the texts for it, and how to switch.
// Chosen per browser: the stored choice wins, else the browser's language. German for German browsers, English for everyone else.
import de from './lang/de.js';
import en from './lang/en.js';
import { units } from './units.js';

export const LANGS = ['de', 'en'];
export const DICTS = { de, en };
const KEY = 'spoolcore-lang';

export function pickLang(stored, browser) {
  if (LANGS.includes(stored)) return stored;
  return /^de\b/i.test(String(browser || '')) ? 'de' : 'en';
}

// Outside a browser (the tests import this file in Node) there is nothing to ask: English.
const inBrowser = typeof document !== 'undefined';
const readStored = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const nav = inBrowser ? navigator.language : '';
export const lang = inBrowser ? pickLang(readStored(), nav) : 'en';
// Numbers and dates follow the language. English keeps the reader's own English region (en-US, en-AU, …) if there is one.
export const locale = lang === 'de' ? 'de-DE' : /^en\b/i.test(nav || '') ? nav : 'en-GB';

const fill = (text, params) => (params ? text.replace(/\{(\w+)\}/g, (m, k) => (params[k] ?? m)) : text);
const find = (key, l) => DICTS[l]?.[key] ?? DICTS.en[key];

// Text for a key, with {placeholders} filled in. A key nobody translated comes back as the key itself, so the gap shows.
// {wunit} needs no parameter: it is the weight unit chosen for this device, as a word ("grams", "ounces").
export function t(key, params, l = lang) {
  const text = find(key, l);
  if (text === undefined) return key;
  return fill(text, text.includes('{wunit}') ? { wunit: find(units.weight === 'imperial' ? 'unit.oz' : 'unit.g', l), ...params } : params);
}
export const hasText = (key, l = lang) => find(key, l) !== undefined;

// Plural: looks up "<key>.one", "<key>.other" (the categories of Intl.PluralRules) for the number n. {n} is the number.
const rules = {};
function plural(key, n, l) {
  const form = (rules[l] ||= new Intl.PluralRules(l === 'de' ? 'de' : 'en')).select(Number(n));
  return find(`${key}.${form}`, l) !== undefined ? `${key}.${form}` : `${key}.other`;
}
export const tn = (key, n, params, l = lang) => t(plural(key, n, l), { n, ...params }, l);

// Rich text: placeholders may be DOM nodes (a link, a bold number). Returns the pieces in the order of the sentence.
export function tx(key, parts = {}, l = lang) {
  const text = find(key, l);
  if (text === undefined) return [key];
  return text.split(/(\{\w+\})/).filter((s) => s !== '').map((s) => {
    const m = /^\{(\w+)\}$/.exec(s);
    return m && parts[m[1]] != null ? parts[m[1]] : s;
  });
}
export const txn = (key, n, parts, l = lang) => tx(plural(key, n, l), { n: String(n), ...parts }, l);

// Switching stores the choice and loads the page again: every text and every server answer follows.
export function setLang(next) {
  if (!LANGS.includes(next) || next === lang) return;
  try { localStorage.setItem(KEY, next); } catch {}
  location.reload();
}

// Texts that sit in index.html: data-i18n="key" fills the element, data-i18n-<attribute>="key" an attribute.
export function applyStatic(root = document) {
  root.documentElement.lang = lang;
  for (const el of root.querySelectorAll('*')) {
    for (const [name, key] of Object.entries(el.dataset)) {
      if (name === 'i18n') el.textContent = t(key);
      else if (name.startsWith('i18n')) el.setAttribute(name.slice(4).replace(/[A-Z]/g, (c, i) => (i ? '-' : '') + c.toLowerCase()), t(key));
    }
  }
}
