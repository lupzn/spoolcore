// SpoolCore Pro licences. A licence is "SCL1.<payload>.<signature>": the payload is base64url JSON, the signature an
// Ed25519 signature by LUPZN over "SCL1.<payload>". The check runs offline; nothing is sent anywhere.
// Payload: p product, i installation id, k Polar licence key id, a Polar activation id, t time of issue,
// x (trial licences only) the end, as an ISO date. Past its end a licence is refused as expired.
import crypto from 'node:crypto';

export const PRODUCT = 'spoolcore-pro';

// LUPZN's public licence key. Only LUPZN holds the private half.
export const TRUSTED_KEYS = ['iQf9tELAqNecwhYa5Iri51d5+PD2PMrTRxV3qfm8Lq4='];

const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const publicKey = (raw) => crypto.createPublicKey({ key: Buffer.concat([SPKI_PREFIX, Buffer.from(raw, 'base64')]), format: 'der', type: 'spki' });

function decode(part) {
  try {
    const v = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

// { ok: true, payload } or { ok: false, reason } with reason format, signature, product, install or expired
// (then with the payload, so the caller can say when it ended).
export function verifyLicense(text, installId, keys = TRUSTED_KEYS, now = Date.now()) {
  const parts = typeof text === 'string' ? text.trim().split('.') : [];
  if (parts.length !== 3 || parts[0] !== 'SCL1') return { ok: false, reason: 'format' };
  const payload = decode(parts[1]);
  if (!payload) return { ok: false, reason: 'format' };
  const body = Buffer.from(parts[0] + '.' + parts[1]);
  const sig = Buffer.from(parts[2], 'base64url');
  const signed = keys.some((k) => {
    try { return crypto.verify(null, body, publicKey(k), sig); } catch { return false; }
  });
  if (!signed) return { ok: false, reason: 'signature' };
  if (payload.p !== PRODUCT) return { ok: false, reason: 'product' };
  if (payload.i !== installId) return { ok: false, reason: 'install' };
  if (payload.x !== undefined) {
    const end = typeof payload.x === 'string' ? Date.parse(payload.x) : NaN;
    if (Number.isNaN(end)) return { ok: false, reason: 'format' };
    if (now >= end) return { ok: false, reason: 'expired', payload };
  }
  return { ok: true, payload };
}
