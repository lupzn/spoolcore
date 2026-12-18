// Pult: everything about one spool. Weighing is the main job here.
import { h, icon, gr, num, pct, dec, signed, money, dateTime, parseNum, parseWeight, decWeight, fromG, wUnit, moneySymbol, api, toast, busy, setFill, fracOf } from './ui.js';
import { state, spoolById, putSpool, refreshSpools, refreshPrinter, drawSpool, isLow, isOpened, titleOf, nameOf, subOf, slotName, slotShort, slotKeys, multiUnit, multiPrinter, printers, printerName, lengthOf, emptySelect, emptyById } from './core.js';
import { t, tx, hasText } from './i18n.js';

const open = new Set(); // which <details> stay open across re-renders

export function renderPult(el, id) {
  const sp = spoolById(id);
  const close = h('a', { class: 'iconbtn', href: '#/', 'aria-label': t('pult.close') }, icon('x'));
  const back = h('a', { class: 'btn small', href: '#/' }, icon('zurueck'), t('nav.stock'));
  if (!sp) {
    el.replaceChildren(h('div', { class: 'pult-top' }, back, close), h('p', { class: 'hint' }, t('pult.gone')));
    return;
  }
  const again = () => renderPult(el, id);
  const save = async (btn, body, msg) => busy(btn, async () => {
    putSpool(await api('PATCH', '/api/spools/' + id, body));
    if (msg) toast(msg);
    again();
  });
  const fold = (key, title, ...inner) => h('details', { class: 'more', open: open.has(key), ontoggle: (e) => (e.target.open ? open.add(key) : open.delete(key)) }, h('summary', {}, title), h('div', { class: 'inner' }, inner));

  // ---- hero
  const art = drawSpool(sp, { label: t('pult.fill_label') });
  const len = lengthOf(sp);
  const tags = [
    sp.slot && h('span', { class: 'tag live' }, t('pult.in_slot', { slot: slotName(sp.slot) })),
    sp.archived && h('span', { class: 'tag' }, t('state.archive')),
    isLow(sp) ? h('span', { class: 'tag low' }, t('state.low')) : isOpened(sp) && h('span', { class: 'tag' }, t('state.opened')),
    sp.rfid && h('span', { class: 'tag' }, icon('chip'), sp.sticker ? t('pult.sticker_known') : t('pult.chip_known')),
    sp.finish && h('span', { class: 'tag' }, hasText('finish.' + sp.finish) ? t('finish.' + sp.finish) : sp.finish),
    sp.translucent && h('span', { class: 'tag' }, t('tag.translucent')),
    sp.glow && h('span', { class: 'tag' }, t('tag.glow')),
  ].filter(Boolean);
  const hero = h('div', { class: 'pult-hero' }, art, h('div', {},
    h('h2', {}, nameOf(sp)), h('p', { class: 'vm' }, subOf(sp), ' · ' + t('pult.spool_no', { id: sp.id })),
    h('p', { class: 'grams' }, h('b', {}, num(fromG(sp.remaining))), h('i', {}, ' ' + wUnit), ' ' + t('pult.of', { net: gr(sp.net) })),
    h('p', { class: 'sub' }, t('pult.left', { percent: pct(Math.round(fracOf(sp) * 100)) }) + (len ? ' · ' + t('pult.about_m', { m: num(Math.round(len)) }) : '')),
    tags.length ? h('div', { class: 'tags' }, tags) : null));

  // ---- weigh
  const calc = h('p', { class: 'calc' });
  const gross = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: t('ph.scale'), 'aria-label': t('a11y.gross'), disabled: sp.emptyWeight == null });
  const takeBtn = h('button', { class: 'btn primary', type: 'submit', disabled: true }, t('pult.take'));
  const preview = () => {
    const g = parseWeight(gross.value);
    calc.classList.remove('warn');
    if (sp.emptyWeight == null) { calc.textContent = t('pult.no_empty'); calc.classList.add('warn'); return; }
    if (g == null) { calc.textContent = t('pult.deduct', { empty: gr(sp.emptyWeight) }); setFill(art, fracOf(sp)); takeBtn.disabled = true; return; }
    const rest = g - sp.emptyWeight;
    takeBtn.disabled = false;
    setFill(art, Math.max(0, rest) / (sp.net || 1));
    if (rest < 0) { calc.textContent = t('pult.too_light', { empty: gr(sp.emptyWeight) }); calc.classList.add('warn'); return; }
    calc.replaceChildren(...tx('calc.line', { gross: gr(g), empty: gr(sp.emptyWeight), rest: h('b', {}, t('calc.rest', { rest: gr(rest) })) }), ' ' + t('pult.delta', { delta: signed(rest - sp.remaining) }));
    if (rest > sp.net * 1.08) { calc.append(' ' + t('calc.too_much')); calc.classList.add('warn'); }
  };
  gross.addEventListener('input', preview);
  const weighForm = h('form', { class: 'weigh', onsubmit: (e) => {
    e.preventDefault();
    const g = parseWeight(gross.value);
    if (g == null) return;
    busy(takeBtn, async () => {
      const before = sp.remaining;
      const upd = await api('POST', `/api/spools/${id}/weigh`, { gross: g, inventory: !!state.inventory });
      if (state.inventory) state.inventory.items[id] = { gross: g, before, after: upd.remaining, at: Date.now() };
      putSpool(upd);
      toast(t('pult.weighed', { rest: gr(upd.remaining), delta: signed(upd.remaining - before) }));
      again();
    });
  } }, h('div', { class: 'unit', 'data-unit': wUnit }, gross), takeBtn);
  const weighBlock = h('section', { class: 'block' }, h('h3', {}, t('pult.weigh')),
    h('p', { class: 'hint' }, t('pult.weigh_hint')), weighForm, calc);

  // ---- empty spool
  const es = emptySelect({ emptyId: sp.emptyId, weight: sp.emptyWeight, fallback: sp.emptyDefault, fallbackLabel: t('empty.per_db') });
  const esBtn = h('button', { class: 'btn small', type: 'button', hidden: true }, t('pult.save_empty'));
  const startSel = es.sel.value;
  const esChanged = () => {
    const w = es.weight();
    esBtn.hidden = w == null || (es.sel.value === startSel && w === sp.emptyWeight);
  };
  es.sel.addEventListener('change', esChanged);
  es.custom.addEventListener('input', esChanged);
  esBtn.addEventListener('click', () => save(esBtn, { empty: es.payload() }, t('pult.empty_changed')));
  const cur = sp.emptyId ? emptyById(sp.emptyId) : null;
  const emptyBlock = h('section', { class: 'block' }, h('h3', {}, t('field.empty')),
    h('p', { class: 'hint' }, cur ? t(cur.verified ? 'pult.empty_cur_own' : 'pult.empty_cur_ref', { name: cur.name, weight: gr(cur.weight) }) : sp.emptyWeight != null ? t('pult.empty_db', { weight: gr(sp.emptyWeight) }) : t('pult.empty_unset'),
      ' ' + t('pult.empty_any')),
    es.el, h('div', { class: 'rowline' }, esBtn, h('a', { href: '#/leerspulen' }, t('pult.manage_empties'))));

  // ---- printer slot
  const chip = (key) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(sp.slot === key), 'aria-label': slotName(key), onclick: (e) => busy(e.currentTarget, async () => {
    await api('PUT', '/api/slots/' + encodeURIComponent(key), { spoolId: sp.slot === key ? null : id });
    await Promise.all([refreshSpools(), refreshPrinter()]);
    toast(sp.slot === key ? t('pult.slot_out') : t('pult.slot_in', { slot: slotName(key) }));
    again();
  }) }, slotShort(key));
  const pick = (p, keys) => h('div', { class: 'slotpick' + (multiUnit(p) ? ' multi' : '') }, keys.map(chip));
  // Several printers (SpoolCore Pro): one row of chips under each printer's name.
  const picks = multiPrinter()
    ? printers().map((p) => h('div', { class: 'slotpick-printer' }, h('p', { class: 'muted' }, printerName(p)), pick(p, p.slots.map((s) => s.key))))
    : pick(state.printer, slotKeys());
  const slotBlock = h('section', { class: 'block' }, h('h3', {}, t('field.in_printer')),
    h('p', { class: 'hint' }, sp.slot ? t('pult.slot_hint_in') : t('pult.slot_hint_out')),
    picks);

  // ---- details
  const locs = [...new Set(state.spools.map((s) => s.location).filter(Boolean))];
  const fLoc = h('input', { type: 'text', value: sp.location, list: 'dl-loc', placeholder: t('ph.location') });
  const fPrice = h('input', { type: 'text', inputmode: 'decimal', value: sp.price != null ? dec(sp.price) : '', placeholder: t('pult.price_ph') });
  const fLot = h('input', { type: 'text', value: sp.lot });
  const fNet = h('input', { type: 'text', inputmode: 'decimal', value: decWeight(sp.net) });
  const fRest = h('input', { type: 'text', inputmode: 'decimal', value: decWeight(sp.remaining) });
  const fNote = h('textarea', { value: sp.comment, rows: 2 });
  const detBtn = h('button', { class: 'btn small', type: 'button' }, t('pult.save_details'));
  detBtn.addEventListener('click', () => {
    const body = { location: fLoc.value.trim(), price: fPrice.value.trim() === '' ? '' : parseNum(fPrice.value), lot: fLot.value.trim(), comment: fNote.value.trim() };
    // Only what was retyped counts: in ounces the shown value is rounded, sending it back unchanged would shift the grams.
    const net = parseWeight(fNet.value), rest = parseWeight(fRest.value);
    if (net != null && fNet.value !== decWeight(sp.net)) body.net = net;
    if (rest != null && fRest.value !== decWeight(sp.remaining)) body.remaining = rest;
    save(detBtn, body, t('pult.details_saved'));
  });
  const details = fold('angaben', t('pult.details'),
    h('datalist', { id: 'dl-loc' }, locs.map((l) => h('option', { value: l }))),
    h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', {}, t('field.location')), fLoc), h('label', { class: 'field' }, h('span', {}, t('field.price')), h('div', { class: 'unit', 'data-unit': moneySymbol }, fPrice))),
    h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', {}, t('field.net')), h('div', { class: 'unit', 'data-unit': wUnit }, fNet)), h('label', { class: 'field' }, h('span', {}, t('pult.rest_manual')), h('div', { class: 'unit', 'data-unit': wUnit }, fRest))),
    h('label', { class: 'field' }, h('span', {}, t('field.lot')), fLot),
    h('label', { class: 'field' }, h('span', {}, t('field.note')), fNote),
    h('div', {}, detBtn),
    sp.price != null ? h('p', { class: 'hint' }, t('value.rest', { value: money((sp.price * sp.remaining) / (sp.net || 1)) })) : null);

  // ---- filament
  const fName = h('input', { type: 'text', value: sp.name });
  const fVendor = h('input', { type: 'text', value: sp.vendor });
  const fMat = h('input', { type: 'text', value: sp.material });
  const fCol = h('input', { type: 'color', value: '#' + (sp.color || sp.colors?.[0] || '8A93B5'), 'aria-label': t('field.color') });
  const fCol2 = h('input', { type: 'color', value: '#' + (sp.colors?.[1] || 'FFFFFF'), 'aria-label': t('field.color2') });
  const fTwo = h('input', { type: 'checkbox', checked: !!sp.colors, onchange: (e) => { fCol2.hidden = !e.target.checked; } });
  fCol2.hidden = !sp.colors;
  const filBtn = h('button', { class: 'btn small', type: 'button' }, t('pult.save_filament'));
  filBtn.addEventListener('click', () => save(filBtn, { filament: {
    name: fName.value, vendor: fVendor.value.trim(), material: fMat.value.trim(),
    ...(fTwo.checked ? { colors: [fCol.value, fCol2.value], colorDir: sp.colorDir || 'coaxial' } : { color: fCol.value, colors: [] }),
  } }, t('pult.filament_changed')));
  const filament = fold('filament', t('pult.filament'),
    h('p', { class: 'hint' }, t('pult.filament_hint')),
    h('label', { class: 'field' }, h('span', {}, t('field.label')), fName),
    h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', {}, t('field.vendor')), fVendor), h('label', { class: 'field' }, h('span', {}, t('field.material')), fMat)),
    h('div', { class: 'rowline' }, fCol, fCol2, h('label', { class: 'rowline' }, fTwo, t('field.two_colors'))),
    h('div', {}, filBtn),
    sp.nozzle ? h('p', { class: 'hint' }, t(sp.bed ? 'pult.temps_bed' : 'pult.temps', { nozzle: sp.nozzle, bed: sp.bed, diameter: dec(sp.diameter) })) : null);

  // ---- history (loaded when opened)
  const histBox = h('div', {}, h('p', { class: 'hint' }, t('app.loading')));
  const loadHist = async () => {
    try {
      const d = await api('GET', `/api/spools/${id}/history`);
      const rows = [
        ...d.weighings.map((w) => ({ at: w.at, text: w.source === 'inventur' ? t('hist.inventory') : t('hist.weighed'), delta: w.after - w.before })),
        ...d.prints.map((p) => ({ at: p.at, text: p.result === 'finish' ? p.task : t('hist.cancelled', { task: p.task }), delta: -p.grams })),
      ].sort((a, b) => b.at - a.at);
      histBox.replaceChildren(rows.length
        ? h('ul', { class: 'hist' }, rows.map((r) => h('li', {}, h('time', {}, dateTime(r.at)), h('span', {}, r.text), h('span', { class: 'd' + (r.delta < 0 ? ' minus' : '') }, signed(r.delta)))))
        : h('p', { class: 'hint' }, t('hist.none')));
    } catch (e) { histBox.replaceChildren(h('p', { class: 'err' }, e.message)); }
  };
  const hist = fold('verlauf', t('pult.history'), histBox);
  hist.addEventListener('toggle', () => { if (hist.open) loadHist(); });
  if (open.has('verlauf')) loadHist();

  // ---- more
  const useIn = h('input', { type: 'text', inputmode: 'decimal', placeholder: t('pult.amount_ph'), 'aria-label': t('pult.use_label') });
  const useBtn = h('button', { class: 'btn small', type: 'button' }, t('pult.use'));
  useBtn.addEventListener('click', () => {
    const g = parseWeight(useIn.value);
    if (!(g > 0)) { toast(t('need.amount'), { kind: 'bad' }); return; }
    busy(useBtn, async () => { putSpool(await api('POST', `/api/spools/${id}/use`, { grams: g })); toast(t('toast.booked', { amount: gr(g) })); again(); });
  });
  const archBtn = h('button', { class: 'btn small', type: 'button' }, sp.archived ? t('pult.unarchive') : t('pult.archive'));
  archBtn.addEventListener('click', () => save(archBtn, { archived: !sp.archived }, sp.archived ? t('pult.unarchived') : t('pult.archived')));
  const delBtn = h('button', { class: 'btn small danger', type: 'button' }, t('action.delete'));
  let armed = false;
  delBtn.addEventListener('click', () => {
    if (!armed) { armed = true; delBtn.textContent = t('pult.really_delete'); setTimeout(() => { armed = false; delBtn.textContent = t('action.delete'); }, 4000); return; }
    busy(delBtn, async () => { await api('DELETE', '/api/spools/' + id); await Promise.all([refreshSpools(), refreshPrinter()]); toast(t('pult.deleted')); location.hash = '#/'; });
  });
  const more = fold('mehr', t('pult.more'),
    h('div', { class: 'field' }, h('span', {}, t('pult.use_manual')), h('div', { class: 'rowline' }, h('div', { class: 'unit', 'data-unit': wUnit, style: 'width:140px' }, useIn), useBtn)),
    h('p', { class: 'hint' }, t('pult.more_hint')),
    h('div', { class: 'rowline' }, archBtn, delBtn));

  const top = el.scrollTop;
  el.replaceChildren(h('div', { class: 'pult-top' }, back, close), hero, weighBlock, emptyBlock, slotBlock,
    h('section', { class: 'block' }, details, filament, hist, more));
  el.scrollTop = top;
  preview();
}

// Background refresh: only redraw while nobody is typing in the panel.
export function syncPult(el, id) {
  const a = document.activeElement;
  if (a && el.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return;
  renderPult(el, id);
}
