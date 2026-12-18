// Inventur: weigh spool after spool, see the difference to the book value.
import { h, gr, num, signed, kg, dateTime, dateOnly, parseWeight, decWeight, wUnit, api, toast, busy, put } from './ui.js';
import { t, tn, tx } from './i18n.js';
import { state, stock, putSpool, drawSpool, titleOf, nameOf, subOf, topBrand } from './core.js';

export function mount(root) {
  let filter = 'offen';
  let past = null;

  async function start(btn) {
    await busy(btn, async () => { state.inventory = await api('POST', '/api/inventory/start'); render(); });
  }
  async function finish(btn) {
    await busy(btn, async () => {
      const s = await api('POST', '/api/inventory/finish');
      state.inventory = null; past = null;
      toast(tn('inv.finished', s.total, { weighed: s.weighed, total: s.total, delta: signed(s.delta) }));
      render();
    });
  }

  function idle() {
    const st = stock();
    const startBtn = h('button', { class: 'btn primary', type: 'button', disabled: !st.length, onclick: (e) => start(e.currentTarget) }, t('inv.start'));
    const list = h('div');
    put(root, topBrand(),
      h('header', { class: 'pagehead' }, h('div', {}, h('h1', {}, t('nav.inventory')),
        h('p', { class: 'sum' }, st.length ? tn('inv.intro', st.length) : t('inv.no_spools')))),
      h('div', { class: 'rowline' }, startBtn, !st.length ? h('a', { class: 'btn', href: '#/neu' }, t('nav.add')) : null),
      h('section', { class: 'section page-narrow' }, h('h2', {}, t('inv.past')), list));
    const show = () => list.replaceChildren(past && past.length
      ? h('div', { class: 'rows' }, past.map((p) => h('div', { class: 'row', style: 'grid-template-columns:minmax(0,1fr) auto' },
          h('div', {}, h('div', { class: 'nm' }, dateOnly(p.finishedAt)), h('div', { class: 'vm' }, tn('inv.past_row', p.total, { weighed: p.weighed, total: p.total }))),
          h('div', { class: 'delta' }, signed(p.delta)))))
      : h('p', { class: 'hint' }, past ? t('inv.none') : t('app.loading')));
    show();
    if (!past) api('GET', '/api/inventories').then((d) => { past = d; show(); }).catch(() => {});
  }

  function running() {
    const inv = state.inventory;
    const st = stock().sort((a, b) => (a.location || 'zzz').localeCompare(b.location || 'zzz') || subOf(a).localeCompare(subOf(b)) || titleOf(a).localeCompare(titleOf(b)));
    const done = st.filter((s) => inv.items[s.id]);
    const delta = done.reduce((a, s) => a + (inv.items[s.id].after - inv.items[s.id].before), 0);
    const list = filter === 'offen' ? st.filter((s) => !inv.items[s.id]) : filter === 'gewogen' ? done : st;
    const tab = (key, label) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(filter === key), onclick: () => { filter = key; render(); } }, label);

    const rows = list.map((sp) => {
      const it = inv.items[sp.id];
      const input = h('input', { type: 'text', inputmode: 'decimal', placeholder: t('inv.scale_ph'), 'aria-label': t('inv.weight_label', { name: titleOf(sp) }), value: it ? decWeight(it.gross) : '', disabled: sp.emptyWeight == null });
      const btn = h('button', { class: 'btn small', type: 'submit', disabled: sp.emptyWeight == null }, it ? t('inv.reweigh') : t('inv.book'));
      const form = h('form', { class: 'row inv-row' + (it ? ' is-done' : ''), onsubmit: (e) => {
        e.preventDefault();
        const g = parseWeight(input.value);
        if (g == null) { input.focus(); return; }
        busy(btn, async () => {
          const before = sp.remaining;
          const upd = await api('POST', `/api/spools/${sp.id}/weigh`, { gross: g, inventory: true });
          inv.items[sp.id] = { gross: g, before, after: upd.remaining, at: Date.now() };
          putSpool(upd);
          render();
          // Keep the flow going: jump to the next open spool.
          const next = root.querySelector('.inv-row:not(.is-done) input:not([disabled])');
          if (next) next.focus();
        });
      } },
        drawSpool(sp),
        h('div', {}, h('a', { class: 'nm', href: '#/spule/' + sp.id, style: 'color:inherit;text-decoration:none' }, nameOf(sp)), h('div', { class: 'vm' }, [subOf(sp), '#' + sp.id, sp.location].filter(Boolean).join(' · '))),
        h('div', { class: 'soll' }, tx('inv.book_value', { value: h('b', {}, gr(it ? it.before : sp.remaining)) }),
          sp.emptyWeight != null ? ' · ' + t('inv.empty_is', { weight: gr(sp.emptyWeight) }) : h('span', { class: 'err' }, ' · ' + t('inv.empty_missing'))),
        h('div', { class: 'unit', 'data-unit': wUnit }, input),
        it ? h('div', { class: 'delta', title: t('inv.delta_title') }, h('b', {}, gr(it.after)), ' ', h('span', { class: 'muted' }, signed(it.after - it.before))) : btn);
      if (it) form.append(h('button', { type: 'submit', hidden: true }));
      return form;
    });

    put(root, topBrand(),
      h('header', { class: 'pagehead' }, h('div', {}, h('h1', {}, t('nav.inventory')), h('p', { class: 'sum' }, t('inv.running', { time: dateTime(inv.startedAt) }))),
        h('div', { class: 'tools' }, h('button', { class: 'btn', type: 'button', onclick: (e) => finish(e.currentTarget) }, t('inv.finish')))),
      h('div', { class: 'inv-head page-narrow' },
        h('div', { class: 'count' }, `${done.length} / ${st.length} `, h('small', {}, t('inv.weighed_word') + (done.length ? ' · ' + t('inv.delta_so_far', { delta: signed(delta) }) : ''))),
        h('div', { class: 'bar gold', style: `--p:${st.length ? (done.length / st.length) * 100 : 0}` }, h('i'))),
      h('div', { class: 'chips', style: 'margin-bottom:14px' }, tab('offen', t('inv.tab_open', { n: st.length - done.length })), tab('gewogen', t('inv.tab_done', { n: done.length })), tab('alle', t('inv.tab_all'))),
      list.length ? h('div', { class: 'rows' }, rows)
        : h('p', { class: 'hint' }, filter === 'offen' ? t('inv.all_done', { weight: kg(st.reduce((a, s) => a + s.remaining, 0)) }) : t('inv.none_weighed')));
  }

  function render() {
    if (!state.loaded) { put(root, topBrand(), h('h1', {}, t('nav.inventory')), h('div', { class: 'skel s-strip', style: 'margin-top:20px' })); return; }
    if (state.inventory) running(); else idle();
  }
  render();
  return {
    update(what) {
      const a = document.activeElement;
      if (what !== 'all' && a && root.contains(a) && a.tagName === 'INPUT') return; // do not redraw under the user's fingers
      render();
    },
  };
}
