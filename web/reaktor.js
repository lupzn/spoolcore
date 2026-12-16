// Reaktor: the whole stock as one HUD ring, and the colour spectrum that filters the list by colour.
import { h, frag, num, kg, esc, put } from './ui.js';
import { isLow, isOpened, subOf } from './core.js';
import { t, tn } from './i18n.js';

const C = 200, R = 150, W = 34; // ring centre, mid radius, thickness (SVG units)
// Colour families are language-neutral keys from the server; the word for one comes with every spool (familyLabel).
const SPECTRUM = ['black', 'grey', 'white', 'brown', 'red', 'orange', 'yellow', 'green', 'turquoise', 'blue', 'purple', 'pink', 'multi', 'none'];

const rgbOf = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
function hueLight(hex) {
  const [r, g, b] = rgbOf(hex), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let hu = 0;
  if (d) { hu = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hu = (hu * 60 + 360) % 360; }
  return [hu, (mx + mn) / 2];
}
const lum = (hex) => { const [r, g, b] = rgbOf(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const colorOf = (sp) => sp.color || sp.colors?.[0] || '8A93B5';

// One entry per filament: identical spools stacked.
export function stacksOf(spools, printer) {
  const m = new Map();
  const active = new Set((printer?.slots || []).filter((s) => s.active).map((s) => s.spoolId));
  for (const sp of spools) {
    let st = m.get(sp.filamentId);
    if (!st) m.set(sp.filamentId, (st = { fid: sp.filamentId, first: sp, spools: [], grams: 0, net: 0, opened: 0, low: false, slots: [], live: false }));
    st.spools.push(sp);
    st.grams += sp.remaining; st.net += sp.net || 0;
    if (isOpened(sp)) st.opened++;
    if (isLow(sp)) st.low = true;
    if (sp.slot) st.slots.push(sp.slot);
    if (active.has(sp.id)) st.live = true;
  }
  return [...m.values()];
}

const polar = (r, deg) => { const t = ((deg - 90) * Math.PI) / 180; return [C + r * Math.cos(t), C + r * Math.sin(t)]; };
const arc = (r, start, len, cls, extra = '') =>
  `<circle class="${cls}" cx="${C}" cy="${C}" r="${r}" fill="none" pathLength="360" stroke-dasharray="${len.toFixed(3)} ${(360 - len).toFixed(3)}" stroke-dashoffset="${(-start).toFixed(3)}" ${extra}/>`;

export function buildReaktor({ stacks, picked, boot, onPick, onVendor }) {
  const total = stacks.reduce((a, s) => a + s.grams, 0) || 1;
  const count = stacks.reduce((a, s) => a + s.spools.length, 0);
  // vendors around the ring, biggest first; inside a vendor by product line, then amount
  const byVendor = new Map();
  for (const s of stacks) (byVendor.get(s.first.vendor) || byVendor.set(s.first.vendor, []).get(s.first.vendor)).push(s);
  const groups = [...byVendor.entries()].map(([vendor, list]) => ({
    vendor, grams: list.reduce((a, s) => a + s.grams, 0), n: list.reduce((a, s) => a + s.spools.length, 0),
    list: list.sort((a, b) => (a.first.line || a.first.material).localeCompare(b.first.line || b.first.material) || b.grams - a.grams),
  })).sort((a, b) => b.grams - a.grams);
  const gapG = groups.length > 1 ? 2.6 : 0, gapS = 0.45;
  const avail = 360 - gapG * groups.length;
  const order = [];
  let segs = '', edges = '', marks = '', garcs = '', labels = '', a = gapG / 2, lastLabel = -99;
  for (const g of groups) {
    const g0 = a;
    for (const s of g.list) {
      const len = Math.max(0.5, (s.grams / total) * avail), vis = Math.max(0.3, len - gapS), i = order.push(s) - 1;
      const col = colorOf(s.first);
      segs += arc(R, a, vis, 'seg', `data-i="${i}" stroke="#${col}" stroke-width="${W}"`);
      if (lum(col) < 0.1) edges += arc(R + W / 2, a, vis, 'rk-edge') + arc(R - W / 2, a, vis, 'rk-edge');
      if (s.slots.length) marks += arc(R - W / 2 - 6, a, vis, 'rk-slot' + (s.live ? ' live' : ''));
      if (s.low) { const [x, y] = polar(R + W / 2 + 7, a + vis / 2); marks += `<circle class="rk-low" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.8"/>`; }
      a += len;
    }
    const glen = a - g0 - gapS;
    garcs += arc(R + W / 2 + 14, g0, glen, 'rk-garc', `data-v="${esc(g.vendor)}"`);
    const mid = g0 + glen / 2;
    if (g.grams / total >= 0.03 && mid - lastLabel > 13) {
      lastLabel = mid;
      const [x1, y1] = polar(R + W / 2 + 16, mid), [x2, y2] = polar(R + W / 2 + 32, mid), [x, y] = polar(R + W / 2 + 38, mid);
      const cos = Math.cos(((mid - 90) * Math.PI) / 180);
      const anchor = cos > 0.25 ? 'start' : cos < -0.25 ? 'end' : 'middle';
      const dy = y < C - 60 ? -14 : y > C + 60 ? 12 : -2; // grow away from the ring
      const minor = g.grams / total < 0.12 ? ' minor' : '';
      labels += `<line class="rk-lead${minor}" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>
        <g class="rk-label${minor}" data-v="${esc(g.vendor)}" text-anchor="${anchor}"><text x="${x.toFixed(1)}" y="${(y + dy).toFixed(1)}" class="rk-ln">${esc(g.vendor || t('vendor.none'))}</text>
        <text x="${x.toFixed(1)}" y="${(y + dy + 15).toFixed(1)}" class="rk-ls">${esc(kg(g.grams))} · ${esc(tn('n.spools', g.n))}</text></g>`;
    }
    a += gapG;
  }
  const ticks = [0, 90, 180, 270].map((d) => { const [x1, y1] = polar(96, d), [x2, y2] = polar(106, d); return `<line class="rk-cross" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`; }).join('');

  const svg = frag(`<svg class="rk-svg${boot ? ' boot' : ''}${picked != null ? ' has-pick' : ''}" viewBox="-110 -24 620 448" aria-hidden="true">
    <defs>
      <filter id="rk-glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="9"/></filter>
      <mask id="rk-boot" maskUnits="userSpaceOnUse" x="-40" y="-40" width="480" height="480"><circle class="rk-sweep" cx="${C}" cy="${C}" r="${R}" fill="none" stroke="#fff" stroke-width="${W + 60}" pathLength="360" stroke-dasharray="360" transform="rotate(-90 ${C} ${C})"/></mask>
    </defs>
    <circle class="rk-pulse" cx="${C}" cy="${C}" r="108"/>
    <circle class="rk-ticks" cx="${C}" cy="${C}" r="${R + W / 2 + 22}" fill="none" pathLength="360" stroke-dasharray="0.5 2.5"/>
    <circle class="rk-inner" cx="${C}" cy="${C}" r="118" fill="none" pathLength="360" stroke-dasharray="9 5"/>
    <circle class="rk-hair" cx="${C}" cy="${C}" r="108" fill="none"/>
    ${ticks}
    <g transform="rotate(-90 ${C} ${C})"${boot ? ' mask="url(#rk-boot)"' : ''} class="rk-ring">
      <use href="#rk-segs" filter="url(#rk-glow)" class="rk-glowlayer"/>
      <circle class="rk-track" cx="${C}" cy="${C}" r="${R}" fill="none" stroke-width="${W}"/>
      <g id="rk-segs">${segs}</g>
      ${edges}${marks}${garcs}
    </g>
    ${labels}
  </svg>`);

  const core = h('div', { class: 'rk-core' });
  const idle = () => {
    const sel = picked != null ? order.find((s) => s.fid === picked) : null;
    if (sel) { show(sel, true); return; }
    core.replaceChildren(h('b', { class: 'rk-num' }, num(Math.round(total / 100) / 10)), h('span', { class: 'rk-unit' }, t('reactor.unit')),
      h('span', { class: 'rk-sub' }, `${tn('n.spools', count)} · ${tn('reactor.kinds', order.length)}`));
  };
  function show(s, pinned) {
    const f = s.first, n = s.spools.length, col = colorOf(f);
    put(core,
      h('i', { class: 'rk-dot', style: `background:#${col}` }),
      h('b', { class: 'rk-name' }, f.name || t('spool.unnamed'), f.code ? h('span', { class: 'code' }, f.code) : null),
      h('span', { class: 'rk-sub' }, subOf(f)),
      h('span', { class: 'rk-g' }, num(Math.round(s.grams)) + ' g'),
      h('span', { class: 'rk-sub' }, [n === 1 ? '#' + f.id : tn('n.spools', n), s.opened ? (n === 1 ? t('state.opened') : t('n.opened', { n: s.opened })) : t('state.full'), s.low ? t('state.scarce') : null].filter(Boolean).join(' · ')),
      pinned ? h('span', { class: 'rk-hint' }, t('reactor.filter_on')) : null);
  }
  let hot = null, rest = 0;
  const setHot = (el) => {
    clearTimeout(rest);
    if (hot === el) return;
    hot?.classList.remove('hot');
    hot = el;
    if (el) { el.classList.add('hot'); show(order[Number(el.dataset.i)], false); } else idle();
  };
  svg.addEventListener('pointerover', (e) => { const t = e.target.closest?.('.seg'); if (t) setHot(t); });
  // A finger dragged along the ring goes through the segments like the mouse does. Touch events stay with the
  // element the finger started on and Chrome ignores touch-action on shapes inside an SVG, so the ring asks which
  // segment lies under the finger on every move and holds the page still itself. A touch that starts anywhere
  // else scrolls the page as usual.
  let scrub = false;
  svg.addEventListener('touchstart', (e) => { scrub = e.touches.length === 1 && !!e.target.closest?.('.seg, .rk-track'); }, { passive: true });
  svg.addEventListener('touchmove', (e) => {
    if (!scrub || !e.cancelable) return;
    e.preventDefault();
    const p = e.touches[0], el = document.elementFromPoint(p.clientX, p.clientY)?.closest?.('.seg');
    if (el && svg.contains(el)) setHot(el);
  }, { passive: false });
  // The mouse leaving resets at once; after a finger lifts, the segment stays readable for a moment.
  svg.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' || !hot) { setHot(null); return; }
    clearTimeout(rest);
    rest = setTimeout(() => setHot(null), 4000);
  });
  svg.addEventListener('click', (e) => {
    const seg = e.target.closest?.('.seg');
    if (seg) { onPick(order[Number(seg.dataset.i)]); return; }
    const v = e.target.closest?.('[data-v]');
    if (v && onVendor) onVendor(v.dataset.v);
  });
  if (picked != null) for (const el of svg.querySelectorAll('.seg')) if (order[Number(el.dataset.i)].fid === picked) el.classList.add('pick');
  idle();

  if (boot) {
    // the ring sweeps in once, the counter runs up with it
    const numEl = core.querySelector('.rk-num'), target = Math.round(total / 100) / 10;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const done = () => svg.querySelector('.rk-ring')?.removeAttribute('mask');
    if (still) done();
    else {
      const t0 = performance.now(), dur = 1300;
      const step = (t) => {
        const p = Math.min(1, (t - t0) / dur), e = 1 - (1 - p) ** 3;
        if (numEl?.isConnected) numEl.textContent = num(Math.round(target * e * 10) / 10);
        if (p < 1) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
      setTimeout(done, dur + 400);
    }
  }
  const lowN = order.filter((s) => s.low).length, slotN = order.filter((s) => s.slots.length).length;
  return h('div', { class: 'reaktor' },
    h('div', { class: 'rk-stage' }, h('span', { class: 'rk-holo', 'aria-hidden': 'true' }), svg, core),
    h('p', { class: 'sr-only' }, t('reactor.sr', { weight: kg(total), spools: tn('reactor.sr_spools', count), kinds: tn('reactor.kinds', order.length), list: groups.map((g) => `${g.vendor} ${kg(g.grams)}`).join(', ') })),
    h('p', { class: 'rk-legend' },
      h('span', {}, h('i', { class: 'lg lg-seg' }), t('reactor.legend_seg')),
      slotN ? h('span', {}, h('i', { class: 'lg lg-slot' }), t('reactor.legend_slot')) : null,
      lowN ? h('span', {}, h('i', { class: 'lg lg-low' }), t('state.low')) : null));
}

// Colour spectrum: every filament as a dot, clustered by colour family. A cluster filters the list.
export function buildSpektrum({ stacks, family, onFamily }) {
  const fams = new Map();
  for (const s of stacks) { const k = s.first.family || 'none'; (fams.get(k) || fams.set(k, []).get(k)).push(s); }
  const keys = [...fams.keys()].sort((a, b) => SPECTRUM.indexOf(a) - SPECTRUM.indexOf(b));
  const max = Math.max(...stacks.map((s) => s.grams), 1);
  return h('div', { class: 'spektrum' + (family ? ' has-pick' : ''), role: 'group', 'aria-label': t('spectrum.label') }, keys.map((name) => {
    const list = fams.get(name).sort((a, b) => { const [h1, l1] = hueLight(colorOf(a.first)), [h2, l2] = hueLight(colorOf(b.first)); return name === 'black' || name === 'grey' || name === 'white' ? l1 - l2 : h1 - h2 || l1 - l2; });
    const grams = list.reduce((a, s) => a + s.grams, 0);
    const label = list[0].first.familyLabel || name;
    return h('button', { class: 'fam', type: 'button', 'aria-pressed': String(family === name), title: t('spectrum.title', { family: label, kinds: tn('n.kinds', list.length), weight: kg(grams) }), onclick: () => onFamily(family === name ? '' : name) },
      h('span', { class: 'dots' }, list.map((s) => {
        const d = Math.round(13 + Math.sqrt(s.grams / max) * 25), f = s.first;
        const bg = f.colors?.length > 1 ? `conic-gradient(${f.colors.map((c) => '#' + c).join(',')},#${f.colors[0]})` : '#' + colorOf(f);
        return h('i', { style: `width:${d}px;height:${d}px;background:${bg}` });
      })),
      h('span', { class: 'fl' }, label, h('small', {}, kg(grams))));
  }));
}
