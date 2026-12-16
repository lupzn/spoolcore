// SpoolCore Pro licences: a payload signed with LUPZN's Ed25519 key, bound to one installation, checked offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifyLicense, TRUSTED_KEYS } from '../server/license.js';

const pair = () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return { privateKey, pub: publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64') };
};
const b64u = (buf) => Buffer.from(buf).toString('base64url');
function sign(privateKey, payload) {
  const body = 'SCL1.' + b64u(JSON.stringify(payload));
  return body + '.' + b64u(crypto.sign(null, Buffer.from(body), privateKey));
}

const LUPZN = pair();
const INSTALL = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const PAYLOAD = { p: 'spoolcore-pro', i: INSTALL, k: 'lk_123', a: 'act_456', t: '2026-12-14T10:00:00.000Z' };

test('a licence signed by LUPZN for this installation is accepted, and its payload comes back', () => {
  const r = verifyLicense(sign(LUPZN.privateKey, PAYLOAD), INSTALL, [LUPZN.pub]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.payload, PAYLOAD);
});

test('surrounding spaces and line breaks from copy and paste do not matter', () => {
  assert.equal(verifyLicense('  ' + sign(LUPZN.privateKey, PAYLOAD) + '\n', INSTALL, [LUPZN.pub]).ok, true);
});

test('a licence signed with any other key is refused', () => {
  const other = pair();
  assert.deepEqual(verifyLicense(sign(other.privateKey, PAYLOAD), INSTALL, [LUPZN.pub]), { ok: false, reason: 'signature' });
});

test('a changed payload breaks the signature', () => {
  const [head, , sig] = sign(LUPZN.privateKey, PAYLOAD).split('.');
  const forged = head + '.' + b64u(JSON.stringify({ ...PAYLOAD, i: 'someone-else' })) + '.' + sig;
  assert.deepEqual(verifyLicense(forged, 'someone-else', [LUPZN.pub]), { ok: false, reason: 'signature' });
});

test('a licence for another installation is refused', () => {
  assert.deepEqual(verifyLicense(sign(LUPZN.privateKey, PAYLOAD), 'ffff0000ffff0000ffff0000ffff0000', [LUPZN.pub]), { ok: false, reason: 'install' });
});

test('a licence for another product is refused', () => {
  assert.deepEqual(verifyLicense(sign(LUPZN.privateKey, { ...PAYLOAD, p: 'easydatasync' }), INSTALL, [LUPZN.pub]), { ok: false, reason: 'product' });
});

test('anything that is not a licence is refused without throwing', () => {
  for (const junk of [undefined, null, '', 'hello', 'SCL1.x.y', 'SCL2.' + b64u('{}') + '.' + b64u('x'), 'SCL1.' + b64u('not json') + '.' + b64u('x'), 'SCL1.' + b64u('"text"') + '.' + b64u('x')]) {
    assert.deepEqual(verifyLicense(junk, INSTALL, [LUPZN.pub]), { ok: false, reason: 'format' }, String(junk));
  }
});

test('the shipped build trusts exactly one well-formed Ed25519 key', () => {
  assert.equal(TRUSTED_KEYS.length, 1);
  assert.equal(Buffer.from(TRUSTED_KEYS[0], 'base64').length, 32);
});

// ---------- trial licences: a fixed end, x ----------
const TRIAL = { ...PAYLOAD, x: '2026-12-29T10:00:00.000Z' };

test('a trial licence counts until its end and says so', () => {
  const r = verifyLicense(sign(LUPZN.privateKey, TRIAL), INSTALL, [LUPZN.pub], Date.parse('2026-12-29T09:59:59.000Z'));
  assert.equal(r.ok, true);
  assert.equal(r.payload.x, TRIAL.x);
});

test('a trial licence past its end is refused as expired, its payload still readable', () => {
  const r = verifyLicense(sign(LUPZN.privateKey, TRIAL), INSTALL, [LUPZN.pub], Date.parse('2026-12-29T10:00:00.000Z'));
  assert.deepEqual(r, { ok: false, reason: 'expired', payload: TRIAL });
});

test('an end that is no date makes the licence unusable', () => {
  const r = verifyLicense(sign(LUPZN.privateKey, { ...PAYLOAD, x: 'soon' }), INSTALL, [LUPZN.pub], Date.parse('2026-12-15T00:00:00.000Z'));
  assert.equal(r.reason, 'format');
});

test('the end is signed: changing it breaks the licence', () => {
  const [head, , sig] = sign(LUPZN.privateKey, TRIAL).split('.');
  const longer = head + '.' + b64u(JSON.stringify({ ...TRIAL, x: '2099-01-01T00:00:00.000Z' })) + '.' + sig;
  assert.equal(verifyLicense(longer, INSTALL, [LUPZN.pub], Date.parse('2026-12-20T00:00:00.000Z')).reason, 'signature');
});
