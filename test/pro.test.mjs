// Pro state of one installation: its id, the stored licence, and the one-time exchange of a Polar key for a licence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openPro } from '../server/pro.js';

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const KEYS = [publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64')];
const b64u = (v) => Buffer.from(v).toString('base64url');
const sign = (payload) => {
  const body = 'SCL1.' + b64u(JSON.stringify(payload));
  return body + '.' + b64u(crypto.sign(null, Buffer.from(body), privateKey));
};
const licenceFor = (install) => sign({ p: 'spoolcore-pro', i: install, k: 'lk_1', a: 'act_1', t: '2026-12-14T10:00:00.000Z' });

function withDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spoolcore-pro-'));
  return Promise.resolve(fn(dir)).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}
const answer = (status, body) => async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('a new installation gets a random id that survives a restart, and starts without Pro', () => withDir((dir) => {
  const pro = openPro(dir, { keys: KEYS });
  assert.match(pro.status().install, /^[0-9a-f]{32}$/);
  assert.equal(pro.status().active, false);
  assert.equal(openPro(dir, { keys: KEYS }).status().install, pro.status().install);
}));

test('a pasted licence for this installation switches Pro on and is still there after a restart', () => withDir((dir) => {
  const pro = openPro(dir, { keys: KEYS });
  const s = pro.useLicence(licenceFor(pro.status().install));
  assert.deepEqual(s, { install: pro.status().install, active: true, since: '2026-12-14T10:00:00.000Z' });
  assert.equal(pro.active(), true);
  assert.equal(openPro(dir, { keys: KEYS }).active(), true);
}));

test('a licence for another installation is refused and nothing is stored', () => withDir((dir) => {
  const pro = openPro(dir, { keys: KEYS });
  assert.throws(() => pro.useLicence(licenceFor('ffff0000ffff0000ffff0000ffff0000')), { status: 400, key: 'err.licence_install' });
  assert.throws(() => pro.useLicence('not a licence'), { status: 400, key: 'err.licence_format' });
  assert.equal(openPro(dir, { keys: KEYS }).active(), false);
}));

test('a stored licence that no longer verifies is ignored at start', () => withDir((dir) => {
  const pro = openPro(dir, { keys: KEYS });
  pro.useLicence(licenceFor(pro.status().install));
  const other = crypto.generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
  assert.equal(openPro(dir, { keys: [other] }).active(), false);
}));

test('activating sends the key and the installation id to the exchange once and keeps the licence it returns', () => withDir(async (dir) => {
  let sent;
  const fetchFn = async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return answer(200, { licence: licenceFor(JSON.parse(init.body).install) })(); };
  const pro = openPro(dir, { keys: KEYS, fetchFn, exchangeUrl: 'https://exchange.example/licence' });
  const s = await pro.activate('  POLAR-KEY-123  ');
  assert.equal(s.active, true);
  assert.deepEqual(sent, { url: 'https://exchange.example/licence', body: { key: 'POLAR-KEY-123', install: pro.status().install } });
}));

test('what the exchange refuses comes back as a worded error, and Pro stays off', () => withDir(async (dir) => {
  const cases = [
    [404, { error: 'key_invalid' }, 400, 'err.licence_key_invalid'],
    [403, { error: 'key_limit' }, 400, 'err.licence_key_limit'],
    [400, { error: 'key_product' }, 400, 'err.licence_key_product'],
    [403, { error: 'trial_used' }, 400, 'err.licence_trial_used'],
    [500, { error: 'whatever' }, 502, 'err.licence_exchange'],
  ];
  for (const [status, body, wantStatus, wantKey] of cases) {
    const pro = openPro(dir, { keys: KEYS, fetchFn: answer(status, body) });
    await assert.rejects(pro.activate('K'), { status: wantStatus, key: wantKey });
    assert.equal(pro.active(), false);
  }
  const offline = openPro(dir, { keys: KEYS, fetchFn: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(offline.activate('K'), { status: 502, key: 'err.licence_offline' });
  await assert.rejects(offline.activate('   '), { status: 400, key: 'err.licence_key_missing' });
}));

test('a licence from the exchange that does not verify is not kept', () => withDir(async (dir) => {
  const pro = openPro(dir, { keys: KEYS, fetchFn: answer(200, { licence: licenceFor('someone-else-entirely-000000000') }) });
  await assert.rejects(pro.activate('K'), { status: 400, key: 'err.licence_install' });
  assert.equal(pro.active(), false);
}));

test('removing the licence switches Pro off for good', () => withDir((dir) => {
  const pro = openPro(dir, { keys: KEYS });
  pro.useLicence(licenceFor(pro.status().install));
  assert.equal(pro.remove().active, false);
  assert.equal(openPro(dir, { keys: KEYS }).active(), false);
}));

// ---------- trial licences ----------
const trialFor = (install, until) => sign({ p: 'spoolcore-pro', i: install, k: 'lk_t', a: 'act_t', t: '2026-12-15T10:00:00.000Z', x: until });
const DAY = 86400000;

test('a trial licence switches Pro on and names its end', () => withDir((dir) => {
  let now = Date.parse('2026-12-15T10:00:00.000Z');
  const pro = openPro(dir, { keys: KEYS, now: () => now });
  const s = pro.useLicence(trialFor(pro.status().install, '2026-12-29T10:00:00.000Z'));
  assert.deepEqual(s, { install: pro.status().install, active: true, since: '2026-12-15T10:00:00.000Z', until: '2026-12-29T10:00:00.000Z' });
  assert.equal(pro.active(), true);
}));

test('when the trial ends Pro goes off by itself, without a restart, and the page learns why', () => withDir((dir) => {
  let now = Date.parse('2026-12-15T10:00:00.000Z');
  const pro = openPro(dir, { keys: KEYS, now: () => now });
  pro.useLicence(trialFor(pro.status().install, '2026-12-29T10:00:00.000Z'));
  now += 14 * DAY;
  assert.equal(pro.active(), false);
  assert.deepEqual(pro.status(), { install: pro.status().install, active: false, since: null, until: '2026-12-29T10:00:00.000Z', expired: true });
  // and after a restart too
  const again = openPro(dir, { keys: KEYS, now: () => now });
  assert.equal(again.active(), false);
  assert.equal(again.status().expired, true, 'after a restart the page still learns that the trial ended');
}));

test('an expired trial cannot be pasted in again', () => withDir((dir) => {
  const now = Date.parse('2027-01-10T10:00:00.000Z');
  const pro = openPro(dir, { keys: KEYS, now: () => now });
  assert.throws(() => pro.useLicence(trialFor(pro.status().install, '2026-12-29T10:00:00.000Z')), { status: 400, key: 'err.licence_expired' });
}));

test('setting the clock back does not bring an ended trial back', () => withDir((dir) => {
  let now = Date.parse('2026-12-15T10:00:00.000Z');
  const pro = openPro(dir, { keys: KEYS, now: () => now });
  pro.useLicence(trialFor(pro.status().install, '2026-12-29T10:00:00.000Z'));
  now = Date.parse('2027-01-05T10:00:00.000Z');
  assert.equal(pro.active(), false);
  now = Date.parse('2026-12-20T10:00:00.000Z'); // clock set back by hand
  assert.equal(pro.active(), false);
  assert.equal(openPro(dir, { keys: KEYS, now: () => now }).active(), false, 'also after a restart');
}));

test('a bought licence replaces a running trial and has no end', () => withDir((dir) => {
  let now = Date.parse('2026-12-20T10:00:00.000Z');
  const pro = openPro(dir, { keys: KEYS, now: () => now });
  pro.useLicence(trialFor(pro.status().install, '2026-12-29T10:00:00.000Z'));
  const s = pro.useLicence(licenceFor(pro.status().install));
  assert.equal(s.until, undefined);
  now += 400 * DAY;
  assert.equal(pro.active(), true);
}));
