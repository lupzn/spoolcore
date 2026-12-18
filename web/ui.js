// DOM helpers, formatting, the drawn spool, toasts and the spool picker.
import { t, lang, locale } from './i18n.js';
import { units, makeFormat } from './units.js';

export const $ = (sel, root = document) => root.querySelector(sel);

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'hidden' || k === 'open') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

// replaceChildren that ignores null/false, so views can list optional parts inline.
export function put(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));
}

export function frag(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
export const icon = (name) => frag(`<svg class="ic" aria-hidden="true"><use href="#i-${name}"/></svg>`);
// Search words: split on spaces and punctuation, so pasted label text still matches.
export const tokensOf = (q) => String(q || '').toLowerCase().split(/[^\p{L}\p{N}+.#]+/u).map((w) => w.replace(/^\.+|\.+$/g, '')).filter(Boolean);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Numbers, money and dates in the format of the interface language.
const nf1 = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
export const num = (n) => nf1.format(n);
// Weights and money follow the units chosen in the settings (units.js); the stock itself always counts in grams.
export const { gr, kg, signed, big, money, toG, fromG, wUnit, symbol: moneySymbol } = makeFormat({ locale, ...units });
// Older name, kept for SpoolCore Pro: it is the chosen currency, not always euro.
export const eur = money;
// "84 %" in German, "84%" in English
export const pct = (n) => t('fmt.percent', { n: num(n) });
// A number as it is typed into a field: decimal comma in German, decimal point in English.
export const dec = (n) => (lang === 'de' ? String(n).replace('.', ',') : String(n));
export const dateTime = (ms) => new Date(ms).toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
export const dateOnly = (ms) => new Date(ms).toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
// "heute 13:16", "gestern 18:02" or "10.12., 18:02" for when a spool was added
export function whenAdded(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(d)) / 86400000);
  const time = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (diff === 0) return t('when.today', { time });
  if (diff === 1) return t('when.yesterday', { time });
  return d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', ...(diff > 300 ? { year: 'numeric' } : {}) }) + ', ' + time;
}
export const clock = (v) => new Date(v).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
// Accept "812,5" as well as "812.5" in every language: kitchen scales and German keyboards use the comma.
export const parseNum = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
// A weight typed into a field, in the unit shown next to it, as grams; and grams as such a field shows them.
export const parseWeight = (v) => toG(parseNum(v));
export const decWeight = (g) => (g == null ? '' : dec(fromG(g)));

export async function api(method, url, body) {
  let res;
  try {
    // Relative on purpose: from outside the app sits under a sub-path.
    // The header tells the server which language to answer in (names, labels, error messages).
    res = await fetch(url.replace(/^\//, ''), { method, headers: { 'x-spoolcore-lang': lang, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error(t('err.offline'));
  }
  let data = null;
  try { data = await res.json(); } catch {}
  // The status rides along, so a page can tell "not unlocked" (402) from other failures.
  if (!res.ok) throw Object.assign(new Error(data?.error || t('err.server', { status: res.status })), { status: res.status });
  return data;
}

export function toast(msg, { kind = 'ok', action } = {}) {
  const box = $('#toasts');
  const el = h('div', { class: 'toast ' + kind }, h('span', {}, msg));
  if (action) el.append(h('button', { class: 'linkbtn', onclick: () => { el.remove(); action.fn(); } }, action.label));
  box.append(el);
  while (box.children.length > 3) box.firstElementChild.remove();
  setTimeout(() => el.remove(), kind === 'bad' ? 8000 : 4500);
}

// Runs an action with the button in its busy state and reports failures as a toast.
export async function busy(btn, fn) {
  if (btn.classList.contains('busy')) return;
  btn.classList.add('busy');
  try { return await fn(); } catch (e) { toast(e.message, { kind: 'bad' }); } finally { btn.classList.remove('busy'); }
}

// ---------- drawn spool ----------
const R0 = 19, R1 = 53;
const radius = (frac) => Math.sqrt(R0 * R0 + Math.max(0, Math.min(1, frac)) * (R1 * R1 - R0 * R0));
export const fracOf = (sp) => (sp.net > 0 ? Math.max(0, Math.min(1, sp.remaining / sp.net)) : 0);

function luminance(hex) {
  const v = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}

let uid = 0;
export function spoolSVG(sp, o = {}) {
  const frac = o.frac ?? fracOf(sp);
  const rf = radius(frac);
  const cols = sp.colors && sp.colors.length > 1 ? sp.colors : null;
  const main = sp.color || (cols && cols[0]) || '8A93B5';
  const mid = (R0 + R1) / 2, wid = R1 - R0;
  const base = `cx="60" cy="60" r="${mid}" fill="none" stroke-width="${wid}"`;
  let fil;
  if (!cols) {
    fil = `<circle ${base} stroke="#${main}"${sp.translucent ? ' opacity=".6"' : ''}/>`;
  } else if (sp.colorDir === 'longitudinal') {
    const id = 'sg' + ++uid;
    const stops = cols.map((c, i) => `<stop offset="${((R0 + (wid * i) / (cols.length - 1)) / R1).toFixed(3)}" stop-color="#${c}"/>`).join('');
    fil = `<defs><radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="60" cy="60" r="${R1}">${stops}</radialGradient></defs><circle ${base} stroke="url(#${id})"/>`;
  } else {
    const seg = 100 / cols.length;
    fil = cols.map((c, i) => `<circle ${base} stroke="#${c}" pathLength="100" stroke-dasharray="${seg} ${100 - seg}" stroke-dashoffset="${-i * seg}" transform="rotate(-90 60 60)"/>`).join('');
  }
  let wind = '';
  for (let r = R0 + 4; r < R1; r += 4) wind += `<circle cx="60" cy="60" r="${r}"/>`;
  const cr = (rf + R1 + 0.6) / 2, cw = Math.max(0, R1 + 0.6 - rf);
  const cls = ['spool', o.kind ? 'kind-' + o.kind : '', o.low ? 'is-low' : '', o.active ? 'is-active' : '', sp.archived ? 'is-archived' : ''].filter(Boolean).join(' ');
  const tone = o.tone ? ` style="--sp-tone:#${o.tone}"` : '';
  const a11y = o.label ? `role="img" aria-label="${esc(o.label)}"` : 'aria-hidden="true"';
  return `<svg class="${cls}" viewBox="0 0 120 120" ${a11y}${tone}>
    <circle class="sp-flange" cx="60" cy="60" r="57"/>
    ${fil}
    <g class="sp-wind" stroke="${luminance(main) > 0.4 ? '#000' : '#fff'}">${wind}</g>
    <circle class="sp-cover" cx="60" cy="60" r="${cr}" stroke-width="${cw}" style="r:${cr}px;stroke-width:${cw}px"/>
    <circle class="sp-cap" cx="60" cy="60" r="${R1}"/>
    <circle class="sp-edge" cx="60" cy="60" r="${rf}" style="r:${rf}px"/>
    <circle class="sp-hub" cx="60" cy="60" r="${R0 - 1}"/>
    ${o.pct === false ? '<circle class="sp-hole" cx="60" cy="60" r="5"/>' : `<text class="sp-pct" x="60" y="60.5">${Math.round(frac * 100)}</text>`}
    ${o.slot ? '<circle class="sp-slot" cx="60" cy="60" r="59.2"/>' : ''}
  </svg>`;
}
export const spoolEl = (sp, o) => frag(spoolSVG(sp, o));

// Winds the drawn spool to a new fill level without redrawing it.
export function setFill(svg, frac) {
  const rf = radius(frac), cr = (rf + R1 + 0.6) / 2, cw = Math.max(0, R1 + 0.6 - rf);
  const cover = $('.sp-cover', svg), edge = $('.sp-edge', svg), pct = $('.sp-pct', svg);
  cover.setAttribute('r', cr); cover.setAttribute('stroke-width', cw);
  cover.style.r = cr + 'px'; cover.style.strokeWidth = cw + 'px';
  edge.setAttribute('r', rf); edge.style.r = rf + 'px';
  if (pct) pct.textContent = Math.round(Math.max(0, Math.min(1, frac)) * 100);
  svg.classList.toggle('is-low', frac < 0.15);
}

// ---------- spool picker ----------
export function pickSpool({ title, spools, draw, empty }) {
  return new Promise((resolve) => {
    const dlg = $('#picker');
    const list = h('div', { class: 'dlg-list' });
    const input = h('input', { type: 'search', placeholder: t('picker.search_ph'), 'aria-label': t('picker.search_label') });
    const render = () => {
      const tokens = tokensOf(input.value);
      const hits = spools.filter((s) => tokens.every((w) => `${s.vendor} ${s.line || ''} ${s.material} ${s.name} ${s.code || ''} #${s.id} ${s.location}`.toLowerCase().includes(w)));
      list.replaceChildren(...(hits.length
        ? hits.map((s) => h('button', { class: 'pick', type: 'button', onclick: () => done(s.id) },
            draw(s), h('span', {}, h('b', {}, s.name || t('spool.unnamed'), s.code ? ' ' + s.code : ''), h('span', {}, [s.vendor, s.line || s.material, '#' + s.id, s.remaining < s.net * 0.98 ? t('state.opened') : t('state.full'), s.location].filter(Boolean).join(' · '))),
            h('span', { class: 'rest' }, gr(s.remaining))))
        : [h('p', { class: 'hint', style: 'padding:14px 8px' }, spools.length ? t('picker.none') : empty || t('picker.empty'))]));
    };
    const done = (id) => { dlg.close(); resolve(id); };
    input.addEventListener('input', render);
    dlg.replaceChildren(
      h('div', { class: 'dlg-head' }, h('h2', { id: 'picker-title' }, title), h('button', { class: 'iconbtn', type: 'button', 'aria-label': t('a11y.close'), onclick: () => done(null) }, icon('x'))),
      h('div', { class: 'dlg-tools' }, h('div', { class: 'search' }, icon('suche'), input)),
      list,
    );
    dlg.oncancel = (e) => { e.preventDefault(); done(null); };
    dlg.onclick = (e) => { if (e.target === dlg) done(null); };
    render();
    dlg.showModal();
  });
}
