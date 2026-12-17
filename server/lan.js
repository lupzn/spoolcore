// The direct LAN connection to one Bambu Lab printer, for installations without Home Assistant.
// Set either by environment variables (BAMBU_HOST, BAMBU_SERIAL, BAMBU_ACCESS_CODE, BAMBU_NAME), which then win and
// are read-only in the page, or in the settings, stored in the data folder with owner-only rights.
// The access code never leaves the server again; the page sees the serial number's last four characters only.
import fs from 'node:fs';
import path from 'node:path';
import { watchPrinter, printerId } from './bambu-lan.js';
import { fail } from './i18n.js';

const HOST = /^[A-Za-z0-9.-]{1,253}$|^\[?[0-9A-Fa-f:]{2,39}\]?$/;
const SERIAL = /^[A-Z0-9]{8,24}$/;
const CODE = /^[A-Za-z0-9]{4,16}$/;

function clean(body, stored) {
  const host = String(body?.host ?? '').trim();
  // Empty serial or code keep what is stored: the page never sees the code and shows only the serial's last characters.
  const serial = String(body?.serial ?? '').trim().toUpperCase() || (stored ? stored.serial : '');
  const typed = String(body?.code ?? '').trim();
  const name = String(body?.name ?? '').trim().slice(0, 40);
  if (!HOST.test(host)) throw fail(400, 'err.lan_host');
  if (!SERIAL.test(serial)) throw fail(400, 'err.lan_serial');
  const code = typed || (stored && stored.serial === serial ? stored.code : '');
  if (!CODE.test(code)) throw fail(400, 'err.lan_code');
  return { host, serial, code, name };
}

function fromEnv(env) {
  if (!env.BAMBU_HOST || !env.BAMBU_SERIAL || !env.BAMBU_ACCESS_CODE) return null;
  return { host: env.BAMBU_HOST, serial: String(env.BAMBU_SERIAL).toUpperCase(), code: env.BAMBU_ACCESS_CODE, name: env.BAMBU_NAME || '' };
}

// onReport gets every report in the blueprint's format; log(key, vars, isError) words what happens in the server log.
// trace(msg), if given, gets every raw message from the printer (diagnostics for printers nobody has tested yet).
// file names the stored connection (further printers of SpoolCore Pro have their own, see lans.js); useEnv says
// whether the BAMBU_* environment variables may set it (only the first connection).
export function openLan(dataDir, { env = process.env, watch = watchPrinter, onReport = () => {}, log = () => {}, trace = null, file: name = 'printer-lan.json', useEnv = true } = {}) {
  const file = path.join(dataDir, name);
  let cfg = null, source = null, run = null, state = 'off', seenAt = null, lost = false;

  const read = () => {
    try {
      const c = JSON.parse(fs.readFileSync(file, 'utf8'));
      return c && c.host && c.serial && c.code ? c : null;
    } catch { return null; }
  };

  function start() {
    run?.stop();
    run = null;
    state = cfg ? 'connecting' : 'off';
    seenAt = null;
    lost = false;
    if (!cfg) return;
    const mine = {};
    // Who the reports of this connection are about, once one came through.
    let printer = null;
    run = watch({
      ...cfg,
      ...(trace ? { onRaw: trace } : {}),
      onReport: (body) => { if (run !== mine.run) return; seenAt = Date.now(); printer = body.printer || null; onReport(body); },
      onStatus: (s, detail) => {
        if (run !== mine.run) return; // a stopped connection may still say goodbye
        if (s === 'connected') { state = 'connected'; lost = false; log('log.lan_connected', { host: cfg.host }); }
        else if (s === 'auth') { state = 'auth'; log('log.lan_auth', {}, true); }
        else if (s === 'closed' && state !== 'auth') {
          state = 'lost';
          if (!lost) {
            lost = true;
            log('log.lan_lost', {}, true);
            // The printer is off or out of reach. Without this the stock would go on showing the last report as
            // current, and would not know that the next one comes from a printer that is starting up.
            if (printer) onReport({ status: 'offline', printer });
          }
        }
        else if (s === 'nofile') log('log.lan_nofile', {}, true);
        else if (s === 'file') log('log.lan_file', { reason: String(detail) }, true);
      },
    });
    mine.run = run;
  }

  function status() {
    if (!cfg) return { source: null, state: 'off' };
    return { source, state, host: cfg.host, name: cfg.name || '', serial: '…' + cfg.serial.slice(-4), printerId: printerId(cfg.serial), seenAt };
  }

  function save(body) {
    if (source === 'env') throw fail(409, 'err.lan_env');
    const next = clean(body, cfg);
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(next), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
    cfg = next;
    source = 'settings';
    start();
    return status();
  }

  function remove() {
    if (source === 'env') throw fail(409, 'err.lan_env');
    fs.rmSync(file, { force: true });
    cfg = null;
    source = null;
    start();
    return status();
  }

  const fromEnvCfg = useEnv ? fromEnv(env) : null;
  if (fromEnvCfg) { cfg = fromEnvCfg; source = 'env'; }
  else if ((cfg = read())) source = 'settings';
  start();

  // The full serial number, for the server only (lans.js refuses the same printer twice).
  const serialOf = () => cfg?.serial || null;
  return { status, save, remove, serialOf, stop: () => { run?.stop(); run = null; } };
}
