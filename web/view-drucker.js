// Drucker: what sits in the AMS, which stock spool it is, and the booking log.
import { h, icon, gr, num, pct, dateTime, clock, parseWeight, wUnit, api, toast, busy, pickSpool, put } from './ui.js';

const BLUEPRINT = 'https://github.com/lupzn/spoolcore/blob/main/homeassistant/blueprints/spoolcore.yaml';
import { t, tn } from './i18n.js';
import { state, stock, spoolById, refreshSpools, refreshPrinter, drawSpool, drawReported, titleOf, nameOf, subOf, slotName, topBrand, isOpened, multiUnit, multiPrinter, printers, printerName, innerKey } from './core.js';

const dist = (a, b) => {
  if (!a || !b) return 1e9;
  const p = (x) => [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return (x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2;
};
// Stock spools ordered by how well they match what the printer reports for the slot.
function ranked(rep) {
  const list = stock().slice();
  if (!rep || rep.empty) return list.sort((a, b) => subOf(a).localeCompare(subOf(b)));
  const score = (s) => ((rep.type && s.material.toUpperCase().startsWith(String(rep.type).toUpperCase())) ? 0 : 5e5) + dist(s.color || s.colors?.[0], rep.color) + (s.slot ? 1e5 : 0) - (isOpened(s) ? 50 : 0) - (rep.match && s.code === rep.match.code ? 4e5 : 0);
  return list.sort((a, b) => score(a) - score(b));
}
const vendorGuess = (rep) => (/^bambu/i.test(rep?.name || '') ? 'Bambu Lab' : /^sunlu/i.test(rep?.name || '') ? 'Sunlu' : '');

export function mount(root) {
  async function assign(btn, key, spoolId) {
    await busy(btn, async () => {
      await api('PUT', '/api/slots/' + encodeURIComponent(key), { spoolId });
      await Promise.all([refreshSpools(), refreshPrinter()]);
      toast(t(spoolId == null ? 'printer.slot_freed' : 'printer.slot_assigned', { slot: slotName(key) }));
      render();
    });
  }
  async function choose(btn, s) {
    const id = await pickSpool({ title: t('printer.pick_for', { slot: slotName(s.key) }), spools: ranked(s.reported), draw: (x) => drawSpool(x), empty: t('printer.pick_empty') });
    if (id != null) assign(btn, s.key, id);
  }

  // Spools swapped in a slot: confirm a recognised chip, or say which spool from the stock it is.
  async function answer(btn, c, spoolId) {
    await busy(btn, async () => {
      await api('POST', '/api/slot-changes/' + encodeURIComponent(c.id), { spoolId });
      await Promise.all([refreshSpools(), refreshPrinter()]);
      toast(spoolId == null ? t('change.no_spool', { slot: c.label }) : t('printer.slot_assigned', { slot: c.label }));
      render();
    });
  }
  function changesOf(p) {
    const list = p.changes || [];
    if (!list.length) return null;
    return h('section', { class: 'changes', 'aria-labelledby': 'changes-h' }, h('h2', { id: 'changes-h' }, tn('change.title', list.length)),
      list.map((c) => {
        const sp = c.spoolId != null ? spoolById(c.spoolId) : null;
        const where = multiPrinter() && c.printer ? `${c.printer} · ${c.label}` : c.label;
        const rep = c.reported;
        const what = rep?.match ? t('printer.reports_match', { line: rep.match.line, name: rep.match.name, code: rep.match.code }) : t('printer.reports', { what: rep?.name || '' });
        const near = sp ? [] : ranked(rep).filter((x) => x.id !== c.previous).slice(0, 3);
        const other = async (btn) => {
          const id = await pickSpool({ title: t('printer.pick_for', { slot: where }), spools: ranked(rep), draw: (x) => drawSpool(x), empty: t('printer.pick_empty') });
          if (id != null) answer(btn, c, id);
        };
        const newHref = '#/neu?' + new URLSearchParams({ slot: c.slot, ...(rep?.match ? { pick: rep.match.id } : { vendor: vendorGuess(rep), material: rep?.type || '', near: rep?.color || '' }) });
        return h('article', { class: 'change' }, drawReported(rep),
          h('div', { class: 'change-body' },
            h('b', {}, sp ? t('change.chip', { slot: where, name: titleOf(sp), id: sp.id }) : t('change.ask', { slot: where })),
            h('div', { class: 'rep' }, rep?.color ? h('i', { class: 'dot', style: `background:#${rep.color}` }) : null, h('span', {}, what)),
            near.length ? h('div', { class: 'change-pick' }, near.map((x) => h('button', { class: 'btn small', type: 'button', onclick: (e) => answer(e.currentTarget, c, x.id) },
              h('i', { class: 'dot', style: `background:#${x.color || x.colors?.[0] || '888'}` }), `${titleOf(x)} · #${x.id} · ${gr(x.remaining)}`))) : null,
            h('div', { class: 'acts' },
              sp ? h('button', { class: 'btn small primary', type: 'button', onclick: (e) => answer(e.currentTarget, c, sp.id) }, t('change.confirm')) : null,
              h('button', { class: 'btn small', type: 'button', onclick: (e) => other(e.currentTarget) }, t('printer.other_spool')),
              sp ? null : h('a', { class: 'btn small', href: newHref }, t('printer.add_new')),
              h('button', { class: 'btn small quiet', type: 'button', onclick: (e) => answer(e.currentTarget, c, null) }, t('change.none')))));
      }));
  }

  function slotCard(s, p, tag) {
    const k0 = innerKey(s.key);
    const goneUnit = p.on && !s.reported && (/^ht\d+$/.test(k0) || k0 === 'ext2');
    const sp = s.spoolId != null ? spoolById(s.spoolId) : null;
    const rep = s.reported && !s.reported.empty ? s.reported : null;
    const art = sp ? drawSpool(sp) : rep ? drawReported(rep) : h('i', { class: 'hole' });
    const repLine = rep
      ? h('div', { class: 'rep' }, rep.color ? h('i', { class: 'dot', style: `background:#${rep.color}` }) : null, h('span', {}, rep.match ? t('printer.reports_match', { line: rep.match.line, name: rep.match.name, code: rep.match.code }) : t('printer.reports', { what: rep.name || rep.type || 'Filament' })), rep.rfid ? h('span', { class: 'tag', title: t('printer.chip_read') }, icon('chip'), t('chip.short')) : null)
      : h('div', { class: 'rep' }, s.reported ? (s.group === 'ext' ? t('printer.no_info') : t('printer.slot_empty')) : t('printer.no_data'));
    const newHref = '#/neu?' + new URLSearchParams({ slot: s.key, ...(rep?.match ? { pick: rep.match.id } : rep ? { vendor: vendorGuess(rep), material: rep.type || '', near: rep.color || '' } : {}) });
    const pickBtn = h('button', { class: 'btn small', type: 'button', onclick: (e) => choose(e.currentTarget, s) }, sp ? t('printer.other_spool') : t('printer.assign'));
    // Under an "AMS 2" heading the card only needs its slot number.
    const k = innerKey(s.key);
    const title = multiUnit(p) && /^ams\d+$/.test(k) ? t('slot.tray', { tray: ((Number(k.slice(3)) - 1) % 4) + 1 }) : s.label;
    return h('article', { class: 'slot' + (s.active ? ' is-active' : '') },
      h(tag, {}, title, s.active ? h('span', { class: 'tag live' }, t('printer.printing_tag')) : null),
      art,
      sp ? h('div', { class: 'who' }, h('a', { href: '#/spule/' + sp.id, style: 'color:inherit;text-decoration:none' }, h('b', {}, nameOf(sp))), h('span', {}, `${subOf(sp)} · #${sp.id} · ${gr(sp.remaining)}`))
        : h('div', { class: 'who' }, h('b', { class: rep ? '' : 'muted' }, rep ? t('printer.unassigned') : t('printer.free')), h('span', {}, rep ? t('printer.not_booked') : ' ')),
      repLine,
      s.planned ? h('div', { class: 'rep' }, t('printer.this_print', { amount: gr(s.planned) })) : null,
      h('div', { class: 'acts' }, pickBtn,
        !sp ? h('a', { class: 'btn small', href: newHref }, t('printer.add_new')) : h('button', { class: 'btn small', type: 'button', onclick: (e) => assign(e.currentTarget, s.key, null) }, t('printer.take_out')),
        goneUnit ? forgetBtn(unitName(p, s.label), 'printer.forget_unit_confirm', { group: s.key }) : null));
  }

  function logEntry(e) {
    const word = e.result === 'finish' ? t('log.done') : t(e.result === 'failed' ? 'log.cancelled_at' : 'log.unclear_at', { progress: pct(e.progress) });
    return h('div', { class: 'log-entry' },
      h('div', { class: 'top' }, h('b', {}, e.task), multiPrinter() && e.printer ? h('span', { class: 'muted' }, e.printer) : null, h('time', {}, dateTime(e.endedAt)), h('span', { class: 'tag' + (e.result === 'finish' ? ' ok' : ' low') }, word), e.estimated ? h('span', { class: 'tag' }, t('log.estimated')) : null),
      e.items.length ? e.items.map((it, idx) => {
        const amount = h('input', { type: 'text', inputmode: 'decimal', placeholder: wUnit, 'aria-label': t('log.amount_label'), style: 'width:84px', hidden: it.grams != null });
        const acts = it.applied
          ? h('button', { class: 'linkbtn quiet', type: 'button', onclick: (ev) => busy(ev.currentTarget, async () => { await api('POST', `/api/log/${e.id}/items/${idx}/undo`); await Promise.all([refreshSpools(), refreshPrinter()]); toast(t('log.undone')); render(); }) }, t('log.undo'))
          : h('span', { class: 'rowline' }, amount, h('button', { class: 'btn small', type: 'button', onclick: async (ev) => {
              const btn = ev.currentTarget;
              const grams = it.grams ?? parseWeight(amount.value);
              if (!(grams > 0)) { toast(t('need.amount'), { kind: 'bad' }); amount.focus(); return; }
              const id = await pickSpool({ title: t('log.book_from', { amount: gr(grams) }), spools: ranked(null), draw: (x) => drawSpool(x) });
              if (id == null) return;
              busy(btn, async () => { await api('POST', `/api/log/${e.id}/items/${idx}/apply`, { spoolId: id, grams }); await Promise.all([refreshSpools(), refreshPrinter()]); toast(t('toast.booked', { amount: gr(grams) })); render(); });
            } }, t('log.pick_spool')));
        return h('div', { class: 'log-item' },
          h('span', { class: 'muted' }, slotName(it.slot, { bare: !!e.printer })),
          h('span', { class: 'who' }, it.applied && it.color ? h('i', { class: 'dot', style: `background:#${it.color}` }) : null,
            h('span', {}, it.applied ? t('log.item_booked', { amount: gr(it.grams), label: it.label }) : it.grams != null ? (it.error ? t('log.item_error', { amount: gr(it.grams), error: it.error }) : t('log.item_unassigned', { amount: gr(it.grams) })) : t('log.item_unknown'))),
          h('span', { class: 'acts' }, acts));
      }) : h('p', { class: 'hint' }, t('log.no_usage')));
  }

  // What one printer is doing: not reporting, printing, or what it did last.
  function statusOf(p) {
    if (!p.connected) return h('div', { class: 'notice warn' }, icon('warn'), h('span', {}, t('printer.not_connected')));
    if (p.printing) {
      return h('div', { class: 'status-line' },
        h('p', { class: 'big' }, t(p.status === 'pause' ? 'printer.paused' : 'printer.printing', { task: p.task || t('print.unnamed') })),
        h('div', { class: 'bar', style: `--p:${p.progress ?? 0}` }, h('i')),
        h('p', { class: 'muted' }, [pct(p.progress ?? 0), p.weight ? t('printer.per_slicer', { amount: gr(p.weight) }) : null, p.end ? t('printer.done_around', { time: clock(p.end) }) : null].filter(Boolean).join(' · ') + '. ' + t('printer.booked_at_end')));
    }
    const word = t({ finish: 'printer.last_done', failed: 'printer.last_cancelled', idle: 'printer.ready', offline: 'printer.off' }[p.status] || 'printer.ready');
    return h('div', { class: 'status-line' }, h('p', { class: 'big' }, word + (p.status === 'finish' && p.task ? `: ${p.task}` : '')),
      p.stale ? h('p', { class: 'muted' }, t('printer.last_report', { time: dateTime(p.seenAt) })) : null);
  }

  // SpoolCore Pro: take an AMS unit or a printer that is gone off the page. Its spools become free; it comes back
  // when the printer reports it again.
  function forgetBtn(name, ask, body) {
    return h('button', { class: 'linkbtn quiet', type: 'button', onclick: (e) => {
      if (!confirm(t(ask, { name }))) return;
      busy(e.currentTarget, async () => {
        await api('POST', '/api/printer/forget', body);
        await Promise.all([refreshSpools(), refreshPrinter()]);
        toast(t('printer.forgotten', { name }));
        render();
      });
    } }, t(body.printer ? 'printer.forget_printer' : 'printer.forget_unit'));
  }
  const unitName = (p, name) => (multiPrinter() ? `${printerName(p)} · ${name}` : name);
  const prefixOf = (key) => key.slice(0, key.indexOf(':') + 1);

  // One AMS: one row with the external spool. Several (SpoolCore Pro): a row per AMS, then AMS HT and external.
  // `lvl` is the heading level of the AMS rows; the cards sit one below.
  function slotsOf(p, lvl) {
    // One row for all slots: five, or six with the H2D's second external spool.
    if (!multiUnit(p)) return h('div', { class: 'slots', style: `--n:${Math.min(Math.max(p.slots.length, 1), 6)}` }, p.slots.map((s) => slotCard(s, p, 'h' + lvl)));
    const groups = new Map();
    for (const s of p.slots) {
      const g = s.group.startsWith('ams') ? s.group : 'more';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(s);
    }
    return [...groups].map(([g, list]) => {
      const title = g === 'more' ? t(list.some((s) => s.group !== 'ext') ? 'printer.group_more' : 'printer.group_ext') : t('printer.group_ams', { n: g.slice(3) });
      // An AMS beyond the first that the printer does not report right now can be removed.
      const gone = p.on && g !== 'ams1' && g !== 'more' && list.every((s) => !s.reported);
      return h('section', { class: 'slot-group' },
        h('div', { class: 'group-head' }, h('h' + lvl, {}, title), gone ? forgetBtn(unitName(p, title), 'printer.forget_unit_confirm', { group: prefixOf(list[0].key) + g }) : null),
        h('div', { class: 'slots unit' }, list.map((s) => slotCard(s, p, 'h' + (lvl + 1)))));
    });
  }

  const unlock = () => (state.pro?.available && !state.pro?.active ? h('a', { href: '#/einstellungen' }, t('st.unlock')) : null);
  const moreOf = (p) => (p.more > 0 && state.pro?.available && !state.pro?.active
    ? h('div', { class: 'notice gold' }, icon('stat'), h('span', {}, tn('printer.more_pro', p.more), ' ', unlock()))
    : null);

  // Printers Home Assistant reports that SpoolCore does not follow without Pro. After a printer was replaced,
  // the new one takes the old one's place with one tap.
  function unmanagedOf(p) {
    const list = p.unmanaged || [];
    if (!list.length) return null;
    const nameOf = (o, i) => o.name || t('printer.nameless', { n: i + 2 });
    return h('div', { class: 'notice' }, icon('drucker'), h('div', { class: 'notice-body' },
      h('p', {}, tn('printer.unmanaged', list.length, { names: list.map(nameOf).join(', '), current: printerName(p) }),
        unlock() ? [' ', t('printer.more_printers_pro'), ' ', unlock()] : null),
      h('div', { class: 'rowline' }, list.map((o, i) => h('button', { class: 'btn small', type: 'button', disabled: p.printing, onclick: (e) => busy(e.currentTarget, async () => {
        await api('POST', '/api/printer/use', { id: o.id });
        await Promise.all([refreshSpools(), refreshPrinter()]);
        toast(t('printer.switched', { name: nameOf(o, i) }));
        render();
      }) }, t('printer.use_instead', { name: nameOf(o, i) }))))));
  }

  // SpoolCore Pro: remove any printer that is not printing. Its spools become free, the log stays.
  function removeBtn(x) {
    if (!state.pro?.active || x.printing) return null;
    const name = printerName(x);
    return h('button', { class: 'linkbtn quiet', type: 'button', onclick: (e) => {
      if (!confirm(t('printer.remove_confirm', { name }))) return;
      busy(e.currentTarget, async () => {
        await api('POST', '/api/printer/remove', { printer: x.key || 'main' });
        await Promise.all([refreshSpools(), refreshPrinter(), loadLan()]);
        toast(t('printer.forgotten', { name }));
        render();
      });
    } }, t('printer.remove'));
  }

  // Direct connections (only from the home network). One that has not reported yet has no printer section, so it
  // shows here with its state and can be removed.
  let lanList = [];
  const loadLan = () => api('GET', '/api/printers/lan').then((l) => { lanList = Array.isArray(l) ? l : []; render(); }).catch(() => {});
  const LAN_STATE = { connecting: 'set.lan_connecting', connected: 'set.lan_waiting', auth: 'set.lan_auth', lost: 'set.lan_lost' };
  function pendingLan() {
    const ids = new Set(printers().map((x) => x.id).filter(Boolean));
    const list = lanList.filter((l) => !ids.has(l.printerId));
    if (!list.length) return null;
    return list.map((l) => h('div', { class: 'notice' }, icon('drucker'), h('div', { class: 'notice-body' },
      h('p', {}, h('b', {}, l.name || l.host), ' · ', t(LAN_STATE[l.state] || 'set.lan_connecting')),
      l.source === 'env' ? h('p', { class: 'hint' }, t('set.lan_env')) : h('div', { class: 'rowline' }, h('button', { class: 'linkbtn quiet', type: 'button', onclick: (e) => {
        if (!confirm(t('printer.remove_confirm', { name: l.name || l.host }))) return;
        busy(e.currentTarget, async () => {
          lanList = await api('DELETE', '/api/printers/lan/' + l.n);
          await refreshPrinter();
          toast(t('printer.forgotten', { name: l.name || l.host }));
          render();
        });
      } }, t('printer.remove'))))));
  }

  // Printers removed from this page. Taking one back needs no Pro, so without it the list stands on the page.
  function removedList(before = async () => {}) {
    const ignored = state.printer?.ignored || [];
    if (!ignored.length) return null;
    return h('section', { class: 'add-ignored' }, h('h3', {}, t('printer.removed_title')),
      ignored.map((x) => h('div', { class: 'rowline' }, h('span', {}, x.name || t('printer.nameless', { n: '' }).trim()),
        h('button', { class: 'btn small', type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
          await api('POST', '/api/printer/readd', { id: x.id });
          await before();
          await Promise.all([refreshSpools(), refreshPrinter()]);
          toast(t('printer.readded'));
          render();
        }) }, t('printer.readd')))));
  }

  // Add a printer: directly in the home network or through Home Assistant. The first printer is free, every
  // further one needs SpoolCore Pro.
  const hasAny = (p) => !!(p.seenAt || p.others?.length);
  function addRow(p) {
    if (hasAny(p) && !state.pro?.active) {
      return state.pro?.available ? h('p', { class: 'hint add-pro' }, t('printer.add_pro'), ' ', unlock()) : null;
    }
    return h('div', { class: 'tools' }, h('button', { class: 'btn', type: 'button', onclick: () => openAdd() }, icon('plus'), t('printer.add')));
  }
  function openAdd() {
    const dlg = document.querySelector('#picker');
    const typed = { host: '', serial: '', code: '', name: '' };
    let mode = 'lan', error = '';
    const close = () => dlg.close();
    const done = async (msg) => { close(); await Promise.all([refreshSpools(), refreshPrinter()]); toast(msg); render(); };
    const field = (id, key, label, attrs, note) => h('div', { class: 'field' }, h('label', { for: id }, label),
      h('input', { id, value: typed[key], autocomplete: 'off', spellcheck: 'false', oninput: (ev) => { typed[key] = ev.target.value; }, ...attrs }),
      note ? h('small', {}, note) : null);
    const lanBody = () => h('form', { class: 'set-lan-form add-form', onsubmit: (ev) => {
      ev.preventDefault();
      busy(ev.submitter || ev.target.querySelector('[type=submit]'), async () => {
        try {
          const st = await api('POST', '/api/printers/lan', { ...typed });
          await done(t('printer.added', { name: st.name || typed.host }));
          loadLan();
        } catch (e) { error = e.message; draw(); }
      });
    } },
      h('p', { class: 'hint' }, t('printer.add_lan_text')),
      field('add-host', 'host', t('set.lan_host'), { type: 'text', inputmode: 'url', required: true, placeholder: t('set.lan_host_ph') }),
      field('add-serial', 'serial', t('set.lan_serial'), { type: 'text', autocapitalize: 'characters', required: true }, t('set.lan_serial_hint')),
      field('add-code', 'code', t('set.lan_code'), { type: 'password', autocomplete: 'new-password', required: true }, t('set.lan_code_hint')),
      field('add-name', 'name', t('set.lan_name'), { type: 'text', maxlength: 40, placeholder: t('set.lan_name_ph') }),
      h('div', { 'aria-live': 'polite' }, error ? h('p', { class: 'set-result bad' }, error) : null),
      h('p', {}, h('button', { class: 'btn primary', type: 'submit' }, t('set.lan_connect'))));
    const haBody = () => h('div', { class: 'add-ha' },
      h('ol', { class: 'add-steps' }, t('printer.add_ha_steps').split('\n').map((x) => h('li', {}, x))),
      h('p', {}, h('a', { class: 'btn', href: BLUEPRINT, target: '_blank', rel: 'noopener' }, t('printer.add_ha_link'))),
      removedList(async () => { close(); }));
    const tab = (m, label) => h('button', { class: 'btn small' + (mode === m ? ' primary' : ''), type: 'button', 'aria-pressed': String(mode === m),
      onclick: () => { mode = m; error = ''; draw(); } }, label);
    function draw() {
      dlg.replaceChildren(
        h('div', { class: 'dlg-head' }, h('h2', { id: 'picker-title' }, t('printer.add')), h('button', { class: 'iconbtn', type: 'button', 'aria-label': t('a11y.close'), onclick: close }, icon('x'))),
        h('div', { class: 'dlg-tools rowline', role: 'group', 'aria-label': t('printer.add_how') }, tab('lan', t('printer.add_lan')), tab('ha', t('printer.add_ha'))),
        h('div', { class: 'dlg-list add-body' }, mode === 'lan' ? lanBody() : haBody()));
    }
    dlg.oncancel = (e) => { e.preventDefault(); close(); };
    dlg.onclick = (e) => { if (e.target === dlg) close(); };
    draw();
    dlg.showModal();
    dlg.querySelector('#add-host')?.focus();
  }

  function render() {
    const p = state.printer;
    if (!state.loaded || !p) { put(root, topBrand(), h('h1', {}, t('nav.printer')), h('div', { class: 'skel s-strip', style: 'margin-top:20px' })); return; }
    const open = state.log.reduce((a, e) => a + e.items.filter((it) => !it.applied && it.grams > 0).length, 0);
    // Several printers (SpoolCore Pro): a section per printer under its name.
    const body = multiPrinter()
      ? printers().map((x) => h('section', { class: 'printer-block', 'aria-label': printerName(x) },
        h('div', { class: 'group-head printer-head' }, h('h2', {}, printerName(x)), removeBtn(x)),
        statusOf(x), moreOf(x), slotsOf(x, 3)))
      : [state.pro?.active && p.seenAt ? h('div', { class: 'group-head printer-head' }, h('h2', {}, printerName(p)), removeBtn(p)) : null,
        statusOf(p), moreOf(p), slotsOf(p, 2)];
    put(root, topBrand(),
      h('header', { class: 'pagehead' }, h('div', {}, h('h1', {}, t('nav.printer')), h('p', { class: 'sum' }, t('printer.sum'))), addRow(p)),
      unmanagedOf(p),
      pendingLan(),
      state.pro?.active ? null : removedList(),
      changesOf(p),
      body,
      h('section', { class: 'section page-narrow' }, h('h2', {}, t('log.title')),
        open ? h('p', { class: 'hint', style: 'margin-bottom:10px' }, tn('log.open', open)) : null,
        state.log.length ? h('div', { style: 'border-top:1px solid var(--line)' }, state.log.slice(0, 40).map(logEntry))
          : h('p', { class: 'hint' }, t('log.none'))));
  }

  render();
  loadLan();
  return {
    update() {
      const a = document.activeElement;
      if ((a && root.contains(a) && a.tagName === 'INPUT') || document.querySelector('dialog[open]')) return;
      render();
    },
  };
}
