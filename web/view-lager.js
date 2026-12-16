// Lager: the stock as a dense list (default) or as a wall of drawn spools, printer strip on top.
import { h, icon, gr, kg, eur, num, pct, clock, put, spoolEl, fracOf, whenAdded, tokensOf } from './ui.js';
import { t, tn, tx, txn, lang } from './i18n.js';
import { stacksOf, buildReaktor, buildSpektrum } from './reaktor.js';
import { state, stock, drawSpool, drawReported, isLow, isOpened, titleOf, nameOf, subOf, slotName, slotShort, multiUnit, multiPrinter, printers, printerName, allSlots, innerKey, topBrand, spoolById } from './core.js';

// Colour families by their language-neutral key (see colorFamily in server/catalog.js).
export const FAMILY_HEX = { black: '14161f', white: 'f4f4ee', grey: '8d93a3', red: 'd6323a', orange: 'f08a24', yellow: 'f2d21b', green: '2ea84f', turquoise: '1fb8b0', blue: '2b62d9', purple: '8a4fd3', pink: 'ec5fa7', brown: '7a4e2d' };
const FAMILY_ORDER = ['black', 'white', 'grey', 'red', 'orange', 'yellow', 'green', 'turquoise', 'blue', 'purple', 'pink', 'brown', 'multi', 'none'];
export const familyDot = (name) => h('i', { class: 'dot', style: FAMILY_HEX[name] ? `background:#${FAMILY_HEX[name]}` : 'background:conic-gradient(#f2d21b,#ec5fa7,#2b62d9,#2ea84f,#f2d21b)' });
// The word for a family key, as the server sent it with the spools.
const familyName = (key) => state.spools.find((s) => s.family === key)?.familyLabel || key;

const GROUPS = ['line', 'material', 'vendor', 'family', 'location', 'none'].map((k) => [k, t('group.' + k)]);
const SORTS = ['name', 'low', 'high', 'used', 'new'].map((k) => [k, t('sort.' + k)]);
const select = (opts, value, label, onchange) => {
  const el = h('select', { 'aria-label': label, onchange: (e) => onchange(e.target.value) }, opts.map(([v, text]) => h('option', { value: v }, text)));
  el.value = value;
  return el;
};

export function printerStrip() {
  // With several printers (SpoolCore Pro) the strip shows the one printing, otherwise the main printer.
  const p = printers().find((x) => x.printing) || state.printer;
  if (!p) return null;
  // With several AMS units the strip shows the one printing (otherwise AMS 1) and the external spools.
  const activeGroup = p.slots.find((s) => s.active && s.group !== 'ext')?.group || 'ams1';
  const shown = multiUnit(p) ? p.slots.filter((s) => s.group === activeGroup || s.group === 'ext') : p.slots;
  const label = (s) => {
    const k = innerKey(s.key);
    return k === 'ext' ? t('strip.ext') : k === 'ext2' ? t('strip.ext2') : s.group.startsWith('ht') ? t('strip.ht', { n: k.slice(2) }) : t('strip.slot', { n: slotShort(s.key) });
  };
  const who = multiPrinter() ? printerName(p) + ' · ' : '';
  const cells = shown.map((s, i) => {
    const sp = s.spoolId != null ? spoolById(s.spoolId) : null;
    const rep = s.reported && !s.reported.empty ? s.reported : null;
    const art = sp ? drawSpool(sp) : rep ? drawReported(rep) : h('i', { class: 'hole' });
    const text = sp ? titleOf(sp) : rep ? t('strip.assign') : s.group === 'ext' ? t('strip.free') : t('strip.empty');
    return h('div', { class: 'cell' + (s.active ? ' is-active' : '') + (!sp && rep ? ' is-open' : '') + (i === shown.length - 1 ? ' end' : '') }, art,
      h('div', { class: 't' }, h('b', {}, label(s)), h('span', {}, text)));
  });
  let now;
  if (!p.connected) {
    now = h('div', { class: 'now' }, h('div', { class: 'line1' }, h('span', {}, who + t('strip.printer'))), h('div', { class: 'task muted' }, t('strip.no_report')));
  } else if (p.printing) {
    now = h('div', { class: 'now is-live' },
      h('div', { class: 'line1' }, h('span', {}, who + t(p.status === 'pause' ? 'strip.paused' : 'strip.printing', { progress: pct(p.progress ?? 0) })), p.end ? h('span', {}, t('strip.done_at', { time: clock(p.end) })) : null),
      h('div', { class: 'task' }, p.task || t('print.unnamed')),
      h('div', { class: 'bar', style: `--p:${p.progress ?? 0}` }, h('i')));
  } else {
    const word = t(['finish', 'failed', 'idle', 'offline'].includes(p.status) ? 'strip.' + p.status : 'strip.idle');
    now = h('div', { class: 'now' }, h('div', { class: 'line1' }, h('span', {}, who + word)), h('div', { class: 'task muted' }, p.status === 'finish' && p.task ? p.task : t('printer.model')));
  }
  return h('a', { class: 'strip', href: '#/drucker', 'aria-label': t('strip.open'), style: `--n:${shown.length}` }, cells, now);
}

export function mount(root) {
  const f = { q: '', vendor: '', material: '', family: '', fid: null, archived: false, opened: false, group: localStorage.getItem('fl.group2') || 'line', sort: localStorage.getItem('fl.sort') || 'name', view: localStorage.getItem('fl.view') || 'list' };
  const openStacks = new Set(), closedSecs = new Set(JSON.parse(localStorage.getItem('fl.closed') || '[]'));
  let current = null;
  const sum = h('p', { class: 'sum' });
  const search = h('input', { type: 'search', placeholder: t('stock.search_ph'), 'aria-label': t('stock.search_label'), oninput: (e) => { f.q = e.target.value; wall(); } });
  const vendorSel = h('select', { 'aria-label': t('field.vendor'), onchange: (e) => { f.vendor = e.target.value; wall(); } });
  const groupSel = select(GROUPS, f.group, t('stock.grouping'), (v) => { f.group = v; localStorage.setItem('fl.group2', v); wall(); });
  const sortSel = select(SORTS, f.sort, t('stock.sorting'), (v) => { f.sort = v; localStorage.setItem('fl.sort', v); update(); });
  const viewBtn = (key, label) => h('button', { type: 'button', 'data-view': key, 'aria-pressed': String(f.view === key), onclick: () => {
    f.view = key; localStorage.setItem('fl.view', key);
    for (const b of viewSw.children) b.setAttribute('aria-pressed', String(b.dataset.view === key));
    wall();
  } }, label);
  const viewSw = h('div', { class: 'viewsw', role: 'group', 'aria-label': t('stock.view') }, viewBtn('list', t('stock.view_list')), viewBtn('wall', t('stock.view_wall')));
  const tools = h('div', { class: 'tools wallbar' }, h('div', { class: 'search' }, icon('suche'), search), vendorSel, groupSel, sortSel, viewSw);
  const stripBox = h('div'), filterBox = h('div', { class: 'filters' }), wallBox = h('div', { id: 'wall' });
  const rkBox = h('div', { class: 'rk-slot-box' }), lowBox = h('div'), newBox = h('div', { class: 'side wide-only' }), specBox = h('div', { class: 'spec-box' });
  const heroBox = h('section', { class: 'hero', 'aria-label': t('stock.overview') }, rkBox, h('div', { class: 'side' }, stripBox, lowBox), newBox);
  let rkSig = '', booted = false;
  put(root, topBrand(), h('header', { class: 'pagehead' }, h('div', {}, h('h1', {}, t('nav.stock')), sum)), heroBox, specBox, tools, filterBox, wallBox);

  // Hero: the Reaktor ring, what needs attention next to it, the colour spectrum below as the list's colour filter.
  function hero(st) {
    const stacks = stacksOf(st, { slots: allSlots() });
    const sig = JSON.stringify([stacks.map((x) => [x.fid, Math.round(x.grams), x.spools.length, x.low, x.slots, x.live]), f.fid]);
    if (sig !== rkSig) {
      rkSig = sig;
      rkBox.replaceChildren(buildReaktor({
        stacks, picked: f.fid, boot: !booted,
        onPick: (x) => { f.fid = f.fid === x.fid ? null : x.fid; update(); if (f.fid != null) tools.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
        onVendor: (v) => { f.vendor = f.vendor === v ? '' : v; update(); },
      }));
      booted = true;
    }
    specBox.replaceChildren(buildSpektrum({ stacks, family: f.family, onFamily: (name) => { f.family = name; update(); } }));
    const mini = (sp, meta) => h('a', { class: 'lrow', href: '#/spule/' + sp.id },
      spoolEl(sp, { frac: 1, pct: false }),
      h('span', { class: 'who' }, h('span', { class: 'nm' }, nameOf(sp)), h('span', { class: 'meta' }, meta)),
      h('span', { class: 'meters one' }, h('i', { class: isLow(sp) ? 'low' : '', style: `--f:${fracOf(sp).toFixed(3)}` })),
      h('span', { class: 'g' }, num(sp.remaining) + ' g'));
    const newest = st.slice().sort((a, b) => String(b.registered || '').localeCompare(String(a.registered || '')) || b.id - a.id).slice(0, 6);
    newBox.replaceChildren(h('div', { class: 'attn' }, h('h2', {}, t('sort.new')),
      newest.map((sp) => mini(sp, `#${sp.id} · ${subOf(sp)} · ${whenAdded(sp.registered)}`))));
    const lows = st.filter(isLow).sort((a, b) => a.remaining - b.remaining);
    const open = state.log.reduce((a, e) => a + e.items.filter((it) => !it.applied && it.grams > 0).length, 0);
    lowBox.replaceChildren(h('div', { class: 'attn' },
      h('h2', {}, t('stock.low_title')),
      lows.length ? lows.slice(0, 4).map((sp) => mini(sp, `#${sp.id} · ${subOf(sp)}`))
        : h('p', { class: 'hint' }, t('stock.enough')),
      lows.length > 4 ? h('p', { class: 'hint' }, tx('stock.more', { n: String(lows.length - 4), link: h('button', { class: 'linkbtn', type: 'button', onclick: () => { f.sort = 'low'; sortSel.value = 'low'; localStorage.setItem('fl.sort', 'low'); update(); tools.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, t('stock.show_all')) })) : null,
      open ? h('p', { class: 'hint' }, h('a', { href: '#/drucker' }, tn('stock.open_usage', open))) : null));
  }

  function chips() {
    const all = state.spools.filter((s) => f.archived || !s.archived);
    const count = (key) => { const m = new Map(); for (const s of all) m.set(s[key], (m.get(s[key]) || 0) + 1); return m; };
    const mats = [...count('material')].sort((a, b) => b[1] - a[1]);
    const fams = count('family');
    const chip = (label, pressed, onclick, extra) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(pressed), onclick }, extra, label);
    const row1 = h('div', { class: 'chiprow' }, chip(t('filter.all_materials'), !f.material, () => { f.material = ''; update(); }),
      mats.map(([m, n]) => chip(h('span', {}, m || t('filter.no_material'), ' ', h('span', { class: 'n' }, n)), f.material === m, () => { f.material = f.material === m ? '' : m; update(); })));
    const picked = f.fid != null ? state.spools.find((x) => x.filamentId === f.fid) : null;
    const row2 = h('div', { class: 'chiprow' },
      picked ? chip(h('span', {}, t('filter.only', { name: picked.name }), ' ', h('span', { class: 'n' }, '×')), true, () => { f.fid = null; update(); }, h('i', { class: 'dot', style: `background:#${picked.color || picked.colors?.[0] || '8A93B5'}` })) : null,
      f.family ? chip(h('span', {}, t('filter.colour', { family: familyName(f.family) }), ' ', h('span', { class: 'n' }, '×')), true, () => { f.family = ''; update(); }, familyDot(f.family)) : null,
      state.spools.some(isOpened) ? chip(t('filter.opened'), f.opened, () => { f.opened = !f.opened; update(); }) : null,
      chip(t('sort.new'), f.sort === 'new', () => { f.sort = f.sort === 'new' ? 'name' : 'new'; sortSel.value = f.sort; localStorage.setItem('fl.sort', f.sort); update(); }),
      state.spools.some((s) => s.archived) ? chip(t('filter.archive'), f.archived, () => { f.archived = !f.archived; update(); }) : null);
    filterBox.replaceChildren(row1, row2);
    const vendors = [...count('vendor')].sort((a, b) => a[0].localeCompare(b[0]));
    vendorSel.replaceChildren(h('option', { value: '' }, t('filter.all_vendors')), ...vendors.map(([v, n]) => h('option', { value: v }, `${v || t('vendor.none')} (${n})`)));
    vendorSel.value = vendors.some(([v]) => v === f.vendor) ? f.vendor : (f.vendor = '');
  }

  function card(sp) {
    const tags = [];
    if (sp.slot) tags.push(h('span', { class: 'tag live' }, slotName(sp.slot)));
    if (sp.archived) tags.push(h('span', { class: 'tag' }, t('state.archive')));
    else if (isLow(sp)) tags.push(h('span', { class: 'tag low' }, t('state.low')));
    else if (isOpened(sp)) tags.push(h('span', { class: 'tag plain' }, t('state.opened')));
    return h('a', { class: 'card' + (isLow(sp) ? ' is-low' : ''), href: '#/spule/' + sp.id, 'aria-current': current === sp.id ? 'true' : null, 'data-id': sp.id },
      drawSpool(sp, { label: t('card.left_label', { n: Math.round((sp.remaining / (sp.net || 1)) * 100) }) }),
      h('span', { class: 'no' }, '#' + sp.id),
      h('div', {}, h('div', { class: 'nm' }, nameOf(sp)), h('div', { class: 'vm' }, subOf(sp))),
      h('div', { class: 'rest' }, h('b', {}, num(sp.remaining)), ' g ', h('small', {}, t('card.of', { net: num(sp.net) }))),
      tags.length ? h('div', { class: 'tags' }, tags) : null);
  }

  function wall() {
    const tokens = tokensOf(f.q);
    let list = state.spools.filter((s) => (f.archived || !s.archived) && (!f.material || s.material === f.material) && (!f.vendor || s.vendor === f.vendor) && (!f.family || s.family === f.family) && (f.fid == null || s.filamentId === f.fid) && (!f.opened || isOpened(s))
      && tokens.every((tok) => `${s.vendor} ${s.line || ''} ${s.material} ${s.name} ${s.code || ''} #${s.id} ${s.location} ${s.familyLabel || ''} ${s.comment}`.toLowerCase().includes(tok)));
    const by = {
      name: (a, b) => subOf(a).localeCompare(subOf(b)) || titleOf(a).localeCompare(titleOf(b)) || a.id - b.id,
      low: (a, b) => a.remaining - b.remaining, high: (a, b) => b.remaining - a.remaining,
      used: (a, b) => String(b.lastUsed || '').localeCompare(String(a.lastUsed || '')),
      new: (a, b) => String(b.registered || '').localeCompare(String(a.registered || '')) || b.id - a.id,
    }[f.sort];
    list = list.sort(by);
    if (!list.length) {
      wallBox.replaceChildren(h('p', { class: 'hint' }, tx('stock.no_match', { link: h('button', { class: 'linkbtn', onclick: () => { Object.assign(f, { q: '', vendor: '', material: '', family: '', fid: null, opened: false }); search.value = ''; update(); } }, t('stock.reset')) })));
      return;
    }
    // sections
    const NONE = { line: t('vendor.none'), material: t('filter.no_material'), vendor: t('vendor.none'), location: t('filter.no_location') };
    // "Recently added" is one flat run over everything: no sections, no stacking, newest first.
    const flat = f.sort === 'new' || f.fid != null;
    // Sections are keyed by their heading. A colour section is headed by the family's word and sorted by its key.
    const secOf = (s) => (f.fid != null ? t('stock.sec_picked') : flat ? t('sort.new') : f.group === 'none' ? t('stock.sec_all') : f.group === 'line' ? [s.vendor || NONE.line, s.line || s.material].filter(Boolean).join(' · ')
      : f.group === 'family' ? s.familyLabel || s.family : s[f.group] || NONE[f.group]);
    const groups = new Map();
    for (const s of list) { const k = secOf(s); (groups.get(k) || groups.set(k, []).get(k)).push(s); }
    const famOrder = (k) => FAMILY_ORDER.indexOf(groups.get(k)[0].family);
    const keys = [...groups.keys()].sort((a, b) => (f.group === 'family' && !flat ? famOrder(a) - famOrder(b)
      : f.group === 'material' ? groups.get(b).length - groups.get(a).length || a.localeCompare(b) : a.localeCompare(b, lang)));
    const headText = (g) => `${tn('n.spools', g.length)} · ${kg(g.reduce((a, s) => a + s.remaining, 0))}`;

    if (f.view === 'wall') {
      wallBox.replaceChildren(...keys.map((k) => h('section', { class: 'shelf' },
        f.group === 'none' && !flat ? null : h('div', { class: 'shelf-head' }, h('h2', {}, k), h('span', {}, headText(groups.get(k)))),
        h('div', { class: 'wall' }, groups.get(k).map(card)))));
      return;
    }

    // list: one row per filament, identical spools stacked into it
    const meter = (sp) => h('i', { class: isLow(sp) ? 'low' : '', style: `--f:${fracOf(sp).toFixed(3)}` });
    const tagsOf = (sps) => [
      ...sps.filter((x) => x.slot).map((x) => h('span', { class: 'tag live' }, slotName(x.slot))),
      sps.some(isLow) ? h('span', { class: 'tag low' }, t('state.scarce')) : null,
      sps.every((x) => x.archived) ? h('span', { class: 'tag' }, t('state.archive')) : null,
    ];
    const places = (sps) => [...new Set(sps.map((x) => x.location).filter(Boolean))].join(', ');
    const childRow = (sp) => h('a', { class: 'lrow child', href: '#/spule/' + sp.id, 'data-id': sp.id, 'aria-current': current === sp.id ? 'true' : null },
      h('span', { class: 'no' }, '#' + sp.id),
      h('span', { class: 'meta' }, isOpened(sp) ? t('state.opened') : t('state.full'), sp.location ? ' · ' + sp.location : '', tagsOf([sp])),
      h('span', { class: 'meters one' }, meter(sp)),
      h('span', { class: 'g' }, num(sp.remaining) + ' g', h('small', {}, pct(Math.round(fracOf(sp) * 100)))));
    const stackRow = (sps) => {
      const first = sps[0], n = sps.length, opened = sps.filter(isOpened).length;
      const total = sps.reduce((a, x) => a + x.remaining, 0);
      const inner = [
        spoolEl(first, { frac: 1, pct: false }),
        h('span', { class: 'who' },
          h('span', { class: 'nm' }, nameOf(first)),
          h('span', { class: 'meta' },
            h('span', {}, [n > 1 ? tn('n.spools', n) : '#' + first.id, opened ? (n > 1 ? t('n.opened', { n: opened }) : t('state.opened')) : null, f.group === 'line' && !flat ? null : subOf(first), f.sort === 'new' ? whenAdded(first.registered) : null, places(sps) || null].filter(Boolean).join(' · ')),
            tagsOf(sps))),
        h('span', { class: 'meters' + (n === 1 ? ' one' : '') }, sps.slice(0, 6).map(meter), n > 6 ? h('small', {}, '+' + (n - 6)) : null),
        h('span', { class: 'g' }, num(total) + ' g', n === 1 ? h('small', {}, pct(Math.round(fracOf(first) * 100))) : null),
      ];
      if (n === 1) return h('a', { class: 'lrow', href: '#/spule/' + first.id, 'data-id': first.id, 'aria-current': current === first.id ? 'true' : null }, inner);
      const key = String(first.filamentId);
      const isOpen = openStacks.has(key) || sps.some((x) => x.id === current);
      const kids = h('div', { class: 'kids', hidden: !isOpen }, sps.map(childRow));
      const btn = h('button', { class: 'lrow stack', type: 'button', 'aria-expanded': String(isOpen), onclick: () => {
        const now = kids.hidden; kids.hidden = !now; btn.setAttribute('aria-expanded', String(now));
        if (now) openStacks.add(key); else openStacks.delete(key);
      } }, inner);
      return [btn, kids];
    };
    const stacksOf = (g) => { if (flat) return g.map((s) => [s]); const m = new Map(); for (const s of g) (m.get(s.filamentId) || m.set(s.filamentId, []).get(s.filamentId)).push(s); return [...m.values()]; };
    wallBox.replaceChildren(h('div', { class: 'sheet' + (flat ? ' flat' : '') }, keys.map((k) => {
      const g = groups.get(k), shut = closedSecs.has(k);
      const body = h('div', { class: 'sec-body', hidden: shut }, stacksOf(g).map(stackRow));
      const head = h('button', { class: 'sec-head', type: 'button', 'aria-expanded': String(!shut), onclick: () => {
        const close = !body.hidden; body.hidden = close; head.setAttribute('aria-expanded', String(!close));
        if (close) closedSecs.add(k); else closedSecs.delete(k);
        localStorage.setItem('fl.closed', JSON.stringify([...closedSecs]));
      } }, h('h2', {}, k),
        h('span', { class: 'pal' }, stacksOf(g).slice(0, 14).map((sps) => h('i', { style: `background:#${sps[0].color || sps[0].colors?.[0] || '8A93B5'}` }))),
        h('span', { class: 'cnt' }, headText(g)));
      return h('section', { class: 'sec' }, f.group === 'none' && !flat ? null : head, body);
    })));
  }

  function emptyState() {
    const reported = allSlots().filter((s) => s.reported && !s.reported.empty).length;
    const c = state.catalog;
    wallBox.replaceChildren(h('div', { class: 'empty-state' },
      h('h2', {}, t('stock.none_title')),
      h('p', {}, c?.count ? t('stock.none_text_cat', { count: num(c.count), vendors: c.vendors }) : t('stock.none_text')),
      reported ? h('p', {}, tn('stock.none_reported', reported)) : null,
      h('div', { class: 'actions' }, h('a', { class: 'btn primary', href: '#/neu' }, t('stock.none_add')),
        reported ? h('a', { class: 'btn', href: '#/drucker' }, t('stock.none_printer')) : null,
        h('a', { class: 'btn', href: '#/leerspulen' }, t('stock.none_empties')))));
  }

  function update() {
    if (!state.loaded) {
      sum.textContent = t('stock.loading');
      rkBox.replaceChildren(h('div', { class: 'skel', style: 'aspect-ratio:620/448;max-width:640px;margin:0 auto' }));
      stripBox.replaceChildren(h('div', { class: 'skel s-strip' }));
      wallBox.replaceChildren(h('div', { class: 'sheet' }, Array.from({ length: 3 }, () => h('div', { class: 'skel', style: 'height:220px;margin-bottom:26px' }))));
      return;
    }
    const strip = printerStrip();
    stripBox.replaceChildren(...(strip ? [strip] : []));
    const st = stock();
    const none = state.spools.length === 0;
    tools.hidden = none; filterBox.hidden = none; specBox.hidden = none; rkBox.hidden = none; lowBox.hidden = none; newBox.hidden = none;
    heroBox.classList.toggle('solo', none);
    if (none) { sum.textContent = ''; emptyState(); return; }
    hero(st);
    const total = st.reduce((a, s) => a + s.remaining, 0), low = st.filter(isLow).length;
    const vendors = new Set(st.map((s) => s.vendor)).size;
    const value = st.reduce((a, s) => a + (s.price ? (s.price * s.remaining) / (s.net || 1) : 0), 0);
    sum.replaceChildren(...txn('stock.sum', vendors, { spools: h('b', {}, tn('n.spools', st.length)), weight: h('b', {}, kg(total)) }),
      low ? ' ' + tn('stock.sum_low', low) : '', value > 0 ? ' ' + t('value.rest', { value: eur(value) }) : '');
    chips();
    wall();
  }

  update();
  return {
    update,
    route(r) {
      current = r.name === 'spule' ? Number(r.arg) : null;
      for (const el of wallBox.querySelectorAll('[data-id]')) { if (Number(el.dataset.id) === current) el.setAttribute('aria-current', 'true'); else el.removeAttribute('aria-current'); }
    },
  };
}
