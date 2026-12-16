// Shared client state and the helpers every view needs.
import { api, spoolEl, h, frag, dec, esc } from './ui.js';
import { t } from './i18n.js';

// pro: { available, active, ... } from /api/pro; available says whether this build carries the pro/ folder.
export const state = { spools: [], empties: [], printer: null, inventory: null, log: [], catalog: null, pro: null, loaded: false };

const listeners = new Set();
export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const emit = (what) => { for (const fn of [...listeners]) fn(what); };

export async function loadAll() {
  const [boot, pro] = await Promise.all([api('GET', '/api/bootstrap'), api('GET', '/api/pro').catch(() => ({ available: false, active: false }))]);
  Object.assign(state, boot, { pro, loaded: true });
  emit('all');
}
export function setPro(pro) { state.pro = { ...state.pro, ...pro }; emit('pro'); }
export async function refreshSpools() {
  state.spools = await api('GET', '/api/spools');
  emit('spools');
}
export async function refreshPrinter() {
  const [printer, log] = await Promise.all([api('GET', '/api/printer'), api('GET', '/api/log')]);
  const key = (p, l) => JSON.stringify([p && { ...p, seenAt: 0 }, l.slice(0, 8)]);
  const changed = key(printer, log) !== key(state.printer, state.log);
  state.printer = printer; state.log = log;
  if (changed) emit('printer');
  return changed;
}
export function putSpool(sp) {
  const i = state.spools.findIndex((s) => s.id === sp.id);
  if (i >= 0) state.spools[i] = sp; else state.spools.push(sp);
  emit('spools');
}

export const spoolById = (id) => state.spools.find((s) => s.id === id) || null;
export const emptyById = (id) => state.empties.find((e) => e.id === id) || null;
export const stock = () => state.spools.filter((s) => !s.archived);
export const isLow = (sp) => !sp.archived && sp.net > 0 && (sp.remaining / sp.net < 0.15 || sp.remaining < 100);
export const titleOf = (sp) => sp.name || t('spool.unnamed');
export const subOf = (sp) => [sp.vendor, sp.line || sp.material].filter(Boolean).join(' · ');
// Opened, but not yet nearly empty.
export const isOpened = (sp) => !sp.archived && sp.net > 0 && sp.remaining < sp.net * 0.98;
// Colour name with the Bambu Lab colour code behind it.
export const nameOf = (x) => [x.name || t('spool.unnamed'), x.code ? h('span', { class: 'code' }, x.code) : null];
// Slots before the printer's first report: the first AMS and the external spool. Afterwards the printer view
// lists the slots this installation manages (with SpoolCore Pro every AMS unit, AMS HT and a second external spool).
export const SLOTS = ['ams1', 'ams2', 'ams3', 'ams4', 'ext'];
// Every printer SpoolCore follows: the main one, then further printers with SpoolCore Pro. Their slot keys carry
// the printer's key in front (p2:ams1).
export const printers = () => (state.printer ? [state.printer, ...(state.printer.others || [])] : []);
export const multiPrinter = () => (state.printer?.others?.length || 0) > 0;
export const allSlots = () => printers().flatMap((p) => p.slots || []);
export const slotView = (key) => allSlots().find((s) => s.key === key) || null;
export const innerKey = (key) => String(key || '').slice(String(key || '').indexOf(':') + 1);
const printerOfKey = (key) => {
  const i = String(key || '').indexOf(':');
  return i < 0 ? state.printer : (state.printer?.others || []).find((p) => p.key === key.slice(0, i)) || null;
};
// A printer's name as Home Assistant gave it; two printers of the same name get their place in the list.
export function printerName(p) {
  const list = printers(), i = list.indexOf(p);
  if (!p?.name) return t('printer.nameless', { n: i + 1 });
  return list.filter((x) => x.name === p.name).length > 1 ? `${p.name} · ${i + 1}` : p.name;
}
export const slotKeys = () => (state.printer?.slots ? allSlots().map((s) => s.key) : SLOTS);
export const multiUnit = (p = state.printer) => (p?.slots || []).some((s) => s.group !== 'ams1' && s.group !== 'ext');
const slotParts = (key) => {
  const k = innerKey(key), m = /^(ams|ht)(\d+)$/.exec(k);
  return m ? { kind: m[1], n: Number(m[2]), unit: Math.ceil(Number(m[2]) / 4), tray: ((Number(m[2]) - 1) % 4) + 1 } : { kind: k };
};
// `bare` leaves out the printer, for places that already name it (a log entry).
export function slotName(key, { bare = false } = {}) {
  const s = slotView(key), p = slotParts(key);
  const base = s ? s.label
    : p.kind === 'ht' ? t('slot.ht', { n: p.n })
    : p.kind === 'ams' ? (p.n <= 4 ? t('slot.tray', { tray: p.n }) : t('slot.unit_tray', { unit: p.unit, tray: p.tray }))
    : t(p.kind === 'ext' ? 'slot.ext' : p.kind === 'ext2' ? 'slot.ext2' : 'slot.unknown');
  const owner = printerOfKey(key);
  return multiPrinter() && owner && !bare ? `${printerName(owner)} · ${base}` : base;
}
// Short form for the slot chips: "3" with one AMS, "2·3" (AMS 2, slot 3) with several.
export function slotShort(key) {
  const p = slotParts(key);
  if (p.kind === 'ht') return t('slot.ht', { n: p.n });
  if (p.kind === 'ams') return multiUnit(printerOfKey(key)) ? `${p.unit}·${p.tray}` : String(p.n);
  return t(p.kind === 'ext2' ? 'slot.ext2' : 'slot.ext');
}
export const KINDS = { plastic: t('kind.plastic'), cardboard: t('kind.cardboard'), printed: t('kind.printed'), other: t('kind.misc') };

export function drawSpool(sp, o = {}) {
  const e = sp.emptyId ? emptyById(sp.emptyId) : null;
  const slot = slotView(sp.slot);
  return spoolEl(sp, { kind: e?.kind, tone: e?.color, slot: !!sp.slot, active: !!slot?.active, low: isLow(sp), ...o });
}

// What the printer reports for a slot, drawn as a full spool in the reported colour.
export const drawReported = (rep, o = {}) => spoolEl({ color: rep.color, colors: rep.colors, colorDir: 'coaxial' }, { frac: 1, pct: false, ...o });

export function lengthOf(sp, grams = sp.remaining) {
  if (!sp.density || !sp.diameter) return null;
  const area = Math.PI * (sp.diameter / 20) ** 2; // cm²
  return grams / (sp.density * area) / 100; // m
}

export function topBrand() {
  return frag(`<div class="topbrand"><a href="#/"><img src="img/emblem-96.webp" width="32" height="32" alt=""><b>LUPZN</b><span>SpoolCore</span></a><a class="nfc" href="#/chip" aria-label="${esc(t('chip.title'))}"><svg class="ic" aria-hidden="true"><use href="#i-chip"/></svg>${esc(t('chip.short'))}</a>${state.pro?.available ? `<a class="set" href="#/statistik" data-nav="statistik" aria-label="${esc(t('nav.stats'))}"${location.hash.startsWith('#/statistik') ? ' aria-current="page"' : ''}><svg class="ic" aria-hidden="true"><use href="#i-stat"/></svg></a>` : ''}<a class="set" href="#/einstellungen" data-nav="einstellungen" aria-label="${esc(t('nav.settings'))}"${location.hash.startsWith('#/einstellungen') ? ' aria-current="page"' : ''}><svg class="ic" aria-hidden="true"><use href="#i-regler"/></svg></a></div>`);
}

// Leerspule <select>: library entries, the catalogue default, or a one-off weight.
export function emptySelect({ emptyId, weight, fallback, fallbackLabel }) {
  const custom = h('input', { type: 'text', inputmode: 'decimal', placeholder: t('empty.weight_ph'), 'aria-label': t('empty.weight_label') });
  const customWrap = h('div', { class: 'unit', 'data-unit': 'g', hidden: true }, custom);
  const sel = h('select', { 'aria-label': t('field.empty') });
  if (fallback != null) sel.append(h('option', { value: 'default' }, t('empty.opt_default', { label: fallbackLabel || t('empty.default_db'), weight: dec(fallback) })));
  for (const e of state.empties) sel.append(h('option', { value: e.id }, t(e.verified ? 'empty.opt' : 'empty.opt_ref', { name: e.name, weight: dec(e.weight) })));
  sel.append(h('option', { value: 'custom' }, t('empty.opt_custom')));
  if (emptyId && emptyById(emptyId)) sel.value = emptyId;
  else if (fallback != null && (weight == null || weight === fallback)) sel.value = 'default';
  else if (weight != null) { sel.value = 'custom'; custom.value = dec(weight); customWrap.hidden = false; }
  else sel.value = state.empties[0]?.id || 'custom';
  const sync = () => { customWrap.hidden = sel.value !== 'custom'; };
  sel.addEventListener('change', sync);
  sync();
  return {
    el: h('div', { class: 'emptysel' }, sel, customWrap), sel, custom,
    weight() {
      if (sel.value === 'default') return fallback;
      if (sel.value === 'custom') { const n = parseFloat(custom.value.replace(',', '.')); return Number.isFinite(n) ? n : null; }
      return emptyById(sel.value)?.weight ?? null;
    },
    payload() {
      if (sel.value === 'default') return null;
      if (sel.value === 'custom') return { weight: this.weight() };
      return { id: sel.value };
    },
  };
}
