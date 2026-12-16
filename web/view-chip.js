// Chip: what the Android app shows after reading the NFC chip of a Bambu Lab roll.
// The native side calls window.__lupznTag(payload); this view asks the server which spool that is.
import { h, icon, gr, num, pct, api, toast, busy, put, spoolEl, pickSpool } from './ui.js';
import { state, refreshSpools, drawSpool, nameOf, subOf, isOpened, isLow, slotName, topBrand } from './core.js';
import { t, tn, tx, lang, hasText, DICTS } from './i18n.js';

export const inApp = () => typeof window.LupznApp !== 'undefined';
let last = null; // { payload, result?, error? }
// The APK: from this server when it holds one, otherwise from the latest GitHub release.
let apkHref = 'https://github.com/lupzn/spoolcore/releases/latest';
const waiters = new Set();

// Diagnostics: the phone is never on a cable, so the page reports chip events to the server log.
function note(e, d) {
  if (!inApp()) return;
  api('POST', '/api/app/log', { src: 'web', v: window.LupznApp.version?.() || '', events: [{ t: Date.now(), e, d: String(d ?? '') }] }).catch(() => {});
}
function redraw() {
  for (const fn of waiters) {
    try { fn(); } catch (e) { note('render failed', e.message); throw e; }
  }
}

// Why a read failed, in the language of the page. The app sends a code (too_short, not_bambu, no_mifare, no_keys)
// next to its own wording; apps up to 1.5 sent only the German sentence, which is matched back to its code here.
const ERRORS = ['too_short', 'not_bambu', 'no_mifare', 'no_keys'];
function errorText(payload) {
  const code = ERRORS.includes(payload.code) ? payload.code : ERRORS.find((c) => DICTS.de['chip.err.' + c] === payload.error);
  return code && hasText('chip.err.' + code) ? t('chip.err.' + code, { detail: payload.detail || '' }) : String(payload.error || payload.code);
}

// Called by the Android app for every chip it reads.
export async function onTag(payload) {
  const mine = (last = { payload });
  if (payload?.error || payload?.code) mine.error = errorText(payload);
  note('tag', `${mine.error ? 'error: ' + (payload.code || payload.error) : payload?.sticker ? 'sticker' : 'tray ' + String(payload?.trayUid || '').slice(0, 8)} at ${location.hash || '#/'}, view mounted: ${waiters.size}`);
  redraw();
  if (mine.error) return;
  const t0 = Date.now();
  try {
    // An NFC sticker (SpoolCore Pro) is looked up by its UID; a Bambu Lab chip by what it says about the roll.
    mine.result = payload.sticker ? await api('POST', '/api/pro/sticker', { uid: payload.sticker }) : await api('POST', '/api/nfc/scan', payload);
    note('scan', `${mine.result.status}${mine.result.spool ? ' #' + mine.result.spool.id : ''} in ${Date.now() - t0} ms`);
  } catch (e) {
    if (payload.sticker && e.status === 402) mine.locked = true; // a sticker, but Pro is not unlocked
    else if (payload.sticker && e.status === 404) mine.error = errorText({ code: 'no_mifare' }); // a build without pro/
    else mine.error = e.message;
    note('scan failed', e.message);
  }
  if (last === mine) redraw();
}

const fill = (sp) => t('chip.fill', { rest: num(sp.remaining), net: num(sp.net), percent: pct(Math.round((sp.remaining / (sp.net || 1)) * 100)) });

export function mount(root) {
  const again = () => render();
  waiters.add(again);

  function big(sp, lead) {
    return h('div', { class: 'chip-hit' },
      h('p', { class: 'chip-lead' }, lead),
      h('div', { class: 'chip-no' }, '#' + sp.id),
      h('div', { class: 'chip-art' }, drawSpool(sp, { label: t('chip.fill_label') })),
      h('h2', {}, nameOf(sp)),
      h('p', { class: 'vm' }, subOf(sp)),
      h('p', { class: 'chip-rest' }, fill(sp)),
      h('div', { class: 'chips', style: 'justify-content:center' },
        isLow(sp) ? h('span', { class: 'tag low' }, t('state.low')) : isOpened(sp) ? h('span', { class: 'tag' }, t('state.opened')) : h('span', { class: 'tag ok' }, t('state.full')),
        sp.slot ? h('span', { class: 'tag live' }, t('pult.in_slot', { slot: slotName(sp.slot) })) : null),
      h('div', { class: 'rowline', style: 'justify-content:center;margin-top:8px' },
        h('a', { class: 'btn primary', href: '#/spule/' + sp.id }, t('chip.open')),
        h('a', { class: 'btn', href: '#/' }, t('chip.to_stock'))));
  }

  async function link(btn, spoolId, uid) {
    await busy(btn, async () => {
      const sp = await api('POST', '/api/nfc/link', { spoolId, trayUid: uid });
      await refreshSpools();
      last.result = { ...last.result, status: 'known', spool: sp, justLinked: true };
      toast(t('chip.linked_toast', { id: sp.id }));
      render();
    });
  }

  async function linkSticker(btn, uid) {
    // Any spool without a Bambu Lab chip can take a sticker; one that already has a sticker gets the new one.
    const choices = state.spools.filter((sp) => !sp.archived && (!sp.rfid || sp.sticker));
    const id = await pickSpool({ title: t('chip.sticker_pick_title'), spools: choices, draw: (sp) => drawSpool(sp), empty: t('chip.sticker_none') });
    if (id == null) return;
    await busy(btn, async () => {
      const sp = await api('POST', '/api/pro/sticker/link', { uid, spoolId: id });
      await refreshSpools();
      last.result = { status: 'known', sticker: uid, spool: sp, justLinked: true };
      toast(t('chip.sticker_linked', { id: sp.id }));
      render();
    });
  }

  function render() {
    const head = h('header', { class: 'pagehead' }, h('div', {}, h('h1', {}, t('chip.title')),
      h('p', { class: 'sum' }, t('chip.sum'))));
    if (!last) {
      put(root, topBrand(), head, inApp()
        ? h('div', { class: 'chip-wait' }, h('div', { class: 'chip-ring' }, icon('chip')), h('p', {}, t('chip.ready')),
            h('p', { class: 'hint' }, t('chip.where')))
        : h('div', { class: 'notice gold page-narrow' }, icon('chip'), h('span', {}, tx('chip.browser', {
            download: h('a', { href: apkHref }, t('chip.download')),
            connect: h('a', { href: 'spoolcore://connect?server=' + encodeURIComponent(location.origin + location.pathname) }, t('chip.connect')) }))));
      return;
    }
    if (last.error) {
      put(root, topBrand(), head, h('div', { class: 'notice warn page-narrow' }, icon('warn'), h('span', {}, last.error)),
        h('p', { class: 'hint', style: 'margin-top:14px' }, t('chip.retry')));
      return;
    }
    if (last.locked) {
      put(root, topBrand(), head, h('div', { class: 'notice gold page-narrow' }, icon('chip'), h('span', {}, t('chip.sticker_locked'))),
        h('p', { style: 'margin-top:16px' }, h('a', { class: 'btn primary', href: '#/einstellungen' }, t('st.unlock'))));
      return;
    }
    if (!last.result) { put(root, topBrand(), head, h('div', { class: 'skel s-strip' })); return; }
    const r = last.result, f = r.filament;
    if (r.sticker) {
      if (r.status === 'known') { put(root, topBrand(), head, big(r.spool, r.justLinked ? t('chip.linked_lead') : t('chip.known_lead'))); return; }
      put(root, topBrand(), head,
        h('div', { class: 'notice page-narrow' }, icon('chip'), h('span', {}, t('chip.sticker_new'))),
        h('p', { style: 'margin-top:16px' }, h('button', { class: 'btn primary', type: 'button', onclick: (e) => linkSticker(e.currentTarget, r.sticker) }, t('chip.sticker_pick'))),
        h('p', { class: 'hint', style: 'margin-top:10px' }, t('chip.sticker_hint')));
      return;
    }
    const what = f ? `${f.line} ${f.name} (${f.code})` : r.chip.type || t('chip.unknown_filament');
    if (r.status === 'known') {
      put(root, topBrand(), head, big(r.spool, r.justLinked ? t('chip.linked_lead') : t('chip.known_lead')));
      return;
    }
    const sw = f ? spoolEl({ color: f.color, colors: f.colors, colorDir: 'coaxial' }, { frac: 1, pct: false }) : r.chip.color ? spoolEl({ color: r.chip.color }, { frac: 1, pct: false }) : null;
    const newHref = '#/neu?' + new URLSearchParams(f ? { pick: f.catalogId, tag: r.trayUid } : { tag: r.trayUid, material: 'PLA', vendor: 'Bambu Lab', near: r.chip.color || '' });
    const chipLine = h('div', { class: 'picked page-narrow' }, h('div', {}, sw), h('div', {}, h('h2', {}, f ? [f.name, h('span', { class: 'code' }, f.code)] : what),
      h('p', { class: 'vm' }, f ? `Bambu Lab · ${f.line}` : t('chip.not_in_catalog')),
      r.chip.made ? h('p', { class: 'hint' }, t('chip.made', { date: r.chip.made.replace(/_/g, lang === 'de' ? '.' : '-').slice(0, 10) })) : null));
    if (r.status === 'match') {
      const c = r.candidates;
      put(root, topBrand(), head, chipLine,
        h('h2', { style: 'margin:22px 0 10px' }, tn('chip.match', c.length)),
        c.length > 1 ? h('p', { class: 'hint', style: 'margin-bottom:10px' }, t('chip.tip')) : null,
        h('div', { class: 'rows page-narrow' }, c.map((sp) => {
          const btn = h('button', { class: 'btn small primary', type: 'button', onclick: (e) => link(e.currentTarget, sp.id, r.trayUid) }, t('chip.this_is', { id: sp.id }));
          return h('div', { class: 'row', style: 'grid-template-columns:48px minmax(0,1fr) auto' }, drawSpool(sp),
            h('div', {}, h('div', { class: 'nm' }, '#' + sp.id + ' · ' + (isOpened(sp) ? t('state.opened') : t('state.full'))), h('div', { class: 'vm' }, fill(sp) + (sp.location ? ' · ' + sp.location : ''))), btn);
        })),
        h('p', { style: 'margin-top:16px' }, h('a', { class: 'btn', href: newHref }, t('chip.none_of'))));
      return;
    }
    put(root, topBrand(), head, chipLine,
      h('div', { class: 'notice page-narrow', style: 'margin-top:18px' }, icon('chip'), h('span', {}, t('chip.new'))),
      h('p', { style: 'margin-top:16px' }, h('a', { class: 'btn primary', href: newHref }, t('chip.add_now'))));
  }

  render();
  if (!inApp()) api('GET', '/api/about').then((a) => { if (a.apk) { apkHref = 'app/spoolcore.apk'; if (!last) render(); } }).catch(() => {});
  return { update() { if (last?.result) render(); }, unmount() { waiters.delete(again); } };
}
