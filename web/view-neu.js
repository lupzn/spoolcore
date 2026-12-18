// Spule anlegen: pick a filament from the catalogue (or define one), then describe the spool.
import { h, icon, gr, num, dec, parseNum, parseWeight, decWeight, wUnit, moneySymbol, api, toast, busy, spoolEl, setFill, put } from './ui.js';
import { state, stock, refreshSpools, refreshPrinter, topBrand, emptySelect, slotName, slotKeys, slotView, nameOf, isOpened, onChange } from './core.js';
import { t, tn, tx, txn, hasText } from './i18n.js';
import { familyDot } from './view-lager.js';

const MATERIALS = ['PLA', 'PLA+', 'PETG', 'ABS', 'ASA', 'TPU', 'PA', 'PC', 'PVA', 'HIPS'];
// Finish, pattern and spool type come from the catalogue as English keys; unknown ones are shown as they are.
const word = (group, value) => (hasText(`${group}.${value}`) ? t(`${group}.${value}`) : value);
const PAGE = 60;

export function mount(root, route) {
  const slot = route.q.get('slot') || '';
  const tag = route.q.get('tag') || ''; // chip read by the Android app, linked to the new spool
  const f = { q: '', vendor: route.q.get('vendor') || '', material: route.q.get('material') || '', family: '', near: route.q.get('near') || '', limit: PAGE };
  let seq = 0, timer = null, lastMade = null;

  // ---------- step 1: catalogue ----------
  function pick() {
    const rep = slot ? slotView(slot)?.reported : null;
    const sum = h('p', { class: 'sum' });
    const search = h('input', { type: 'search', value: f.q, placeholder: t('cat.search_ph'), 'aria-label': t('cat.search_label') });
    const vendorSel = h('select', { 'aria-label': t('field.vendor') });
    const matSel = h('select', { 'aria-label': t('field.material') });
    const famRow = h('div', { class: 'chiprow' });
    const grid = h('div', { class: 'cat-grid', 'aria-live': 'polite' });
    const foot = h('div', { class: 'cat-foot' });
    const reload = (reset = true) => { if (reset) f.limit = PAGE; clearTimeout(timer); timer = setTimeout(load, 160); };
    search.addEventListener('input', () => { f.q = search.value; reload(); });
    vendorSel.addEventListener('change', () => { f.vendor = vendorSel.value; reload(); });
    matSel.addEventListener('change', () => { f.material = matSel.value; reload(); });

    async function load() {
      const my = ++seq;
      const qs = new URLSearchParams({ q: f.q, vendor: f.vendor, material: f.material, family: f.family, near: f.near, limit: f.limit });
      let d;
      try { d = await api('GET', '/api/catalog?' + qs); } catch (e) { if (my === seq) grid.replaceChildren(h('p', { class: 'err' }, e.message)); return; }
      if (my !== seq) return;
      const fill = (sel, all, list, value) => {
        sel.replaceChildren(h('option', { value: '' }, all), ...list.map((x) => h('option', { value: x.name }, `${x.name} (${num(x.count)})`)));
        sel.value = list.some((x) => x.name === value) ? value : '';
      };
      // Vendors already on the shelf first, then everyone by name.
      const mine = new Set(state.spools.map((s) => s.vendor));
      const opt = (x) => h('option', { value: x.name }, `${x.name} (${num(x.count)})`);
      const own = d.facets.vendors.filter((x) => mine.has(x.name));
      vendorSel.replaceChildren(h('option', { value: '' }, t('filter.all_vendors')),
        ...(own.length ? [h('optgroup', { label: t('cat.in_stock') }, own.map(opt))] : []),
        h('optgroup', { label: t('cat.all_az') }, d.facets.vendors.map(opt)));
      vendorSel.value = d.facets.vendors.some((x) => x.name === f.vendor) ? f.vendor : '';
      fill(matSel, t('filter.all_materials'), d.facets.materials, f.material);
      // Colour families: the key filters, the label is what the chip says.
      famRow.replaceChildren(...d.facets.families.filter((x) => x.name !== 'none').map((x) =>
        h('button', { class: 'chip', type: 'button', 'aria-pressed': String(f.family === x.name), onclick: () => { f.family = f.family === x.name ? '' : x.name; reload(); } }, familyDot(x.name), x.label || x.name)));
      if (!d.meta.count) {
        grid.replaceChildren(h('p', { class: 'hint' }, t('cat.first_load')));
        setTimeout(load, 2500);
        return;
      }
      sum.textContent = t('cat.sum', { kinds: num(d.meta.groups), vendors: d.meta.vendors });
      grid.replaceChildren(...d.items.map((g) => h('button', { class: 'swatch', type: 'button', onclick: () => form(g) },
        spoolEl(g, { frac: 1, pct: false }), h('span', {}, h('b', {}, nameOf(g)), h('span', {}, `${g.vendor} · ${g.line || g.material}`),
          g.nameEn && g.nameEn.toLowerCase() !== g.name.toLowerCase() ? h('span', { class: 'orig', title: t('cat.label_name') }, g.nameEn) : null))));
      if (!d.items.length) grid.replaceChildren(h('p', { class: 'hint' }, t('cat.none')));
      put(foot,
        h('span', {}, d.total > d.items.length ? t('cat.hits_some', { shown: num(d.items.length), total: num(d.total) }) : tn('cat.hits', d.total, { n: num(d.total) })),
        d.total > d.items.length ? h('button', { class: 'btn small', type: 'button', onclick: () => { f.limit += PAGE * 2; reload(false); } }, t('cat.more')) : null,
        h('button', { class: 'linkbtn', type: 'button', onclick: () => form({ custom: true, vendor: f.vendor, material: f.material || 'PLA', name: '', color: f.near || 'D4A544', variants: [{ weight: 1000, spoolWeight: null }], diameter: 1.75 }) }, t('cat.custom')));
    }

    put(root, topBrand(),
      h('header', { class: 'pagehead' }, h('div', {}, h('h1', {}, t('nav.add')), sum)),
      lastMade ? h('div', { class: 'notice gold', style: 'margin-bottom:16px' }, icon('check'), h('span', {}, tx('new.made', { text: lastMade.text, link: h('a', { href: '#/spule/' + lastMade.id }, t('new.view')) }))) : null,
      rep && !rep.empty ? h('div', { class: 'notice', style: 'margin-bottom:16px' }, icon('chip'),
        h('span', {}, tx(rep.color ? 'new.for_slot_color' : 'new.for_slot', { slot: slotName(slot), what: String(rep.name || rep.type), dot: rep.color ? h('i', { class: 'dot', style: `display:inline-block;vertical-align:-1px;background:#${rep.color}` }) : null }))) : null,
      h('div', { class: 'cat-tools' }, h('div', { class: 'search' }, icon('suche'), search), vendorSel, matSel),
      h('div', { class: 'filters' }, famRow), grid, foot,
      h('details', { class: 'more', style: 'margin-top:28px;max-width:760px' },
        h('summary', {}, t('new.bambuman_title')),
        h('div', { class: 'inner' },
          h('p', {}, t('new.bambuman_text')),
          h('ol', { style: 'margin:0;padding-left:20px;display:grid;gap:6px' },
            h('li', {}, tx('new.bambuman_1', { link: h('a', { href: 'https://play.google.com/store/apps/details?id=com.noismaster.bambuman', target: '_blank', rel: 'noopener' }, t('new.bambuman_link')) })),
            h('li', {}, tx('new.bambuman_2', { url: h('b', { class: 'num', style: 'font-size:.9rem' }, `http://${location.hostname}:7912`) })),
            h('li', {}, t('new.bambuman_3'))),
          h('p', { class: 'hint' }, t('new.bambuman_after')))));
    load();
    if (matchMedia('(min-width: 1024px)').matches) search.focus();
  }

  // ---------- step 2: the spool ----------
  function form(g) {
    const custom = !!g.custom;
    let variant = g.variants[0];
    const model = { color: g.color, colors: g.colors, colorDir: g.colorDir, translucent: g.translucent };
    const art = spoolEl(model, { frac: 1, label: t('new.preview') });
    const artBox = h('div', {}, art);
    const redraw = (frac) => { const n = spoolEl(model, { frac, label: t('new.preview') }); artBox.replaceChildren(n); return n; };
    let artEl = art;

    // custom filament fields
    const cVendor = h('input', { type: 'text', value: g.vendor || '', list: 'dl-vendor', placeholder: t('new.vendor_ph') });
    const cName = h('input', { type: 'text', value: g.name || '', placeholder: t('new.name_ph'), required: true });
    const cMat = h('input', { type: 'text', value: g.material || 'PLA', list: 'dl-mat', required: true });
    const cCol = h('input', { type: 'color', value: '#' + (g.color || 'D4A544'), 'aria-label': t('field.color') });
    const cCol2 = h('input', { type: 'color', value: '#FFFFFF', 'aria-label': t('field.color2'), hidden: true });
    const cTwo = h('input', { type: 'checkbox' });
    const recolor = () => {
      model.color = cCol.value.slice(1).toUpperCase();
      model.colors = cTwo.checked ? [model.color, cCol2.value.slice(1).toUpperCase()] : null;
      model.colorDir = 'coaxial';
      artEl = redraw(fracNow());
    };
    cCol.addEventListener('input', recolor); cCol2.addEventListener('input', recolor);
    cTwo.addEventListener('change', () => { cCol2.hidden = !cTwo.checked; recolor(); });

    // spool fields
    const net = h('input', { type: 'text', inputmode: 'decimal', value: decWeight(variant.weight), 'aria-label': t('new.net_label') });
    const varSel = g.variants.length > 1 ? h('select', { 'aria-label': t('new.pack'), onchange: (e) => { variant = g.variants[Number(e.target.value)]; net.value = String(variant.weight); rebuildEmpty(); sync(); } },
      g.variants.map((v, i) => h('option', { value: i }, `${gr(v.weight)}${v.spoolType ? ' · ' + word('spooltype', v.spoolType) : ''}`))) : null;
    let es;
    const esBox = h('div');
    const rebuildEmpty = () => {
      es = emptySelect({ fallback: variant.spoolWeight, fallbackLabel: g.vendor ? t('empty.original_of', { vendor: g.vendor }) : t('empty.default_db') });
      es.sel.addEventListener('change', sync); es.custom.addEventListener('input', sync);
      esBox.replaceChildren(es.el);
    };
    const gross = h('input', { type: 'text', inputmode: 'decimal', placeholder: t('ph.scale'), 'aria-label': t('a11y.gross') });
    const rest = h('input', { type: 'text', inputmode: 'decimal', placeholder: t('new.rest_ph'), 'aria-label': t('new.rest_label') });
    const calc = h('p', { class: 'calc' });
    const count = h('input', { type: 'text', inputmode: 'numeric', value: '1', 'aria-label': t('new.count') });
    const step = (d) => { count.value = String(Math.max(1, Math.min(50, (parseInt(count.value, 10) || 1) + d))); sync(); };
    const stepper = h('div', { class: 'stepper' }, h('button', { type: 'button', 'aria-label': t('new.one_less'), onclick: () => step(-1) }, '−'), count, h('button', { type: 'button', 'aria-label': t('new.one_more'), onclick: () => step(1) }, '+'));
    const radio = (value, title, text, extra) => h('label', {}, h('input', { type: 'radio', name: 'zustand', value, checked: value === 'neu', onchange: sync }), h('span', { style: 'flex:1;display:grid;gap:8px' }, h('span', {}, h('b', {}, title), h('small', {}, text)), extra));
    const grossWrap = h('div', { class: 'unit', 'data-unit': wUnit, hidden: true }, gross);
    const restWrap = h('div', { class: 'unit', 'data-unit': wUnit, hidden: true }, rest);
    const countRow = h('div', { class: 'field' }, h('span', {}, t('new.count_same')), stepper);
    const loc = h('input', { type: 'text', list: 'dl-loc2', placeholder: t('ph.location') });
    const price = h('input', { type: 'text', inputmode: 'decimal', placeholder: t('new.price_ph') });
    const lot = h('input', { type: 'text', placeholder: t('new.lot_ph'), autocomplete: 'off' });
    const slotSel = h('select', { 'aria-label': t('new.slot_label') }, h('option', { value: '' }, t('new.slot_none')), slotKeys().map((k) => h('option', { value: k }, slotName(k))));
    slotSel.value = slot;
    const submit = h('button', { class: 'btn primary', type: 'submit' }, tn('new.submit', 1));
    const mode = () => formEl.querySelector('input[name=zustand]:checked').value;
    const fracNow = () => {
      const n = parseWeight(net.value) || variant.weight || 1000;
      if (mode() === 'wiegen') { const gr0 = parseWeight(gross.value), ew = es.weight(); return gr0 != null && ew != null ? Math.max(0, gr0 - ew) / n : 1; }
      if (mode() === 'rest') { const r = parseWeight(rest.value); return r != null ? r / n : 1; }
      return 1;
    };
    function sync() {
      const m = mode();
      grossWrap.hidden = m !== 'wiegen'; restWrap.hidden = m !== 'rest'; countRow.hidden = m !== 'neu';
      const c = m === 'neu' ? parseInt(count.value, 10) || 1 : 1;
      submit.textContent = tn('new.submit', c);
      calc.classList.remove('warn'); calc.textContent = '';
      if (m === 'wiegen') {
        const gr0 = parseWeight(gross.value), ew = es.weight(), n = parseWeight(net.value) || variant.weight;
        if (ew == null) { calc.textContent = t('new.calc_no_empty'); calc.classList.add('warn'); }
        else if (gr0 != null) {
          const r = gr0 - ew;
          if (r < 0) { calc.textContent = t('calc.too_light', { empty: gr(ew) }); calc.classList.add('warn'); }
          else { calc.replaceChildren(...tx('calc.line', { gross: gr(gr0), empty: gr(ew), rest: h('b', {}, t('calc.rest', { rest: gr(r) })) })); if (r > n * 1.08) { calc.append(' ' + t('calc.too_much')); calc.classList.add('warn'); } }
        }
      }
      setFill(artEl, fracNow());
    }
    for (const el of [net, gross, rest, count]) el.addEventListener('input', sync);

    const formEl = h('form', { class: 'form panel page-narrow', novalidate: true, onsubmit: (e) => {
      e.preventDefault();
      const m = mode();
      const body = { net: parseWeight(net.value), empty: es.payload(), count: m === 'neu' ? parseInt(count.value, 10) || 1 : 1, location: loc.value.trim(), price: price.value.trim() === '' ? '' : parseNum(price.value), lot: lot.value.trim(), slot: slotSel.value || undefined, tag: tag || undefined };
      if (custom) {
        if (!cName.value.trim() || !cMat.value.trim()) { toast(t('new.need_name'), { kind: 'bad' }); (cName.value.trim() ? cMat : cName).focus(); return; }
        body.custom = { vendor: cVendor.value.trim(), name: cName.value.trim(), material: cMat.value.trim(), color: cCol.value, colors: cTwo.checked ? [cCol.value, cCol2.value] : [], weight: body.net };
      } else body.catalogId = variant.id;
      if (!(body.net > 0)) { toast(t('new.need_net'), { kind: 'bad' }); net.focus(); return; }
      if (m === 'wiegen') {
        const gr0 = parseWeight(gross.value);
        if (gr0 == null) { toast(t('new.need_gross'), { kind: 'bad' }); gross.focus(); return; }
        if (es.weight() == null) { toast(t('new.need_empty'), { kind: 'bad' }); return; }
        body.gross = gr0;
      }
      if (m === 'rest') {
        const r = parseWeight(rest.value);
        if (r == null) { toast(t('new.need_rest'), { kind: 'bad' }); rest.focus(); return; }
        body.remaining = r;
      }
      busy(submit, async () => {
        const made = await api('POST', '/api/spools', body);
        await Promise.all([refreshSpools(), refreshPrinter()]);
        const s = made[0];
        const text = tn('new.made_text', made.length, { what: [s.vendor, s.material, s.name].filter(Boolean).join(' '), rest: gr(s.remaining) });
        if (slot) { toast(text); location.hash = '#/drucker'; return; }
        if (tag) { toast(text + ' ' + t('new.chip_saved')); location.hash = '#/spule/' + s.id; return; }
        lastMade = { id: s.id, text };
        pick();
        scrollTo({ top: 0 });
      });
    } },
      custom ? [
        h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', {}, t('field.vendor')), cVendor), h('label', { class: 'field' }, h('span', {}, t('field.material')), cMat)),
        h('label', { class: 'field' }, h('span', {}, t('new.name')), cName),
        h('div', { class: 'field' }, h('span', {}, t('field.color')), h('div', { class: 'rowline' }, cCol, cCol2, h('label', { class: 'rowline' }, cTwo, t('field.two_colors')))),
        h('datalist', { id: 'dl-vendor' }, [...new Set(state.spools.map((s) => s.vendor).filter(Boolean))].map((v) => h('option', { value: v }))),
        h('datalist', { id: 'dl-mat' }, MATERIALS.map((v) => h('option', { value: v }))),
      ] : null,
      h('div', { class: 'grid2' },
        h('div', { class: 'field' }, h('span', {}, t('field.net')), h('div', { class: 'unit', 'data-unit': wUnit }, net)),
        varSel ? h('div', { class: 'field' }, h('span', {}, t('new.pack')), varSel) : null),
      h('div', { class: 'field' }, h('span', {}, t('field.empty')), esBox,
        h('small', {}, tx('new.empty_help', { link: h('a', { href: '#/leerspulen' }, t('nav.empties')) }))),
      h('div', { class: 'field' }, h('span', { class: 'legend' }, t('new.state')),
        h('div', { class: 'choice', role: 'radiogroup', 'aria-label': t('new.state_label') },
          radio('neu', t('new.state_new'), t('new.state_new_text')),
          radio('wiegen', t('new.state_weigh'), t('new.state_weigh_text'), grossWrap),
          radio('rest', t('new.state_rest'), t('new.state_rest_text'), restWrap)),
        calc),
      countRow,
      h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', {}, t('field.location')), loc), h('label', { class: 'field' }, h('span', {}, t('field.price')), h('div', { class: 'unit', 'data-unit': moneySymbol }, price))),
      h('datalist', { id: 'dl-loc2' }, [...new Set(state.spools.map((s) => s.location).filter(Boolean))].map((l) => h('option', { value: l }))),
      h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', {}, t('field.lot')), lot), h('label', { class: 'field' }, h('span', {}, t('field.in_printer')), slotSel)),
      h('div', { class: 'rowline' }, submit, h('button', { class: 'btn', type: 'button', onclick: pick }, t('action.cancel'))));

    rebuildEmpty();
    // Same filament already on the shelf? Say so, opened spools first.
    const ids = new Set(g.variants.map((v) => v.id));
    const same = custom ? [] : stock().filter((s) => s.externalId && ids.has(s.externalId)).sort((a, b) => a.remaining - b.remaining);
    const have = same.length ? h('div', { class: 'notice gold page-narrow', style: 'margin:14px 0' }, icon('lager'), h('span', {},
      txn('new.have', same.length, { list: same.map((s, i) => [i ? ', ' : '', tx('new.have_item', { link: h('a', { href: '#/spule/' + s.id }, '#' + s.id), state: isOpened(s) ? t('state.opened') : t('state.full'), rest: gr(s.remaining) })]) }))) : null;
    const tags = [g.finish && word('finish', g.finish), g.translucent && t('tag.translucent'), g.glow && t('tag.glow'), g.pattern && word('pattern', g.pattern)].filter(Boolean);
    put(root, topBrand(),
      h('p', { style: 'margin-bottom:14px' }, h('button', { class: 'linkbtn quiet', type: 'button', onclick: pick }, t('new.pick_other'))),
      h('div', { class: 'picked page-narrow' }, artBox, h('div', {},
        h('h1', {}, custom ? t('new.custom_title') : nameOf(g)),
        h('p', { class: 'vm' }, custom ? t('new.custom_text') : `${g.vendor} · ${g.line || g.material} · ${dec(g.diameter)} mm`),
        tags.length ? h('div', { class: 'chips', style: 'margin-top:8px' }, tags.map((text) => h('span', { class: 'tag' }, text))) : null)),
      have,
      tag ? h('div', { class: 'notice page-narrow', style: 'margin:14px 0' }, icon('chip'), h('span', {}, t('new.tag_note'))) : null,
      formEl);
    sync();
    scrollTo({ top: 0 });
  }

  const direct = route.q.get('pick');
  // Wait for the stock before opening a form directly, it needs the shelf and the slot report.
  const ready = state.loaded ? Promise.resolve() : new Promise((res) => { const off = onChange(() => { if (state.loaded) { off(); res(); } }); });
  if (direct) Promise.all([api('GET', '/api/catalog/entry?id=' + encodeURIComponent(direct)), ready]).then(([g]) => form(g)).catch(() => pick());
  else pick();
  return { update() {} };
}
