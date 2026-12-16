// Pro state of this installation, kept in the data folder: a random installation id and the licence.
// The licence is checked offline (license.js). The only call outside is the one-time exchange of a Polar key,
// and only when someone presses the button for it.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { verifyLicense, TRUSTED_KEYS } from './license.js';
import { fail } from './i18n.js';

export const EXCHANGE_URL = 'https://lupzn.de/api/spoolcore/licence';

const REASON = { format: 'err.licence_format', signature: 'err.licence_signature', product: 'err.licence_product', install: 'err.licence_install', expired: 'err.licence_expired' };
const HOUR = 3600000;
const REFUSED = { key_invalid: 'err.licence_key_invalid', key_limit: 'err.licence_key_limit', key_product: 'err.licence_key_product', trial_used: 'err.licence_trial_used' };

function installId(file) {
  try {
    const id = fs.readFileSync(file, 'utf8').trim();
    if (/^[0-9a-f]{32}$/.test(id)) return id;
  } catch {}
  const id = crypto.randomBytes(16).toString('hex');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, id + '\n');
  return id;
}

export function openPro(dataDir, { keys = TRUSTED_KEYS, exchangeUrl = EXCHANGE_URL, fetchFn = globalThis.fetch, now = Date.now } = {}) {
  const licenceFile = path.join(dataDir, 'pro-licence');
  const clockFile = path.join(dataDir, 'pro-clock');
  const install = installId(path.join(dataDir, 'install-id'));

  // A trial licence ends at a fixed time. The latest time this installation has seen is kept, so setting the
  // clock back does not bring an ended trial back.
  let seen = 0, written = 0;
  try { seen = written = Number(fs.readFileSync(clockFile, 'utf8')) || 0; } catch {}
  const clock = () => {
    const t = now();
    if (t > seen) seen = t;
    if (seen - written > HOUR) { try { fs.writeFileSync(clockFile, String(seen) + '\n'); written = seen; } catch {} }
    return seen;
  };

  // The stored licence, also an ended trial (the page says when it ended). Whether it counts is asked each time.
  let licence = null;
  try {
    const r = verifyLicense(fs.readFileSync(licenceFile, 'utf8'), install, keys, clock());
    if (r.ok || r.reason === 'expired') licence = r.payload;
  } catch {}
  const active = () => !!licence && (licence.x === undefined || clock() < Date.parse(licence.x));

  const status = () => {
    const on = active();
    const s = { install, active: on, since: on ? licence.t || null : null };
    if (licence?.x !== undefined) { s.until = licence.x; if (!on) s.expired = true; }
    return s;
  };

  function useLicence(text) {
    const r = verifyLicense(text, install, keys, clock());
    if (!r.ok) throw fail(400, REASON[r.reason]);
    fs.writeFileSync(licenceFile, String(text).trim() + '\n', { mode: 0o600 });
    licence = r.payload;
    return status();
  }

  async function activate(key) {
    const k = String(key ?? '').trim();
    if (!k) throw fail(400, 'err.licence_key_missing');
    let res;
    try {
      res = await fetchFn(exchangeUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ key: k, install }),
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      throw fail(502, 'err.licence_offline');
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw REFUSED[body?.error] ? fail(400, REFUSED[body.error]) : fail(502, 'err.licence_exchange');
    if (typeof body?.licence !== 'string') throw fail(502, 'err.licence_exchange');
    return useLicence(body.licence);
  }

  function remove() {
    fs.rmSync(licenceFile, { force: true });
    licence = null;
    return status();
  }

  return { status, active, useLicence, activate, remove };
}
