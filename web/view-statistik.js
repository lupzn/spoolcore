// Statistik: the page itself belongs to SpoolCore Pro and lives in pro/web. Without a licence this shell says
// what the page holds and where to unlock it; without the pro/ folder the page is not linked at all.
import { h, put } from './ui.js';
import { t } from './i18n.js';
import { state, topBrand } from './core.js';

export function mount(root) {
  let shown = null;
  const head = (sum) => [topBrand(), h('header', { class: 'pagehead' }, h('div', {}, h('h1', {}, t('nav.stats')), sum ? h('p', { class: 'sum' }, sum) : null))];

  async function update() {
    const pro = state.pro;
    const key = !pro ? 'wait' : pro.active ? 'pro' : 'locked';
    if (key === shown) return;
    shown = key;
    if (key === 'wait') { put(root, ...head(), h('div', { class: 'skel s-strip', style: 'margin-top:20px' })); return; }
    if (key === 'locked') {
      put(root, ...head(), h('div', { class: 'panel page-narrow st-locked' },
        h('p', {}, t('st.locked')),
        h('a', { class: 'btn primary', href: '#/einstellungen' }, t('st.unlock'))));
      return;
    }
    const view = await import('./pro/view-statistik.js');
    await view.render(root, head);
  }

  update();
  return { update(what) { if (what === 'pro' || what === 'all') update(); } };
}
