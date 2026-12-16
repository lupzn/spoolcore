// Boot, routing and background refresh.
import { $, h, toast, num } from './ui.js';
import { t, lang, LANGS, setLang, applyStatic } from './i18n.js';
import { state, loadAll, refreshSpools, refreshPrinter, onChange } from './core.js';
import * as lager from './view-lager.js';
import * as neu from './view-neu.js';
import * as inventur from './view-inventur.js';
import * as drucker from './view-drucker.js';
import * as leerspulen from './view-leerspulen.js';
import { renderPult, syncPult } from './view-pult.js';
import * as chip from './view-chip.js';
import * as einstellungen from './view-einstellungen.js';
import * as statistik from './view-statistik.js';

const VIEWS = { '': lager, neu, inventur, drucker, leerspulen, chip, einstellungen, statistik };
const TITLES = { '': t('nav.stock'), neu: t('nav.add'), inventur: t('nav.inventory'), drucker: t('nav.printer'), leerspulen: t('nav.empties'), chip: t('chip.title'), einstellungen: t('nav.settings'), statistik: t('nav.stats') };
const view = $('#view'), pult = $('#pult'), shell = $('#shell');
let current = { key: null, api: null };
let pultId = null;

function parse() {
  const [path, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const parts = path.split('/').filter(Boolean);
  return { name: parts[0] || '', arg: parts[1], q: new URLSearchParams(qs || '') };
}

function route() {
  const r = parse();
  const key = r.name === 'spule' ? '' : VIEWS[r.name] ? r.name : '';
  if (key !== current.key || key === 'neu') {
    current.api?.unmount?.();
    current = { key, api: VIEWS[key].mount(view, r) };
    scrollTo({ top: 0 });
  }
  current.api.route?.(r);
  const was = pultId;
  pultId = r.name === 'spule' ? Number(r.arg) : null;
  pult.hidden = pultId == null;
  shell.classList.toggle('has-pult', pultId != null);
  if (pultId != null) { if (was !== pultId) pult.scrollTop = 0; renderPult(pult, pultId); }
  for (const a of document.querySelectorAll('[data-nav]')) {
    if ((a.dataset.nav === 'lager' ? '' : a.dataset.nav) === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  document.title = t('title.page', { page: TITLES[key] });
}

onChange((what) => {
  // The statistics link exists only in builds that carry the pro/ folder.
  for (const a of document.querySelectorAll('[data-nav="statistik"]')) a.hidden = !state.pro?.available;
  current.api?.update?.(what);
  if (pultId != null) syncPult(pult, pultId);
  const c = state.catalog;
  $('#railfoot').textContent = c?.count ? t('rail.catalog', { count: num(c.count), vendors: c.vendors }) : '';
});
addEventListener('hashchange', route);
// The Android app hands over every Bambu Lab chip it reads.
window.__lupznTag = (payload) => {
  if (parse().name !== 'chip') location.hash = '#/chip';
  return chip.onTag(payload);
};
document.documentElement.classList.toggle('in-app', chip.inApp());

// Texts of index.html, and the language switch: in the rail on wide screens, below the page on small ones.
applyStatic();
const NAMES = { de: 'Deutsch', en: 'English' };
for (const box of document.querySelectorAll('.lang')) {
  box.setAttribute('aria-label', t('lang.label'));
  box.replaceChildren(...LANGS.map((l) => h('button', { type: 'button', lang: l, title: NAMES[l], 'aria-label': NAMES[l], 'aria-pressed': String(l === lang), onclick: () => setLang(l) }, l.toUpperCase())));
}
addEventListener('keydown', (e) => { if (e.key === 'Escape' && pultId != null && !document.querySelector('dialog[open]')) location.hash = '#/'; });

route();
loadAll().catch((e) => toast(e.message, { kind: 'bad' }));

// Poll the printer often, the stock now and then, and right after anything changed.
let tick = 0;
setInterval(async () => {
  if (document.hidden || !state.loaded) return;
  tick++;
  try {
    const changed = await refreshPrinter();
    if (changed || tick % 6 === 0) await refreshSpools();
  } catch {}
}, 8000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && state.loaded) loadAll().catch(() => {}); });
