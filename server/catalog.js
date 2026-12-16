// Filament catalogue. Two sources, cached on disk:
//  - SpoolmanDB (https://github.com/Donkie/SpoolmanDB): ~10,000 filaments of almost 90 vendors
//  - Bambu Studio's official colour list: colour code, German and English name and product line of every Bambu Lab filament
// Every entry carries a German and an English name; answers use the language of the request.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './store.js';
import { germanName } from './de.js';
import { INSTANCE_LANG, tr } from './i18n.js';

const URL_DB = process.env.CATALOG_URL || 'https://donkie.github.io/SpoolmanDB/filaments.json';
const URL_BBL = process.env.BAMBU_COLORS_URL || 'https://raw.githubusercontent.com/bambulab/BambuStudio/master/resources/profiles/BBL/filament/filaments_color_codes.json';
const FILE_DB = path.join(DATA_DIR, 'catalog.json');
const FILE_BBL = path.join(DATA_DIR, 'bambu-colors.json');
const MAX_AGE = 24 * 3600 * 1000;
const PINNED = ['Bambu Lab', 'Sunlu', 'PolyTerra'];
// Product lines known as a brand of their own, listed as their own vendor.
// PolyTerra PLA is what Polymaker sells as Panchroma Matte since 2025: same material, same colours
// (Polymaker's product changelog), so its entries are derived from those.
const ALIASES = [
  { id: 'polyterra_pla', vendor: 'PolyTerra', material: 'PLA', from: { vendor: 'Polymaker', prefix: 'Panchroma™ Matte ' } },
];
const BAMBU = 'Bambu Lab';
const DENSITY = { PLA: 1.24, PETG: 1.27, ABS: 1.05, ASA: 1.07, TPU: 1.21, PC: 1.2, PA: 1.14, PVA: 1.19, PET: 1.3, PPS: 1.26, PPA: 1.17, Support: 1.24 };

// Filaments SpoolmanDB lacks, in its format (ids start with "lupzn_"). Additions of this project.
const EXTRAS = JSON.parse(fs.readFileSync(new URL('./extras.json', import.meta.url), 'utf8'));

let groups = [];   // sorted by German name: the order every lookup uses
let groupsEn = []; // the same entries sorted by English name, for English catalogue lists
let byId = new Map();
let meta = { count: 0, groups: 0, vendors: 0, bambuCodes: 0, fetchedAt: null, error: null };
let rawDb = null, rawBbl = null;

export function hexToRgb(hex) {
  const h = String(hex || '').replace('#', '').slice(0, 6);
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

// Colour family as a language-neutral key; familyLabel() gives the word for it.
export const FAMILIES = ['black', 'white', 'grey', 'red', 'orange', 'yellow', 'green', 'turquoise', 'blue', 'purple', 'pink', 'brown', 'multi', 'none'];
export const familyLabel = (family, lang) => tr(lang, 'family.' + family);

export function colorFamily(hex, multi) {
  if (multi && multi.length > 1) return 'multi';
  const rgb = hexToRgb(hex);
  if (!rgb) return 'none';
  const [r, g, b] = rgb.map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6; else if (max === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  if (l < 0.1) return 'black';
  if (s < 0.13) return l > 0.86 ? 'white' : l < 0.2 ? 'black' : 'grey';
  if (l > 0.9 && s < 0.5) return 'white';
  if (h >= 12 && h < 50 && (l < 0.42 || (s < 0.45 && l < 0.62))) return 'brown';
  if (h < 14 || h >= 345) return 'red';
  if (h < 42) return 'orange';
  if (h < 68) return 'yellow';
  if (h < 165) return 'green';
  if (h < 200) return 'turquoise';
  if (h < 258) return 'blue';
  if (h < 292) return 'purple';
  return 'pink';
}

// Name of a catalogue entry in the given language, and the name written to Spoolman for it:
// readable there too, Bambu Lab with product line and colour code.
export const nameOf = (g, lang) => (lang === 'de' ? g.nameDe : g.nameEn || g.sdbName || g.nameDe);
export const storeNameOf = (g, lang) => (lang === 'de' ? g.storeDe : g.storeEn);
// Every name the catalogue or this app may have given the entry. A filament in Spoolman that carries one
// of them is shown in the language of the request; any other name was typed by the user and stays.
export const catalogNames = (g) => [g.sdbName, g.nameEn, g.nameDe, g.storeDe, g.storeEn];

const norm = (s) => String(s).toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/grey/g, 'gray').replace(/[^a-z0-9+]+/g, ' ').trim();
const tokenKey = (s) => [...new Set(norm(s).split(' ').filter((t) => t && t !== 'basic'))].sort().join(' ');
const baseOf = (type) => (/^support/i.test(type) ? 'Support' : type.split(' ')[0]);
const hex6 = (c) => String(c || '').replace('#', '').slice(0, 6).toUpperCase();

function build() {
  if (!rawDb) return;
  const map = new Map();
  const ids = new Map();
  for (const x of [...rawDb, ...EXTRAS]) {
    if (!x || !x.manufacturer || !x.id) continue;
    const multi = Array.isArray(x.color_hexes) && x.color_hexes.length ? x.color_hexes.map((c) => String(c).toUpperCase()) : null;
    const color = x.color_hex ? String(x.color_hex).toUpperCase() : null;
    const key = [x.manufacturer, x.material, x.name, x.diameter, color || '', multi ? multi.join(',') : ''].join('|');
    let g = map.get(key);
    if (!g) {
      g = {
        key, vendor: x.manufacturer, material: x.material || '', sdbName: x.name || '', nameEn: x.name || '', nameDe: '', line: null, code: null, filaId: null,
        diameter: x.diameter, color, colors: multi, colorDir: x.multi_color_direction || null,
        finish: x.finish || null, pattern: x.pattern || null, translucent: !!x.translucent, glow: !!x.glow,
        density: x.density, nozzle: x.extruder_temp ?? (x.extruder_temp_range ? Math.round((x.extruder_temp_range[0] + x.extruder_temp_range[1]) / 2) : null),
        bed: x.bed_temp ?? (x.bed_temp_range ? Math.round((x.bed_temp_range[0] + x.bed_temp_range[1]) / 2) : null),
        variants: [],
      };
      map.set(key, g);
    }
    const v = { id: x.id, weight: x.weight, spoolWeight: x.spool_weight ?? null, spoolType: x.spool_type || null };
    g.variants.push(v);
    ids.set(x.id, { g, v });
  }

  for (const al of ALIASES) {
    for (const g of [...map.values()]) {
      if (g.vendor !== al.from.vendor || g.diameter !== 1.75 || !g.sdbName.startsWith(al.from.prefix)) continue;
      const en = g.sdbName.slice(al.from.prefix.length).trim();
      const slug = en.toLowerCase().replace(/[^a-z0-9]+/g, '');
      const copy = {
        ...g, key: `${al.vendor}|${slug}`, vendor: al.vendor, material: al.material, sdbName: '', nameEn: en, nameDe: '', alias: al.from.vendor,
        variants: g.variants.map((v) => ({ ...v, id: `${al.id}_${slug}_${Math.round(v.weight)}_175` })),
      };
      map.set(copy.key, copy);
      for (const v of copy.variants) ids.set(v.id, { g: copy, v });
    }
  }

  // Bambu Lab: attach the official code, German and English name and product line, add what SpoolmanDB lacks.
  let codes = 0;
  if (rawBbl) {
    const sdb = [...map.values()].filter((g) => g.vendor === BAMBU && g.diameter === 1.75);
    const exact = new Map(), loose = new Map(), taken = new Set();
    for (const g of sdb) {
      exact.set(norm(g.material + ' ' + g.sdbName), g);
      const k = tokenKey(g.material.replace('+WOOD', ' wood') + ' ' + g.sdbName);
      if (!loose.has(k)) loose.set(k, g);
    }
    for (const b of rawBbl) {
      const type = String(b.fila_type || '');
      if (!b.fila_color_code || /2\.85/.test(type)) continue;
      const en = b.fila_color_name?.en || '';
      // Bambu left some names untranslated: fall back to our own German for those.
      const de = b.fila_color_name?.de && b.fila_color_name.de !== en ? b.fila_color_name.de : germanName(en);
      const base = baseOf(type);
      const hexes = (b.fila_color || []).map(hex6).filter((c) => c.length === 6);
      let g = exact.get(norm(type.replace(' Basic', '') + ' ' + en)) || loose.get(tokenKey(type + ' ' + en));
      if (!g || taken.has(g)) {
        // last resort: same base material, same colour, name ends alike
        g = sdb.find((c) => !taken.has(c) && c.material.startsWith(base) && c.color && c.color === hexes[0] && norm(c.sdbName).endsWith(norm(en).split(' ').pop())) || null;
      }
      if (!g) {
        const id = 'bbl_' + b.fila_color_code;
        g = {
          key: id, vendor: BAMBU, material: base, sdbName: '', diameter: 1.75, color: null, colors: null, colorDir: null, finish: null, pattern: null,
          translucent: false, glow: /glow/i.test(type), density: DENSITY[base.split('-')[0].replace(/\d.*$/, '')] || 1.24, nozzle: null, bed: null,
          variants: [{ id, weight: 1000, spoolWeight: 250, spoolType: null }],
        };
        map.set(id, g);
        ids.set(id, { g, v: g.variants[0] });
      }
      taken.add(g);
      const alpha = String(b.fila_color?.[0] || '').replace('#', '').slice(6, 8).toUpperCase();
      Object.assign(g, {
        nameEn: en, nameDe: de, line: type, code: String(b.fila_color_code), filaId: b.fila_id || null, material: base,
        color: hexes.length === 1 ? (alpha === '00' ? 'E6EBF2' : hexes[0]) : g.color && hexes.length === 0 ? g.color : null,
        colors: hexes.length > 1 ? hexes : null,
        colorDir: hexes.length > 1 ? (b.fila_color_type === '渐变色' ? 'longitudinal' : 'coaxial') : null,
        translucent: g.translucent || (alpha !== '' && alpha !== 'FF'),
      });
      codes++;
    }
  }

  for (const g of map.values()) {
    if (!g.nameDe) g.nameDe = germanName(g.nameEn);
    const linePart = g.line ? g.line.replace(new RegExp('^' + g.material.replace(/[+]/g, '\\+') + '\\s*'), '').replace(/^Basic$/, '') : '';
    const store = (name) => (g.code ? `${linePart ? linePart + ' ' : ''}${name} (${g.code})` : name);
    g.storeDe = store(g.nameDe);
    g.storeEn = store(nameOf(g, 'en'));
    g.family = colorFamily(g.color, g.colors);
    g.s = `${g.vendor} ${g.line || g.material} ${g.material} ${g.nameDe} ${g.nameEn} ${g.sdbName} ${g.code || ''} ${g.finish || ''} ${g.pattern || ''} ${g.alias || ''}`.toLowerCase();
    g.variants.sort((a, b) => (a.weight === 1000 ? -1 : b.weight === 1000 ? 1 : a.weight - b.weight));
  }
  const sorted = (lang) => [...map.values()].sort((a, b) =>
    a.vendor.localeCompare(b.vendor) || (a.line || a.material).localeCompare(b.line || b.material) || nameOf(a, lang).localeCompare(nameOf(b, lang), lang));
  groups = sorted('de');
  groupsEn = sorted('en');
  byId = ids;
  meta.count = rawDb.length;
  meta.groups = groups.length;
  meta.vendors = new Set(groups.map((g) => g.vendor)).size;
  meta.bambuCodes = codes;
}

async function download(url, file, check) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  if (!check(data)) throw new Error(tr(INSTANCE_LANG, 'log.unexpected_answer'));
  fs.writeFileSync(file + '.tmp', JSON.stringify(data));
  fs.renameSync(file + '.tmp', file);
  return data;
}

async function refresh() {
  const [db, bbl] = await Promise.allSettled([
    download(URL_DB, FILE_DB, (d) => Array.isArray(d) && d.length > 500),
    download(URL_BBL, FILE_BBL, (d) => Array.isArray(d?.data) && d.data.length > 50),
  ]);
  if (db.status === 'fulfilled') rawDb = db.value;
  if (bbl.status === 'fulfilled') rawBbl = bbl.value.data;
  meta.error = [db, bbl].filter((r) => r.status === 'rejected').map((r) => r.reason.message).join('; ') || null;
  if (meta.error) console.error(tr(INSTANCE_LANG, 'log.catalog_incomplete'), meta.error);
  if (db.status === 'fulfilled') meta.fetchedAt = Date.now();
  build();
}

export async function initCatalog() {
  try { rawDb = JSON.parse(fs.readFileSync(FILE_DB, 'utf8')); meta.fetchedAt = fs.statSync(FILE_DB).mtimeMs; } catch {}
  try { rawBbl = JSON.parse(fs.readFileSync(FILE_BBL, 'utf8')).data; } catch {}
  build();
  const tick = () => { if (!meta.fetchedAt || !rawBbl || Date.now() - meta.fetchedAt > MAX_AGE) refresh().catch((e) => console.error(tr(INSTANCE_LANG, 'log.catalog'), e.message)); };
  tick();
  setInterval(tick, 3600 * 1000).unref();
}

export const catalogMeta = () => meta;
export const catalogEntry = (id) => byId.get(id) || null;

// Which Bambu Lab filament is this? Used for what the AMS reports (filament id plus colour).
export function findBambu(filaId, hex) {
  const want = hex6(hex);
  const pool = groups.filter((g) => g.vendor === BAMBU && g.code && (!filaId || g.filaId === filaId));
  return pool.find((g) => g.color === want) || null;
}

// Same, but tolerant: if the exact colour is not listed (gradients, slightly different hex on the chip),
// take the nearest colour of that Bambu filament id.
export function findBambuNear(filaId, hex) {
  const exact = findBambu(filaId, hex);
  if (exact || !filaId) return exact;
  const t = hexToRgb(hex);
  const pool = groups.filter((g) => g.vendor === BAMBU && g.code && g.filaId === filaId);
  if (!t || !pool.length) return pool.length === 1 ? pool[0] : null;
  let best = null, bd = Infinity;
  for (const g of pool) {
    const c = hexToRgb(g.color || (g.colors && g.colors[0]));
    if (!c) continue;
    const d = (c[0] - t[0]) ** 2 + (c[1] - t[1]) ** 2 + (c[2] - t[2]) ** 2;
    if (d < bd) { bd = d; best = g; }
  }
  return bd <= 3 * 40 * 40 ? best : null;
}

// A catalogue entry as the interface gets it: one name, in the language of the request.
export function pub(g, lang) {
  const { s, key, alias, nameDe, storeDe, storeEn, ...rest } = g;
  return { ...rest, name: nameOf(g, lang), storeName: storeNameOf(g, lang), familyLabel: familyLabel(g.family, lang) };
}

function facet(list, field) {
  const m = new Map();
  for (const g of list) m.set(g[field], (m.get(g[field]) || 0) + 1);
  return [...m.entries()].map(([name, count]) => ({ name, count }))
    .sort((x, y) => y.count - x.count || x.name.localeCompare(y.name));
}

// Search words from whatever was typed or pasted from a label: punctuation, weights and
// filler words ("- LIGHT BROWN (1kg) Filament") must not make the search come up empty.
const NOISE = new Set(['filament', 'filamente', '3d', 'drucker', 'druckerfilament', 'printer', 'spule', 'spool', 'mm', 'kg', 'g']);
export function searchTokens(q) {
  return String(q || '').toLowerCase().split(/[^\p{L}\p{N}+.]+/u)
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter((t) => t && !NOISE.has(t) && !/^\d+([.,]\d+)?(kg|g|mm)$/.test(t));
}

export function searchCatalog({ q = '', vendor = '', material = '', family = '', diameter = '1.75', near = '', fila = '', limit = 60, offset = 0, lang = INSTANCE_LANG }) {
  const tokens = searchTokens(q);
  const dia = diameter === 'all' ? null : Number(diameter);
  const base = (lang === 'de' ? groups : groupsEn).filter((g) => (!dia || g.diameter === dia) && (!fila || g.filaId === fila) && tokens.every((t) => g.s.includes(t)));
  const pass = (g, skip) =>
    (skip === 'vendor' || !vendor || g.vendor === vendor) &&
    (skip === 'material' || !material || g.material === material) &&
    (skip === 'family' || !family || g.family === family);
  let hits = base.filter((g) => pass(g));
  if (tokens.length) {
    // Exact colour names first, in either language: "schwarz" should lead with "Schwarz", not "Aero Schwarz".
    const want = tokens.filter((t) => !hits.some((g) => g.vendor.toLowerCase().split(' ').includes(t) || g.material.toLowerCase() === t)).join(' ');
    if (want) {
      const rank = (g) => { const n = g.nameDe.toLowerCase(), e = g.nameEn.toLowerCase(); return n === want || e === want ? 0 : n.startsWith(want) || e.startsWith(want + ' ') || e.endsWith(' ' + want) ? 1 : 2; };
      hits = hits.map((g, i) => [rank(g), i, g]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
    }
  }
  const target = hexToRgb(near);
  if (target) {
    const dist = (g) => {
      const c = hexToRgb(g.color || (g.colors && g.colors[0]));
      if (!c) return 1e9;
      return (c[0] - target[0]) ** 2 + (c[1] - target[1]) ** 2 + (c[2] - target[2]) ** 2;
    };
    hits = hits.map((g) => [dist(g), g]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  }
  // Pinned vendors lead the vendor list: the brands this stock was first built around.
  const vendors = facet(base.filter((g) => pass(g, 'vendor')), 'vendor');
  vendors.sort((a, b) => {
    const pa = PINNED.indexOf(a.name), pb = PINNED.indexOf(b.name);
    if (pa !== -1 || pb !== -1) return (pa === -1 ? 99 : pa) - (pb === -1 ? 99 : pb);
    return a.name.localeCompare(b.name, lang, { sensitivity: 'base' }); // by name, so a vendor is easy to find
  });
  // Families travel as keys; the label is what the interface shows and what ties are sorted by.
  const families = facet(base.filter((g) => pass(g, 'family')), 'family').map((x) => ({ ...x, label: familyLabel(x.name, lang) }))
    .sort((x, y) => y.count - x.count || x.label.localeCompare(y.label));
  return {
    total: hits.length,
    items: hits.slice(offset, offset + limit).map((g) => pub(g, lang)),
    facets: {
      vendors,
      materials: facet(base.filter((g) => pass(g, 'material')), 'material'),
      families,
    },
    meta,
  };
}
