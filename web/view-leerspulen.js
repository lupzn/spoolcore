// Leerspulen: the library of weighed empty spools.
import { h, gr, parseWeight, decWeight, wUnit, api, toast, busy, spoolEl, put } from './ui.js';
import { t, tn } from './i18n.js';
import { state, refreshSpools, topBrand, KINDS, emit } from './core.js';

const kindSelect = (value) => {
  const el = h('select', { 'aria-label': t('em.kind_label') }, Object.entries(KINDS).map(([k, text]) => h('option', { value: k }, text)));
  el.value = value || 'plastic';
  return el;
};
const draw = (e) => spoolEl({ color: '0B0F26' }, { frac: 0, pct: false, kind: e.kind, tone: e.color });

export function mount(root) {
  function row(e) {
    const used = state.spools.filter((s) => s.emptyId === e.id).length;
    const weight = h('input', { type: 'text', inputmode: 'decimal', value: decWeight(e.weight), 'aria-label': t('em.weight_of', { name: e.name }) });
    const saveBtn = h('button', { class: 'btn small', type: 'submit', hidden: true }, t('action.save'));
    weight.addEventListener('input', () => { const w = parseWeight(weight.value); saveBtn.hidden = w == null || weight.value === decWeight(e.weight); });
    const delBtn = h('button', { class: 'btn small danger', type: 'button' }, t('action.remove'));
    let armed = false;
    delBtn.addEventListener('click', () => {
      if (!armed) { armed = true; delBtn.textContent = t('em.really'); setTimeout(() => { armed = false; delBtn.textContent = t('action.remove'); }, 4000); return; }
      busy(delBtn, async () => { await api('DELETE', '/api/empties/' + e.id); state.empties = state.empties.filter((x) => x.id !== e.id); await refreshSpools(); toast(t('em.removed')); render(); });
    });
    return h('form', { class: 'row em-row', onsubmit: (ev) => {
      ev.preventDefault();
      const w = parseWeight(weight.value);
      if (w == null) return;
      busy(saveBtn, async () => {
        const r = await api('PATCH', '/api/empties/' + e.id, { weight: w });
        Object.assign(e, r.empty);
        if (r.updated) await refreshSpools();
        toast(r.updated ? tn('em.saved_n', r.updated, { weight: gr(w) }) : t('em.saved'));
        render();
      });
    } },
      draw(e),
      h('div', {}, h('div', { class: 'nm' }, e.name), h('div', { class: 'vm' }, [e.vendor, KINDS[e.kind], used ? tn('em.used_on', used) : t('em.unused')].filter(Boolean).join(' · '))),
      h('div', { class: 'kind' }, h('span', { class: 'tag' + (e.verified ? ' ok' : '') }, e.verified ? t('em.verified') : t('em.reference'))),
      h('div', { class: 'unit', 'data-unit': wUnit }, weight),
      h('div', { class: 'acts rowline' }, saveBtn, delBtn));
  }

  function render() {
    const name = h('input', { type: 'text', placeholder: t('em.name_ph'), required: true });
    const vendor = h('input', { type: 'text', placeholder: t('ph.optional') });
    const kind = kindSelect('plastic');
    const color = h('input', { type: 'color', value: '#D4A544', 'aria-label': t('em.color_label'), hidden: true });
    kind.addEventListener('change', () => { color.hidden = kind.value !== 'printed'; });
    const weight = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0', required: true });
    const addBtn = h('button', { class: 'btn primary', type: 'submit' }, t('action.add'));
    const form = h('form', { class: 'em-form panel', onsubmit: (ev) => {
      ev.preventDefault();
      const w = parseWeight(weight.value);
      if (!name.value.trim()) { toast(t('em.need_name'), { kind: 'bad' }); name.focus(); return; }
      if (w == null) { toast(t('em.need_weight'), { kind: 'bad' }); weight.focus(); return; }
      busy(addBtn, async () => {
        const e = await api('POST', '/api/empties', { name: name.value, vendor: vendor.value, kind: kind.value, weight: w, color: kind.value === 'printed' ? color.value : null });
        state.empties.push(e);
        toast(t('em.added', { name: e.name, weight: gr(e.weight) }));
        render();
      });
    } },
      h('label', { class: 'field wide' }, h('span', {}, t('field.name')), name),
      h('label', { class: 'field' }, h('span', {}, t('field.vendor')), vendor),
      h('div', { class: 'field' }, h('span', {}, t('em.kind')), h('div', { class: 'rowline', style: 'flex-wrap:nowrap' }, kind, color)),
      h('label', { class: 'field' }, h('span', {}, t('em.weight')), h('div', { class: 'unit', 'data-unit': wUnit }, weight)),
      addBtn);

    put(root, topBrand(),
      h('header', { class: 'pagehead' }, h('div', {}, h('h1', {}, t('nav.empties')),
        h('p', { class: 'sum' }, t('em.sum')))),
      h('div', { class: 'page-narrow', style: 'max-width:980px' }, form,
        h('section', { class: 'section' }, h('h2', {}, t('em.saved_title')),
          state.empties.length ? h('div', { class: 'rows' }, state.empties.map(row))
            : h('p', { class: 'hint' }, t('em.none')))));
  }

  render();
  return { update(what) { if (what === 'all') render(); } };
}
