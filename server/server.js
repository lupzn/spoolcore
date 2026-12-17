// LUPZN SpoolCore: small API in front of Spoolman plus the static web app.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { db, save, flush, nextId, slotOf, BUNDLED_EMPTIES, DATA_DIR } from './store.js';
import { sm, listSpools, getSpool, tagOf, ensureTagField, setTag } from './spoolman.js';
import { initCatalog, searchCatalog, catalogEntry, catalogMeta, colorFamily, familyLabel, findBambuNear, nameOf, storeNameOf, catalogNames, pub } from './catalog.js';
import { ingest, printerView, assignSlot, applyLogItem, undoLogItem, rematchSlots, logView, taskName, extendPrinter, managed, useInstead, forget, removePrinter, readdPrinter, hasPrinter, slotChangesView, resolveSlotChange } from './printer.js';
import { INSTANCE_LANG, requestLang, tr, fail, errorText, isDefaultText } from './i18n.js';
import { openPro } from './pro.js';
import { openLans } from './lans.js';

const PORT = Number(process.env.PORT || 3080);
// Second port for access from outside (behind Tailscale Funnel). 0 = off.
const PUBLIC_PORT = Number(process.env.PUBLIC_PORT || 0);
const PUBLIC_URL = process.env.PUBLIC_URL || null;
// Path under which a reverse proxy serves the app from outside, e.g. '/spoolcore'. Taken from PUBLIC_URL.
const PUBLIC_PREFIX = (() => { try { return new URL(PUBLIC_URL).pathname.replace(/\/+$/, ''); } catch { return ''; } })();
const WEB_DIR = process.env.WEB_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web');
// Version and repository for the settings page, which compares them with the latest release on GitHub.
const PKG = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../package.json'), 'utf8'));
const REPO = 'lupzn/spoolcore';
const DENSITY = { PLA: 1.24, 'PLA+': 1.24, PETG: 1.27, ABS: 1.04, ASA: 1.07, TPU: 1.21, PA: 1.14, PC: 1.2, PVA: 1.19, HIPS: 1.04 };
const round1 = (n) => Math.round(n * 10) / 10;
const hex = (c) => { const h = String(c || '').replace('#', '').slice(0, 6).toUpperCase(); return /^[0-9A-F]{6}$/.test(h) ? h : null; };

// ---------- spools ----------

function view(sp, lang = INSTANCE_LANG) {
  const f = sp.filament || {}, v = f.vendor || {}, meta = db.spoolMeta[sp.id] || {};
  const cat = f.external_id ? catalogEntry(f.external_id)?.g : null;
  // Catalogue name in the language of the request, unless the user gave the filament a name of their own.
  const known = cat && (!f.name || catalogNames(cat).includes(f.name));
  const colors = f.multi_color_hexes ? f.multi_color_hexes.split(',').map(hex).filter(Boolean) : null;
  const family = colorFamily(f.color_hex, colors);
  const net = sp.initial_weight ?? f.weight ?? 1000;
  const remaining = sp.remaining_weight ?? Math.max(0, net - (sp.used_weight || 0));
  return {
    id: sp.id, filamentId: f.id, vendor: v.name || '', name: known ? nameOf(cat, lang) : f.name || '', material: f.material || '',
    code: cat?.code || null, line: cat?.line || null, externalId: f.external_id || null,
    color: hex(f.color_hex), colors: colors && colors.length > 1 ? colors : null, colorDir: f.multi_color_direction || null,
    family, familyLabel: familyLabel(family, lang), finish: cat?.finish || null, pattern: cat?.pattern || null,
    translucent: !!cat?.translucent, glow: !!cat?.glow,
    net, remaining: round1(Math.max(0, remaining)), used: round1(sp.used_weight || 0),
    emptyWeight: sp.spool_weight ?? f.spool_weight ?? v.empty_spool_weight ?? null, emptyId: meta.emptyId || null,
    emptyDefault: f.spool_weight ?? v.empty_spool_weight ?? null,
    price: sp.price ?? f.price ?? null, location: sp.location || '', comment: sp.comment || '', lot: sp.lot_nr || '',
    archived: !!sp.archived, registered: sp.registered, firstUsed: sp.first_used, lastUsed: sp.last_used,
    diameter: f.diameter, nozzle: f.settings_extruder_temp ?? null, bed: f.settings_bed_temp ?? null,
    slot: slotOf(sp.id), rfid: !!tagOf(sp), sticker: /^[0-9A-F]{14}$/.test(tagOf(sp) || ''), catalog: !!f.external_id, density: f.density,
  };
}

async function ensureVendor(name) {
  if (!name) return null;
  const all = await sm('GET', '/vendor');
  const hit = all.find((v) => v.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (hit) return hit.id;
  return (await sm('POST', '/vendor', { name: name.trim() })).id;
}

async function ensureFilament(b) {
  if (b.catalogId) {
    const entry = catalogEntry(b.catalogId);
    if (!entry) throw fail(400, 'err.catalog_gone');
    const found = await sm('GET', '/filament?external_id=' + encodeURIComponent(b.catalogId));
    if (found.length) return { filament: found[0], variant: entry.v };
    const g = entry.g;
    const filament = await sm('POST', '/filament', {
      name: storeNameOf(g, INSTANCE_LANG), vendor_id: await ensureVendor(g.vendor), material: g.material, density: g.density || 1.24,
      diameter: g.diameter || 1.75, weight: entry.v.weight, spool_weight: entry.v.spoolWeight ?? undefined,
      settings_extruder_temp: g.nozzle ?? undefined, settings_bed_temp: g.bed ?? undefined,
      color_hex: g.colors ? undefined : g.color || undefined,
      multi_color_hexes: g.colors ? g.colors.join(',') : undefined,
      multi_color_direction: g.colors ? g.colorDir || 'coaxial' : undefined,
      external_id: b.catalogId,
    });
    return { filament, variant: entry.v };
  }
  const c = b.custom || {};
  if (!c.name || !c.material) throw fail(400, 'err.custom_incomplete');
  const colors = Array.isArray(c.colors) ? c.colors.map(hex).filter(Boolean) : [];
  const color = hex(c.color);
  const vendorId = await ensureVendor(c.vendor);
  const all = await sm('GET', '/filament' + (vendorId ? '?vendor.id=' + vendorId : ''));
  const same = all.find((f) => (f.name || '').toLowerCase() === c.name.trim().toLowerCase() && (f.material || '') === c.material
    && (f.vendor?.id ?? null) === vendorId && hex(f.color_hex) === (colors.length > 1 ? null : color) && (f.multi_color_hexes || '') === (colors.length > 1 ? colors.join(',') : ''));
  if (same) return { filament: same, variant: null };
  const filament = await sm('POST', '/filament', {
    name: c.name.trim(), vendor_id: vendorId ?? undefined, material: c.material, density: Number(c.density) || DENSITY[c.material] || 1.24,
    diameter: Number(c.diameter) || 1.75, weight: Number(c.weight) || 1000,
    settings_extruder_temp: c.nozzle ? Math.round(c.nozzle) : undefined, settings_bed_temp: c.bed ? Math.round(c.bed) : undefined,
    color_hex: colors.length > 1 ? undefined : color || undefined,
    multi_color_hexes: colors.length > 1 ? colors.join(',') : undefined,
    multi_color_direction: colors.length > 1 ? (c.colorDir === 'longitudinal' ? 'longitudinal' : 'coaxial') : undefined,
  });
  return { filament, variant: null };
}

// empty: {id} picks one from the library, {weight} is a one-off value, null keeps the catalogue default.
function resolveEmpty(empty, fallback) {
  if (empty && empty.id) {
    const e = db.empties.find((x) => x.id === empty.id);
    if (!e) throw fail(400, 'err.empty_gone');
    return { weight: e.weight, emptyId: e.id };
  }
  if (empty && empty.weight != null && empty.weight !== '') {
    const w = Number(empty.weight);
    if (!(w >= 0 && w < 5000)) throw fail(400, 'err.empty_weight_odd');
    return { weight: w, emptyId: null };
  }
  return { weight: fallback ?? null, emptyId: null };
}

async function createSpools(b, lang) {
  const { filament, variant } = await ensureFilament(b);
  const net = Number(b.net) || variant?.weight || filament.weight || 1000;
  const empty = resolveEmpty(b.empty, variant?.spoolWeight ?? filament.spool_weight ?? null);
  let remaining = net, initial = net;
  if (b.gross != null && b.gross !== '') {
    if (empty.weight == null) throw fail(400, 'err.weigh_no_empty');
    remaining = Math.max(0, round1(Number(b.gross) - empty.weight));
    initial = Math.max(net, remaining);
  } else if (b.remaining != null && b.remaining !== '') {
    remaining = Math.max(0, round1(Number(b.remaining)));
    initial = Math.max(net, remaining);
  }
  const count = Math.max(1, Math.min(50, parseInt(b.count, 10) || 1));
  const out = [];
  for (let i = 0; i < count; i++) {
    const sp = await sm('POST', '/spool', {
      filament_id: filament.id, initial_weight: initial, remaining_weight: remaining,
      spool_weight: empty.weight ?? undefined, price: b.price === '' || b.price == null ? undefined : Number(b.price),
      location: b.location || undefined, comment: b.comment || undefined, lot_nr: b.lot || undefined,
    });
    if (empty.emptyId) (db.spoolMeta[sp.id] ||= {}).emptyId = empty.emptyId;
    out.push(sp);
  }
  if (b.slot && managed(b.slot) && out.length) await assignSlot(b.slot, out[0].id);
  if (b.tag && out.length && /^[0-9A-Fa-f]{32}$/.test(String(b.tag))) await setTag(out[0].id, String(b.tag));
  save();
  return out.map((sp) => view(sp, lang));
}

async function weigh(id, b, lang) {
  const sp = await getSpool(id);
  const v = view(sp);
  if (v.emptyWeight == null) throw fail(400, 'err.spool_no_empty');
  const gross = Number(b.gross);
  if (!(gross >= 0 && gross < 20000)) throw fail(400, 'err.weight_grams');
  const after = Math.max(0, round1(gross - v.emptyWeight));
  const patched = await sm('PATCH', '/spool/' + id, { initial_weight: Math.max(v.net, after), remaining_weight: after });
  const rec = { id: nextId('w'), spoolId: id, at: Date.now(), gross, empty: v.emptyWeight, before: v.remaining, after, source: b.inventory ? 'inventur' : 'waage' };
  db.weighings.unshift(rec);
  if (db.weighings.length > 3000) db.weighings.length = 3000;
  if (b.inventory && db.inventory) db.inventory.items[id] = { gross, before: v.remaining, after, at: rec.at };
  save();
  return view(patched, lang);
}

async function patchSpool(id, b, lang) {
  const sp = await getSpool(id);
  const patch = {};
  if (b.net != null && b.net !== '') patch.initial_weight = Number(b.net);
  if (b.remaining != null && b.remaining !== '') {
    patch.remaining_weight = Math.max(0, Number(b.remaining));
    const base = patch.initial_weight ?? sp.initial_weight ?? sp.filament?.weight ?? 1000;
    if (patch.remaining_weight > base) patch.initial_weight = patch.remaining_weight;
  }
  if (b.empty !== undefined) {
    const e = resolveEmpty(b.empty, sp.filament?.spool_weight ?? sp.filament?.vendor?.empty_spool_weight ?? null);
    patch.spool_weight = e.weight;
    const meta = (db.spoolMeta[id] ||= {});
    if (e.emptyId) meta.emptyId = e.emptyId; else delete meta.emptyId;
  }
  for (const [k, field] of [['location', 'location'], ['comment', 'comment'], ['lot', 'lot_nr']]) if (b[k] !== undefined) patch[field] = b[k] || null;
  if (b.price !== undefined) patch.price = b.price === '' || b.price == null ? null : Number(b.price);
  if (b.archived !== undefined) {
    patch.archived = !!b.archived;
    if (patch.archived) for (const k of Object.keys(db.slots)) if (db.slots[k].spoolId === id) db.slots[k].spoolId = null;
  }
  if (b.filament && sp.filament) {
    const f = b.filament, fp = {};
    if (f.name !== undefined) {
      // The form shows a catalogue filament under its name in the reader's language. Only a name the user
      // typed is written as it is; otherwise Spoolman keeps the name of the instance's language.
      const name = String(f.name).trim(), cat = sp.filament.external_id ? catalogEntry(sp.filament.external_id)?.g : null;
      fp.name = cat && name && catalogNames(cat).includes(name) ? storeNameOf(cat, INSTANCE_LANG) : name;
    }
    if (f.material !== undefined) fp.material = f.material;
    if (f.vendor !== undefined) fp.vendor_id = await ensureVendor(f.vendor);
    if (f.colors !== undefined || f.color !== undefined) {
      const colors = Array.isArray(f.colors) ? f.colors.map(hex).filter(Boolean) : [];
      if (colors.length > 1) { fp.multi_color_hexes = colors.join(','); fp.multi_color_direction = f.colorDir === 'longitudinal' ? 'longitudinal' : 'coaxial'; fp.color_hex = null; }
      else { fp.color_hex = hex(f.color) || colors[0] || null; fp.multi_color_hexes = null; fp.multi_color_direction = null; }
    }
    if (Object.keys(fp).length) await sm('PATCH', '/filament/' + sp.filament.id, fp);
  }
  save();
  const out = Object.keys(patch).length ? await sm('PATCH', '/spool/' + id, patch) : await getSpool(id);
  return view(b.filament ? await getSpool(id) : out, lang);
}

async function deleteSpool(id) {
  await sm('DELETE', '/spool/' + id);
  delete db.spoolMeta[id];
  for (const k of Object.keys(db.slots)) if (db.slots[k].spoolId === id) db.slots[k].spoolId = null;
  if (db.inventory) delete db.inventory.items[id];
  save();
}

function history(id, lang) {
  const prints = [];
  for (const e of db.log) e.items.forEach((it) => { if (it.spoolId === id && it.applied) prints.push({ at: e.endedAt, task: taskName(e.task, lang), grams: it.grams, result: e.result }); });
  return { weighings: db.weighings.filter((w) => w.spoolId === id).slice(0, 40), prints: prints.slice(0, 40) };
}

// A German instance (SPOOLCORE_LANG=de): filaments that still carry the catalogue's English name get the German
// one in Spoolman as well, so Spoolman's own pages and BambuMan read the same. Names the user typed are
// never touched. An English instance leaves Spoolman's names alone.
function germanise(spools) {
  if (INSTANCE_LANG !== 'de') return spools;
  const seen = new Set();
  for (const sp of spools) {
    const f = sp.filament;
    if (!f?.external_id || seen.has(f.id)) continue;
    seen.add(f.id);
    const cat = catalogEntry(f.external_id)?.g;
    if (cat && f.name !== cat.storeDe && [cat.sdbName, cat.nameEn, cat.nameDe, cat.storeEn].includes(f.name)) {
      sm('PATCH', '/filament/' + f.id, { name: cat.storeDe }).catch((e) => console.error(tr(INSTANCE_LANG, 'log.name_not_synced'), e.message));
    }
  }
  return spools;
}

// ---------- empties ----------

function emptyFrom(b, prev) {
  const name = String(b.name ?? prev?.name ?? '').trim();
  const weight = Number(b.weight ?? prev?.weight);
  if (!name) throw fail(400, 'err.empty_name');
  if (!(weight >= 0 && weight < 5000)) throw fail(400, 'err.empty_weight_grams');
  const kind = ['plastic', 'cardboard', 'printed', 'other'].includes(b.kind ?? prev?.kind) ? b.kind ?? prev.kind : 'plastic';
  return { name, weight: round1(weight), kind, vendor: String(b.vendor ?? prev?.vendor ?? '').trim(), color: hex(b.color ?? prev?.color), note: String(b.note ?? prev?.note ?? '').trim() };
}

// The empty spools a new stock starts with are named in the language of the request, until somebody renames them.
function emptyView(e, lang) {
  const out = { ...e };
  if (BUNDLED_EMPTIES.includes(e.id) && isDefaultText(e.name, 'empty.' + e.id)) out.name = tr(lang, 'empty.' + e.id);
  if (isDefaultText(e.note, 'empty.note_reference')) out.note = tr(lang, 'empty.note_reference');
  return out;
}

async function patchEmpty(id, b, lang) {
  const e = db.empties.find((x) => x.id === id);
  if (!e) throw fail(404, 'err.empty_not_found');
  const next = emptyFrom(b, e);
  const changed = next.weight !== e.weight;
  Object.assign(e, next, { verified: e.verified || changed || b.verified === true });
  if (b.note === undefined && changed && isDefaultText(e.note, 'empty.note_reference')) e.note = '';
  save();
  let updated = 0;
  if (changed) {
    // The library is the source of truth: every spool wound on this type follows the new weight.
    for (const [sid, m] of Object.entries(db.spoolMeta)) {
      if (m.emptyId !== id) continue;
      try { await sm('PATCH', '/spool/' + sid, { spool_weight: e.weight }); updated++; } catch (err) { if (err.status !== 404) throw err; }
    }
  }
  return { empty: emptyView(e, lang), updated };
}

// ---------- http ----------

// The home network port answers everyone, as before. The public port answers only requests that carry
// the app key. The Android app fetches the key in the home network and sends it as a cookie from outside.
const KEY_FILE = path.join(DATA_DIR, 'app-key');
function loadAppKey() {
  try {
    const k = fs.readFileSync(KEY_FILE, 'utf8').trim();
    if (/^[0-9a-f]{64}$/.test(k)) return k;
  } catch {}
  const k = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(KEY_FILE, k + '\n', { mode: 0o600 });
  return k;
}
const APP_KEY = PUBLIC_PORT ? loadAppKey() : null;
function hasKey(req) {
  const m = /(?:^|;\s*)spoolcore_key=([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie || '');
  const given = m ? m[1] : String(req.headers['x-spoolcore-key'] || '');
  return given.length === APP_KEY.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(APP_KEY));
}

// ---------- diagnostics from the Android app ----------
// The phone is never on a cable. The app and the page inside it report what happens around a chip scan;
// the lines land in data/app-log.jsonl and are read on the server.
const APP_LOG = path.join(DATA_DIR, 'app-log.jsonl');
const short = (v, n) => String(v ?? '').slice(0, n);
function appLog(b) {
  const events = Array.isArray(b.events) ? b.events.slice(0, 300) : [];
  if (!events.length) return { stored: 0 };
  const head = { at: new Date().toISOString(), src: short(b.src, 12), v: short(b.v, 12), model: short(b.model, 40), sdk: Number(b.sdk) || 0, session: short(b.session, 20) };
  const lines = events.map((ev) => {
    const one = JSON.stringify(ev);
    return JSON.stringify({ ...head, ev: one && one.length <= 2000 ? ev : { e: 'too long' } });
  });
  try {
    if (fs.statSync(APP_LOG).size > 1_500_000) {
      const keep = fs.readFileSync(APP_LOG, 'utf8').trimEnd().split('\n').slice(-3000);
      fs.writeFileSync(APP_LOG, keep.join('\n') + '\n');
    }
  } catch {}
  fs.appendFileSync(APP_LOG, lines.join('\n') + '\n');
  return { stored: lines.length };
}

const routes = [];
const on = (method, pattern, fn, opts = {}) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn, lan: !!opts.lan });

// The Android app looks for the name to tell the stock apart from other devices at the same address.
on('GET', '/health', () => ({ ok: true, app: 'spoolcore' }));
// SpoolCore Pro: licence status, the one-time key exchange, a pasted licence, and removing it again.
const pro = openPro(DATA_DIR, process.env.SPOOLCORE_LICENCE_URL ? { exchangeUrl: process.env.SPOOLCORE_LICENCE_URL } : {});
on('GET', '/api/pro', () => ({ ...pro.status(), available: PRO_AVAILABLE }));
on('POST', '/api/pro/activate', (q, b) => pro.activate(b.key));
on('POST', '/api/pro/licence', (q, b) => pro.useLicence(b.licence));
on('DELETE', '/api/pro/licence', () => pro.remove());
// Pro features live in pro/ under their own licence (pro/LICENSE.md). Without the folder this is the plain MIT build.
const PRO_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../pro');
const PRO_WEB = path.join(PRO_DIR, 'web');
const PRO_AVAILABLE = fs.existsSync(path.join(PRO_DIR, 'server', 'index.js'));
if (PRO_AVAILABLE) {
  const proModule = await import(pathToFileURL(path.join(PRO_DIR, 'server', 'index.js')).href);
  const rawSpools = async () => germanise(await listSpools());
  proModule.register({ on, pro, fail, db, taskName, rawSpools, getSpool, setTag, tagOf, view, extendPrinter, spoolViews: async (lang) => (await rawSpools()).map((sp) => view(sp, lang)) });
}
on('GET', '/api/about', () => ({ app: 'spoolcore', version: PKG.version, repo: REPO, apk: fs.existsSync(path.join(WEB_DIR, 'app', 'spoolcore.apk')) }));
on('POST', '/api/app/log', (q, b) => appLog(b));
// Home network only: hands the app its key and the address for outside.
on('GET', '/api/app/key', () => ({ key: APP_KEY, url: APP_KEY ? PUBLIC_URL : null }), { lan: true });
on('GET', '/api/bootstrap', async (p, b, url, lang) => {
  await rematchSlots();
  const spools = germanise(await listSpools()).map((sp) => view(sp, lang));
  return {
    spools, empties: db.empties.map((e) => emptyView(e, lang)), printer: printerView(lang), inventory: db.inventory,
    catalog: catalogMeta(), log: db.log.slice(0, 60).map((e) => logView(e, lang)),
  };
});
on('GET', '/api/spools', async (p, b, url, lang) => { await rematchSlots(); return germanise(await listSpools()).map((sp) => view(sp, lang)); });
on('POST', '/api/spools', (q, b, url, lang) => createSpools(b, lang));
on('GET', '/api/spools/:id', async ({ id }, b, url, lang) => view(await getSpool(Number(id)), lang));
on('PATCH', '/api/spools/:id', ({ id }, b, url, lang) => patchSpool(Number(id), b, lang));
on('DELETE', '/api/spools/:id', async ({ id }) => { await deleteSpool(Number(id)); return { ok: true }; });
on('POST', '/api/spools/:id/weigh', ({ id }, b, url, lang) => weigh(Number(id), b, lang));
on('POST', '/api/spools/:id/use', async ({ id }, b, url, lang) => {
  const g = Number(b.grams);
  if (!(g > 0 && g < 20000)) throw fail(400, 'err.amount_grams');
  const sp = await sm('PUT', `/spool/${Number(id)}/use`, { use_weight: g });
  db.uses.unshift({ id: nextId('u'), spoolId: Number(id), at: Date.now(), grams: g });
  if (db.uses.length > 3000) db.uses.length = 3000;
  save();
  return view(sp, lang);
});
on('GET', '/api/spools/:id/history', ({ id }, b, url, lang) => history(Number(id), lang));

on('GET', '/api/empties', (p, b, url, lang) => db.empties.map((e) => emptyView(e, lang)));
on('POST', '/api/empties', (q, b, url, lang) => {
  const e = { id: nextId('e'), ...emptyFrom(b), verified: true };
  db.empties.push(e); save();
  return emptyView(e, lang);
});
on('PATCH', '/api/empties/:id', ({ id }, b, url, lang) => patchEmpty(id, b, lang));
on('DELETE', '/api/empties/:id', ({ id }) => {
  const i = db.empties.findIndex((x) => x.id === id);
  if (i < 0) throw fail(404, 'err.empty_not_found');
  db.empties.splice(i, 1);
  // Spools keep their weight, they only lose the link to the library entry.
  for (const m of Object.values(db.spoolMeta)) if (m.emptyId === id) delete m.emptyId;
  save();
  return { ok: true };
});

on('GET', '/api/catalog', (p, b, url, lang) => searchCatalog({
  lang,
  q: url.searchParams.get('q') || '', vendor: url.searchParams.get('vendor') || '', material: url.searchParams.get('material') || '',
  family: url.searchParams.get('family') || '', diameter: url.searchParams.get('diameter') || '1.75', near: url.searchParams.get('near') || '', fila: url.searchParams.get('fila') || '',
  limit: Math.min(200, Number(url.searchParams.get('limit')) || 60), offset: Number(url.searchParams.get('offset')) || 0,
}));

on('GET', '/api/catalog/entry', (p, b, url, lang) => {
  const e = catalogEntry(url.searchParams.get('id') || '');
  if (!e) throw fail(404, 'err.not_in_catalog');
  return pub(e.g, lang);
});

on('GET', '/api/printer', (p, b, url, lang) => printerView(lang));
// The direct LAN connection (settings card). Only from the home network: it carries the printer's access code.
on('GET', '/api/lan', () => lans.first.status(), { lan: true });
on('PUT', '/api/lan', (p, b) => {
  const st = lans.first.save(b);
  if (printerView().ignored.some((x) => x.id === st.printerId)) readdPrinter(st.printerId);
  return st;
}, { lan: true });
on('DELETE', '/api/lan', () => lans.first.remove(), { lan: true });
// Printers connected directly, added on the printer page. The first one is free, every further one needs Pro.
on('GET', '/api/printers/lan', () => lans.list(), { lan: true });
on('POST', '/api/printers/lan', (p, b) => {
  if (!pro.active() && (hasPrinter() || lans.list().length)) throw fail(402, 'err.pro_required');
  const st = lans.add(b);
  // A printer removed earlier and now connected again is meant to come back.
  if (printerView().ignored.some((x) => x.id === st.printerId)) readdPrinter(st.printerId);
  return st;
}, { lan: true });
on('DELETE', '/api/printers/lan/:n', ({ n }) => { lans.remove(Number(n)); return lans.list(); }, { lan: true });
on('PUT', '/api/slots/:key', async ({ key }, b, url, lang) => {
  if (b.spoolId != null) await getSpool(Number(b.spoolId));
  await assignSlot(decodeURIComponent(key), b.spoolId == null ? null : Number(b.spoolId));
  return printerView(lang);
});
// Spools swapped in a slot that wait for an answer: the app asks for them every few seconds and notifies.
on('GET', '/api/slot-changes', (p, b, url, lang) => slotChangesView(lang));
on('POST', '/api/slot-changes/:id', async ({ id }, b, url, lang) => {
  if (b.spoolId != null) await getSpool(Number(b.spoolId));
  await resolveSlotChange(decodeURIComponent(id), b.spoolId == null ? null : Number(b.spoolId));
  return slotChangesView(lang);
});
// Without Pro: follow another printer Home Assistant reports, e.g. after the old one was replaced.
on('POST', '/api/printer/use', (p, b, url, lang) => { useInstead(String(b.id || '')); return printerView(lang); });
// SpoolCore Pro: forget an AMS unit ({group: 'ams2'}, 'p2:ht1') or a further printer ({printer: 'p2'}) that is gone.
on('POST', '/api/printer/forget', (p, b, url, lang) => { forget({ printer: b.printer ? String(b.printer) : null, group: b.group ? String(b.group) : null }); return printerView(lang); });
// SpoolCore Pro: remove any printer ({printer: 'main' | 'p2'}), its direct connection with it, and take one back.
on('POST', '/api/printer/remove', async (p, b, url, lang) => {
  const { id } = await removePrinter(String(b.printer || ''));
  if (id) lans.removePrinter(id);
  return printerView(lang);
});
on('POST', '/api/printer/readd', (p, b, url, lang) => { readdPrinter(String(b.id || '')); return printerView(lang); });
on('POST', '/api/hook/printer', async (p, b) => { await ingest(b); return { ok: true }; });

// ---------- NFC: a Bambu Lab chip read by the Android app ----------
const trayUid = (v) => {
  const uid = String(v || '').toUpperCase();
  if (!/^[0-9A-F]{32}$/.test(uid) || /^0+$/.test(uid)) throw fail(400, 'err.bad_tag');
  return uid;
};
on('POST', '/api/nfc/scan', async (p, b, url, lang) => {
  const uid = trayUid(b.trayUid);
  const all = germanise(await listSpools());
  const g = findBambuNear(b.materialId || '', b.color || '');
  const filament = g ? { catalogId: g.variants[0].id, name: nameOf(g, lang), code: g.code, line: g.line, color: g.color, colors: g.colors } : null;
  const chip = { type: String(b.detail || b.type || '').slice(0, 40), color: hex(b.color), weight: Number(b.weight) || null, made: String(b.made || '').slice(0, 20) };
  const hit = all.find((sp) => tagOf(sp) === uid);
  if (hit) return { status: 'known', trayUid: uid, spool: view(hit, lang), filament, chip };
  // Not linked yet: which spools on the shelf could this roll be? Same filament, no chip stored.
  const ids = g ? new Set(g.variants.map((v) => v.id)) : new Set();
  const candidates = all.filter((sp) => !sp.archived && !tagOf(sp) && ids.has(sp.filament?.external_id)).map((sp) => view(sp, lang)).sort((x, y) => x.id - y.id);
  return { status: candidates.length ? 'match' : 'new', trayUid: uid, filament, candidates, chip };
});
on('POST', '/api/nfc/link', async (p, b, url, lang) => {
  const uid = trayUid(b.trayUid), id = Number(b.spoolId);
  await getSpool(id);
  await setTag(id, uid);
  await rematchSlots();
  return view(await getSpool(id), lang);
});

on('GET', '/api/log', (p, b, url, lang) => db.log.slice(0, 200).map((e) => logView(e, lang)));
on('POST', '/api/log/:id/items/:idx/apply', ({ id, idx }, b, url, lang) => applyLogItem(id, Number(idx), b, lang));
on('POST', '/api/log/:id/items/:idx/undo', ({ id, idx }, b, url, lang) => undoLogItem(id, Number(idx), lang));

on('POST', '/api/inventory/start', () => {
  if (!db.inventory) db.inventory = { id: nextId('i'), startedAt: Date.now(), items: {} };
  save();
  return db.inventory;
});
on('POST', '/api/inventory/finish', async () => {
  const inv = db.inventory;
  if (!inv) throw fail(409, 'err.no_inventory');
  const items = Object.values(inv.items);
  const total = (await listSpools()).filter((s) => !s.archived).length;
  const summary = {
    id: inv.id, startedAt: inv.startedAt, finishedAt: Date.now(), weighed: items.length, total,
    delta: round1(items.reduce((a, it) => a + (it.after - it.before), 0)),
  };
  db.inventories.unshift(summary);
  if (db.inventories.length > 30) db.inventories.length = 30;
  db.inventory = null;
  save();
  return summary;
});
on('GET', '/api/inventories', () => db.inventories);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.apk': 'application/vnd.android.package-archive' };

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { res.writeHead(400).end(); return; }
  if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  // /pro/… comes from pro/web, everything else from web/.
  const [base, sub] = rel.startsWith('/pro/') ? [PRO_WEB, rel.slice(4)] : [WEB_DIR, rel];
  const file = path.join(base, path.normalize(sub));
  if (!file.startsWith(base + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end(tr(requestLang(req), 'err.not_found')); return; }
    const ext = path.extname(file);
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': ext === '.woff2' || ext === '.png' || ext === '.webp' ? 'public, max-age=604800' : 'no-cache' });
    res.end(buf);
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 2e6) { reject(fail(413, 'err.too_large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(fail(400, 'err.bad_json')); }
    });
    req.on('error', reject);
  });
}

// One handler for both ports. `open` = the port that is reachable from outside.
// Every answer is worded in the language the request names (header x-spoolcore-lang), else in the instance's.
const handler = (open) => async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400).end(); return; }
  const lang = requestLang(req);
  if (open) {
    if (!hasKey(req)) {
      res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }).end(tr(lang, 'err.no_access'));
      return;
    }
    // A proxy that mounts the app under a sub-path may strip it or not; accept both.
    if (PUBLIC_PREFIX && (url.pathname === PUBLIC_PREFIX || url.pathname.startsWith(PUBLIC_PREFIX + '/'))) url.pathname = url.pathname.slice(PUBLIC_PREFIX.length) || '/';
  }
  if (!url.pathname.startsWith('/api/') && url.pathname !== '/health') {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    return serveStatic(req, res, url.pathname);
  }
  try {
    for (const r of routes) {
      if (r.method !== req.method || (open && r.lan)) continue;
      const m = r.re.exec(url.pathname);
      if (!m) continue;
      const body = req.method === 'GET' ? {} : await readBody(req);
      const out = await r.fn(m.groups || {}, body, url, lang);
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(out ?? null));
      return;
    }
    throw fail(404, 'err.unknown_route');
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error(req.method, url.pathname, e.message);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: errorText(e, lang) }));
  }
};

// A Bambu Lab printer read directly in the LAN, for installations without Home Assistant (printer in LAN-only mode
// with developer mode on). Set in the settings or by BAMBU_* environment variables; started before the ports open.
// SPOOLCORE_LAN_TRACE=1 writes what the printer sends to lan-trace.jsonl in the data folder, up to 8 MB. It is for
// finding out how a printer model behaves that nobody has tested yet; the file names prints, so it stays local.
const TRACE_FILE = path.join(DATA_DIR, 'lan-trace.jsonl');
let traced = 0;
try { traced = fs.statSync(TRACE_FILE).size; } catch {}
const lanTrace = process.env.SPOOLCORE_LAN_TRACE ? (msg) => {
  if (traced > 8 * 1024 * 1024) return;
  const line = JSON.stringify({ t: Date.now(), msg }) + '\n';
  traced += line.length;
  try { fs.appendFileSync(TRACE_FILE, line); } catch {} // in order; the printer sends about one message a second
} : null;
const lans = openLans(DATA_DIR, {
  more: () => pro.active(),
  trace: lanTrace,
  onReport: (body) => ingest(body).catch((e) => console.error('lan', e.message)),
  log: (key, vars, isError) => (isError ? console.error : console.log)(tr(INSTANCE_LANG, key, vars)),
});
await initCatalog();
ensureTagField().catch((e) => console.error(tr(INSTANCE_LANG, 'log.tag_field'), e.message));
http.createServer(handler(false)).listen(PORT, () => console.log(tr(INSTANCE_LANG, 'log.listening', { port: PORT })));
if (PUBLIC_PORT) http.createServer(handler(true)).listen(PUBLIC_PORT, () => console.log(tr(INSTANCE_LANG, 'log.public', { port: PUBLIC_PORT })));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { try { lans.stop(); flush(); } catch {} process.exit(0); });
