// Thin client for the Spoolman REST API (v1).
import { Fail } from './i18n.js';

const BASE = (process.env.SPOOLMAN_URL || 'http://127.0.0.1:7912').replace(/\/$/, '') + '/api/v1';

export class ApiError extends Fail {}

export async function sm(method, path, body) {
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    throw new ApiError(502, 'err.spoolman_down', { code: e.cause?.code || e.name });
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const detail = data && data.detail ? (typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)) : text;
    throw new ApiError(res.status === 404 ? 404 : 502, 'err.spoolman_error', { detail: String(detail).slice(0, 300) });
  }
  return data;
}

export const listSpools = () => sm('GET', '/spool?allow_archived=true&limit=5000');
export const getSpool = (id) => sm('GET', '/spool/' + id);

// RFID tag of a Bambu Lab spool (tray_uuid). Stored in Spoolman's extra field "tag", the same
// convention BambuMan and OpenSpoolMan use, so spools scanned with the phone are recognised here.
export function tagOf(sp) {
  const raw = sp?.extra?.tag;
  if (!raw) return null;
  let v = raw;
  try { v = JSON.parse(raw); } catch {}
  v = String(v || '').trim().toUpperCase();
  return v && !/^0+$/.test(v) ? v : null;
}

let tagFieldReady = false;
export async function ensureTagField() {
  if (tagFieldReady) return;
  const fields = await sm('GET', '/field/spool');
  if (!fields.some((f) => f.key === 'tag')) await sm('POST', '/field/spool/tag', { name: 'Tag', field_type: 'text', order: 4 });
  tagFieldReady = true;
}

export async function setTag(spoolId, uuid) {
  await ensureTagField();
  const tag = String(uuid).toUpperCase();
  for (const sp of await listSpools()) {
    if (sp.id !== spoolId && tagOf(sp) === tag) await sm('PATCH', '/spool/' + sp.id, { extra: { tag: '""' } });
  }
  await sm('PATCH', '/spool/' + spoolId, { extra: { tag: JSON.stringify(tag) } });
}

export async function findSpoolByTag(uuid) {
  const tag = String(uuid).toUpperCase();
  return (await listSpools()).find((sp) => !sp.archived && tagOf(sp) === tag) || null;
}
