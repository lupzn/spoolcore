// Einstellungen: theme, language, version and update check, the direct printer connection, SpoolCore Pro, support,
// legal notes and licences.
// Nothing here talks to the outside on its own: GitHub is asked only when the update button is pressed.
// Inside the Android app a section for the app itself joins in; the app answers through window.LupznApp.
import { h, api, put, num, busy, dateOnly, clock } from './ui.js';
import { t, lang, locale, LANGS, setLang } from './i18n.js';
import { units, setUnits, CURRENCIES, WEIGHTS } from './units.js';
import { state, topBrand, setPro } from './core.js';
import { newer } from './version.js';

const DONATE = 'https://www.paypal.com/donate/?hosted_button_id=X8MG6CZK2PETS';
const PRO = { buy: 'https://lupzn.de/spoolcore', trial: 'https://lupzn.de/spoolcore#pro', exchange: 'https://lupzn.de/spoolcore/lizenz' };
const LEGAL = { imprint: 'https://lupzn.de/impressum', privacy: 'https://lupzn.de/datenschutz' };
const THEMES = [['dark', 'set.theme_dark'], ['light', 'set.theme_light'], ['system', 'set.theme_system']];
const LANG_NAMES = { de: 'Deutsch', en: 'English' };
const WEIGHT_NAMES = { metric: 'g · kg', imperial: 'oz · lb' };

// Currency picker: the name in the interface language with its code, "Euro (EUR)".
function currencySelect() {
  let names = null;
  try { names = new Intl.DisplayNames([locale], { type: 'currency' }); } catch {}
  const sel = h('select', { 'aria-label': t('set.currency'), onchange: (ev) => setUnits({ currency: ev.target.value }) },
    CURRENCIES.map((c) => h('option', { value: c, selected: c === units.currency }, `${names?.of(c) || c} (${c})`)));
  return sel;
}

// What the Android app tells about itself. Older apps only know their version and server.
function appInfo() {
  const a = window.LupznApp;
  if (!a) return null;
  let s = {};
  try { if (typeof a.settings === 'function') s = JSON.parse(a.settings()); } catch { s = {}; }
  return {
    version: s.version || (typeof a.version === 'function' ? a.version() : ''),
    channel: s.channel || 'github', // every app before the Play Store build came from GitHub
    sound: s.sound !== false, vibrate: s.vibrate !== false, watch: typeof s.watch === 'boolean' ? s.watch : undefined,
    server: typeof a.server === 'function' ? a.server() : '',
    full: typeof a.settings === 'function',
  };
}

const out = (href, text, cls) => h('a', { href, target: '_blank', rel: 'noopener', class: cls }, text);

// One row: what it is and what it does on the left, the control on the right.
const row = (title, hint, control) => h('div', { class: 'set-row' },
  h('div', { class: 'set-label' }, h('h3', {}, title), hint ? h('p', { class: 'hint' }, hint) : null),
  h('div', { class: 'set-control' }, control));

function switcher(label, options, current, pick) {
  const box = h('div', { class: 'viewsw', role: 'group', 'aria-label': label });
  const draw = (value) => box.replaceChildren(...options.map(([key, text]) => h('button', {
    type: 'button', 'aria-pressed': String(key === value), onclick: () => { pick(key); draw(key); },
  }, text)));
  draw(current);
  return box;
}

export function mount(root) {
  let about = null;
  let check = { state: 'idle' };
  // Pro: status from the server, what was typed (kept across re-renders), and the last error.
  let pro = null;
  const typed = { key: '', licence: '', offline: false };
  let proError = { at: '', text: '' }; // at: 'key' or 'paste', so the message sits next to what caused it

  async function proCall(btn, at, method, url, body) {
    proError = { at: '', text: '' };
    await busy(btn, async () => {
      try { pro = { ...pro, ...(await api(method, url, body)) }; setPro(pro); typed.key = ''; typed.licence = ''; } catch (e) { proError = { at, text: e.message }; }
    });
    render();
  }

  // Not active: the key from the purchase mail, or the licence fetched elsewhere when the server has no internet.
  // Active: since when, the installation id, and a way to free it for another server.
  const proErrorAt = (at) => h('div', { 'aria-live': 'polite' }, proError.at === at ? h('p', { class: 'set-result bad' }, proError.text) : null);

  function proSection() {
    if (!pro || pro.available === false) return null; // a build without pro/ has nothing to unlock
    const head = [h('h2', { id: 'set-pro' }, t('set.pro'))];
    // A running trial shows the key form as well, so a bought key can take over before the trial ends.
    if (pro.active && !pro.until) {
      return h('section', { class: 'set-group', 'aria-labelledby': 'set-pro' }, ...head,
        h('p', { class: 'set-result ok set-pro-state' }, pro.since ? t('set.pro_active_since', { date: dateOnly(Date.parse(pro.since)) }) : t('set.pro_active')),
        h('dl', { class: 'set-facts' }, h('dt', {}, t('set.pro_install')), h('dd', {}, h('code', { class: 'set-id' }, pro.install))),
        row(t('set.pro_remove'), t('set.pro_remove_hint'),
          h('button', { class: 'btn danger', type: 'button', onclick: (ev) => { if (confirm(t('set.pro_remove_confirm'))) proCall(ev.currentTarget, 'remove', 'DELETE', '/api/pro/licence'); } }, t('set.pro_remove_btn'))), proErrorAt('remove'));
    }
    const key = h('input', { type: 'text', id: 'pro-key', value: typed.key, autocomplete: 'off', spellcheck: 'false', placeholder: t('set.pro_key_ph'), oninput: (ev) => { typed.key = ev.target.value; } });
    const paste = h('textarea', { id: 'pro-licence', rows: 3, spellcheck: 'false', value: typed.licence, oninput: (ev) => { typed.licence = ev.target.value; } });
    return h('section', { class: 'set-group', 'aria-labelledby': 'set-pro' }, ...head,
      pro.active ? h('p', { class: 'set-result ok set-pro-state' }, t('set.pro_trial_until', { date: dateOnly(Date.parse(pro.until)) }))
        : pro.expired ? h('p', { class: 'set-result bad set-pro-state' }, t('set.pro_trial_ended', { date: dateOnly(Date.parse(pro.until)) })) : null,
      pro.active ? h('p', { class: 'set-text' }, t('set.pro_trial_buy'), ' ', out(PRO.buy, t('set.pro_buy')))
        : h('p', { class: 'set-text' }, t('set.pro_text'), ' ', out(PRO.buy, t('set.pro_buy')), pro.until ? null : [' ', out(PRO.trial, t('set.pro_trial'))]),
      h('form', { class: 'set-pro-form', onsubmit: (ev) => { ev.preventDefault(); proCall(ev.submitter || ev.target.querySelector('button'), 'key', 'POST', '/api/pro/activate', { key: typed.key }); } },
        h('div', { class: 'field' }, h('label', { for: 'pro-key' }, t('set.pro_key')),
          h('div', { class: 'set-pro-line' }, key, h('button', { class: 'btn primary', type: 'submit' }, t('set.pro_activate'))))),
      proErrorAt('key'),
      h('details', { class: 'more', open: typed.offline, ontoggle: (ev) => { typed.offline = ev.target.open; } },
        h('summary', {}, t('set.pro_offline')),
        h('div', { class: 'inner' },
          h('p', { class: 'set-text' }, t('set.pro_offline_text'), ' ', out(PRO.exchange, 'lupzn.de/spoolcore/lizenz')),
          h('div', { class: 'field' }, h('span', {}, t('set.pro_install')), h('code', { class: 'set-cmd set-id' }, pro.install)),
          h('div', { class: 'field' }, h('label', { for: 'pro-licence' }, t('set.pro_paste')), paste),
          h('p', {}, h('button', { class: 'btn', type: 'button', onclick: (ev) => proCall(ev.currentTarget, 'paste', 'POST', '/api/pro/licence', { licence: typed.licence }) }, t('set.pro_paste_btn'))),
          proErrorAt('paste'))));
  }

  // Direct printer connection, for installations without Home Assistant. Its route answers only in the home network,
  // so on the public address the section stays away. The page never gets the access code back.
  let lan = null;
  const lanTyped = { host: '', serial: '', code: '', name: '', open: false };
  let lanError = '';
  let lanTimer = null;
  const lanFill = (st) => {
    lan = st;
    Object.assign(lanTyped, { host: st.host || '', name: st.name || '', serial: '', code: '' });
  };

  // While the connection is coming up, ask again now and then. With the form open nothing is redrawn under the cursor.
  function lanPoll() {
    clearTimeout(lanTimer);
    if (!lan || !(lan.state === 'connecting' || (lan.state === 'connected' && !lan.seenAt))) return;
    lanTimer = setTimeout(() => {
      if (!root.isConnected) return;
      api('GET', '/api/lan').then((st) => { lan = st; if (!lanTyped.open) render(); lanPoll(); }).catch(() => {});
    }, 2500);
  }

  async function lanCall(btn, method, body) {
    lanError = '';
    await busy(btn, async () => {
      try { lanFill(await api(method, '/api/lan', body)); lanTyped.open = false; } catch (e) { lanError = e.message; }
    });
    render();
    lanPoll();
  }

  function lanState() {
    if (lan.state === 'connected') return lan.seenAt
      ? h('span', { class: 'set-result ok' }, t('set.lan_connected', { time: clock(lan.seenAt) }))
      : h('span', { class: 'hint' }, t('set.lan_waiting'));
    if (lan.state === 'auth') return h('span', { class: 'set-result bad' }, t('set.lan_auth'));
    if (lan.state === 'lost') return h('span', { class: 'set-result bad' }, t('set.lan_lost'));
    return h('span', { class: 'hint' }, t('set.lan_connecting'));
  }

  function lanForm(on) {
    const input = (id, key, attrs) => h('input', { id, value: lanTyped[key], autocomplete: 'off', spellcheck: 'false', oninput: (ev) => { lanTyped[key] = ev.target.value; }, ...attrs });
    const field = (id, label, control, note) => h('div', { class: 'field' }, h('label', { for: id }, label), control, note ? h('small', {}, note) : null);
    return h('form', { class: 'set-lan-form', onsubmit: (ev) => {
      ev.preventDefault();
      const { host, serial, code, name } = lanTyped;
      lanCall(ev.submitter || ev.target.querySelector('[type=submit]'), 'PUT', { host, serial, code, name });
    } },
      field('lan-host', t('set.lan_host'), input('lan-host', 'host', { type: 'text', inputmode: 'url', required: true, placeholder: t('set.lan_host_ph') })),
      field('lan-serial', t('set.lan_serial'), input('lan-serial', 'serial', { type: 'text', autocapitalize: 'characters', required: !on,
        placeholder: on ? t('set.lan_serial_keep', { serial: lan.serial }) : '' }), t('set.lan_serial_hint')),
      field('lan-code', t('set.lan_code'), input('lan-code', 'code', { type: 'password', autocomplete: 'new-password', required: !on,
        placeholder: on ? t('set.lan_code_keep') : '' }), t('set.lan_code_hint')),
      field('lan-name', t('set.lan_name'), input('lan-name', 'name', { type: 'text', maxlength: 40, placeholder: t('set.lan_name_ph') })),
      h('div', { 'aria-live': 'polite' }, lanError ? h('p', { class: 'set-result bad' }, lanError) : null),
      h('p', {}, h('button', { class: 'btn primary', type: 'submit' }, t('set.lan_connect'))));
  }

  function lanSection() {
    if (!lan) return null;
    const on = lan.source != null;
    const facts = on ? h('dl', { class: 'set-facts' },
      h('dt', {}, t('set.lan_printer')), h('dd', {}, lan.name || t('set.lan_no_name')),
      h('dt', {}, t('set.lan_address')), h('dd', { class: 'set-server' }, lan.host),
      h('dt', {}, t('set.lan_serial')), h('dd', {}, h('code', { class: 'set-id' }, lan.serial)),
      h('dt', {}, t('set.lan_state')), h('dd', { 'aria-live': 'polite' }, lanState())) : null;
    let body;
    if (lan.source === 'env') body = [facts, h('p', { class: 'hint set-lan-env' }, t('set.lan_env'))];
    else if (!on) body = [lanForm(false)];
    else body = [facts,
      h('details', { class: 'more', open: lanTyped.open, ontoggle: (ev) => { lanTyped.open = ev.target.open; } },
        h('summary', {}, t('set.lan_change')), h('div', { class: 'inner' }, lanForm(true))),
      row(t('set.lan_remove'), t('set.lan_remove_hint'),
        h('button', { class: 'btn danger', type: 'button', onclick: (ev) => { if (confirm(t('set.lan_remove_confirm'))) lanCall(ev.currentTarget, 'DELETE'); } }, t('set.lan_remove_btn')))];
    return h('section', { class: 'set-group', 'aria-labelledby': 'set-lan' }, h('h2', { id: 'set-lan' }, t('set.lan')),
      h('p', { class: 'set-text' }, t('set.lan_text')),
      h('p', { class: 'hint set-lan-note' }, t('set.lan_untested')),
      ...body);
  }

  // What the last check found: a line under the label, or a full-width notice when a release is waiting.
  function updateLine() {
    switch (check.state) {
      case 'busy': return h('p', { class: 'hint' }, t('set.update_checking'));
      case 'current': return h('p', { class: 'set-result ok' }, t('set.update_current'));
      case 'none': return h('p', { class: 'hint' }, t('set.update_none'));
      case 'failed': return h('p', { class: 'set-result bad' }, t('set.update_failed'));
      case 'new': return h('p', { class: 'set-result ok' }, t('set.update_new', { version: check.version }));
      default: return h('p', { class: 'hint' }, t('set.update_hint'));
    }
  }
  const updateNotice = () => check.state === 'new' ? h('div', { class: 'set-result new' },
    h('p', {}, out(check.url, t('set.update_notes'))),
    h('p', { class: 'hint' }, t('set.update_how')),
    h('code', { class: 'set-cmd' }, 'git pull && docker compose up -d --build')) : null;

  async function runCheck() {
    if (!about) return;
    check = { state: 'busy' };
    render();
    try {
      const r = await fetch(`https://api.github.com/repos/${about.repo}/releases/latest`, { headers: { accept: 'application/vnd.github+json' } });
      if (r.status === 404) check = { state: 'none' };
      else if (!r.ok) check = { state: 'failed' };
      else {
        const rel = await r.json();
        const tag = String(rel.tag_name || '').replace(/^v/i, '');
        check = newer(rel.tag_name, about.version) ? { state: 'new', version: tag, url: rel.html_url } : { state: 'current' };
        const app = appInfo();
        if (app && app.channel === 'github') {
          const apk = (rel.assets || []).find((x) => /\.apk$/i.test(x.name || ''));
          check.app = newer(rel.tag_name, app.version) ? { version: tag, apk: apk?.browser_download_url || rel.html_url } : 'current';
        }
      }
    } catch {
      check = { state: 'failed' };
    }
    render();
  }

  // The app's own section: feedback after a scan, which stock it talks to, and where its updates come from.
  function appSection(app) {
    const onOff = [[true, t('set.on')], [false, t('set.off')]];
    let updates;
    if (app.channel === 'play') updates = h('p', { class: 'hint' }, t('set.app_play'));
    else if (check.app === 'current') updates = h('p', { class: 'set-result ok' }, t('set.app_current'));
    else if (check.app) updates = h('div', { class: 'set-result new' },
      h('p', {}, t('set.app_update_new', { version: check.app.version })),
      h('p', {}, out(check.app.apk, t('set.app_update_get'), 'btn')),
      h('p', { class: 'hint' }, t('set.app_update_how')));
    else updates = h('p', { class: 'hint' }, t('set.app_update_hint'));
    return h('section', { class: 'set-group', 'aria-labelledby': 'set-app' }, h('h2', { id: 'set-app' }, t('set.app')),
      h('dl', { class: 'set-facts' },
        h('dt', {}, t('set.app_version')), h('dd', { class: 'num' }, app.version || '…'),
        h('dt', {}, t('set.server')), h('dd', { class: 'set-server' }, app.server || '…')),
      app.full ? row(t('set.sound'), t('set.sound_hint'),
        switcher(t('set.sound'), onOff, app.sound, (v) => window.LupznApp.setSound(v))) : null,
      app.full ? row(t('set.vibrate'), t('set.vibrate_hint'),
        switcher(t('set.vibrate'), onOff, app.vibrate, (v) => window.LupznApp.setVibrate(v))) : null,
      // Apps from before 1.7 cannot watch for spool changes and do not name the setting.
      app.full && typeof app.watch === 'boolean' ? row(t('set.watch'), t('set.watch_hint'),
        switcher(t('set.watch'), onOff, app.watch, (v) => window.LupznApp.setWatch(v))) : null,
      app.full ? row(t('set.server_change'), t('set.server_hint'),
        h('button', { class: 'btn', type: 'button', onclick: () => window.LupznApp.changeServer() }, t('set.server_btn'))) : null,
      h('div', { class: 'set-row' }, h('div', { class: 'set-label', 'aria-live': 'polite' }, h('h3', {}, t('set.app_updates')), updates)));
  }

  function render() {
    const theme = window.spoolcoreTheme;
    const app = appInfo();
    const cat = state.catalog;
    const updateBtn = h('button', { class: 'btn', type: 'button', disabled: !about || check.state === 'busy', onclick: runCheck }, t('set.update_btn'));

    put(root, topBrand(),
      h('header', { class: 'pagehead' }, h('div', {}, h('h1', {}, t('nav.settings')), h('p', { class: 'sum' }, t('set.sum')))),
      h('div', { class: 'page-narrow settings' },
        h('section', { class: 'set-group', 'aria-labelledby': 'set-look' }, h('h2', { id: 'set-look' }, t('set.look')),
          theme ? row(t('set.theme'), t('set.theme_hint'),
            switcher(t('set.theme'), THEMES.map(([k, key]) => [k, t(key)]), theme.pref(), (k) => theme.set(k))) : null,
          row(t('lang.label'), t('set.lang_hint'),
            switcher(t('lang.label'), LANGS.map((l) => [l, LANG_NAMES[l]]), lang, (l) => setLang(l))),
          row(t('set.weight'), t('set.weight_hint'),
            switcher(t('set.weight'), WEIGHTS.map((w) => [w, WEIGHT_NAMES[w]]), units.weight, (w) => setUnits({ weight: w }))),
          row(t('set.currency'), t('set.currency_hint'), currencySelect())),

        h('section', { class: 'set-group', 'aria-labelledby': 'set-about' }, h('h2', { id: 'set-about' }, t('set.about')),
          h('dl', { class: 'set-facts' },
            h('dt', {}, t('set.version')), h('dd', { class: 'num' }, about ? about.version : '…'),
            h('dt', {}, t('set.catalog')), h('dd', {}, cat?.count ? t('set.catalog_value', { count: num(cat.count), vendors: cat.vendors }) : '…')),
          h('div', { class: 'set-row' },
            h('div', { class: 'set-label', 'aria-live': 'polite' }, h('h3', {}, t('set.update')), updateLine()),
            h('div', { class: 'set-control' }, updateBtn),
            updateNotice())),

        lanSection(),

        proSection(),

        app ? appSection(app) : null,

        h('section', { class: 'set-group', 'aria-labelledby': 'set-support' }, h('h2', { id: 'set-support' }, t('set.support')),
          h('p', { class: 'set-text' }, t('set.support_text')),
          h('p', {}, out(DONATE, t('set.donate'), 'btn'))),

        h('section', { class: 'set-group', 'aria-labelledby': 'set-legal' }, h('h2', { id: 'set-legal' }, t('set.legal')),
          h('p', { class: 'set-text' }, t('set.privacy_hint')),
          h('ul', { class: 'set-links' },
            h('li', {}, out(LEGAL.imprint, t('set.imprint'))),
            h('li', {}, out(LEGAL.privacy, t('set.privacy'))))),

        h('section', { class: 'set-group', 'aria-labelledby': 'set-licences' }, h('h2', { id: 'set-licences' }, t('set.licences')),
          h('ul', { class: 'set-licences' },
            h('li', {}, out(`https://github.com/${about?.repo || 'lupzn/spoolcore'}/blob/main/LICENSE`, 'SpoolCore'), ' ', h('span', {}, t('set.lic_spoolcore'))),
            h('li', {}, out('https://github.com/Donkie/Spoolman', 'Spoolman'), ' ', h('span', {}, t('set.lic_spoolman'))),
            h('li', {}, out('https://github.com/Donkie/SpoolmanDB', 'SpoolmanDB'), ' ', h('span', {}, t('set.lic_spoolmandb'))),
            h('li', {}, out('https://github.com/bambulab/BambuStudio', 'Bambu Studio'), ' ', h('span', {}, t('set.lic_bambu'))),
            h('li', {}, h('a', { href: 'fonts/licenses/OFL-orbitron.txt', target: '_blank', rel: 'noopener' }, 'Orbitron'), ', ',
              h('a', { href: 'fonts/licenses/OFL-rajdhani.txt', target: '_blank', rel: 'noopener' }, 'Rajdhani'), ', ',
              h('a', { href: 'fonts/licenses/OFL-inter.txt', target: '_blank', rel: 'noopener' }, 'Inter'), ' ', h('span', {}, t('set.lic_fonts')))))));
  }

  render();
  api('GET', '/api/about').then((a) => { about = a; render(); }).catch(() => {});
  api('GET', '/api/pro').then((p) => { pro = p; render(); }).catch(() => {});
  api('GET', '/api/lan').then((st) => { lanFill(st); render(); lanPoll(); }).catch(() => {});
  return { update(what) { if (what === 'all' || what === 'catalog') render(); } };
}
