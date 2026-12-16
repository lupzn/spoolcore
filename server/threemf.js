// Grams per tray from a Bambu Lab print file (.3mf, a zip). Bambu Studio writes what each plate uses into
// Metadata/slice_info.config: one <filament> per filament with its id, colour and used_g. SpoolCore matches each
// filament to the tray holding the same Bambu filament id and colour. A filament two trays could feed stays open,
// unless it is the only one in the print and the printer says which tray it draws from.
import zlib from 'node:zlib';

// One file out of a zip, found through the central directory. Null if the zip or the entry is not there.
export function zipEntry(buf, name) {
  try {
    let end = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
    if (end < 0) return null;
    const count = buf.readUInt16LE(end + 10);
    let p = buf.readUInt32LE(end + 16);
    for (let k = 0; k < count; k++) {
      if (buf.readUInt32LE(p) !== 0x02014b50) return null;
      const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20);
      const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), at = buf.readUInt32LE(p + 42);
      if (buf.toString('utf8', p + 46, p + 46 + nl) === name) {
        const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
        const data = buf.subarray(start, start + size);
        return method === 0 ? Buffer.from(data) : method === 8 ? zlib.inflateRawSync(data) : null;
      }
      p += 46 + nl + xl + cl;
    }
  } catch { /* a broken file tells us nothing */ }
  return null;
}

const attr = (tag, key) => { const m = new RegExp(`\\b${key}="([^"]*)"`).exec(tag); return m ? m[1] : null; };
const plates = (xml) => [...String(xml).matchAll(/<plate>([\s\S]*?)<\/plate>/g)].map((m) => ({
  index: parseInt(attr(/<metadata key="index"[^>]*>/.exec(m[1])?.[0] || '', 'value'), 10),
  body: m[1],
}));

export function sliceFilaments(xml, plate) {
  const p = plates(xml).find((x) => x.index === plate);
  if (!p) return [];
  return [...p.body.matchAll(/<filament\b[^>]*>/g)].map(([tag]) => ({
    id: parseInt(attr(tag, 'id'), 10),
    idx: attr(tag, 'tray_info_idx') || null,
    type: attr(tag, 'type') || null,
    color: (attr(tag, 'color') || '').replace('#', '').slice(0, 6).toUpperCase() || null,
    grams: Math.round(parseFloat(attr(tag, 'used_g')) * 100) / 100,
  })).filter((f) => f.grams > 0);
}

// The plate being printed: from a gcode path like /data/Metadata/plate_2.gcode, else the only plate in the file.
export function plateOf(gcodeFile, xml) {
  const m = /plate_(\d+)\.gcode/.exec(String(gcodeFile || ''));
  if (m) return parseInt(m[1], 10);
  const all = plates(xml);
  return all.length === 1 ? all[0].index : null;
}

// Slot key -> the name Home Assistant's print weight sensor uses, which the core reads.
function weightName(key) {
  if (key === 'ext') return 'External Spool';
  if (key === 'ext2') return 'External Spool 2';
  const n = /^ams(\d+)$/.exec(key);
  return n ? `AMS ${Math.ceil(+n[1] / 4)} Tray ${((+n[1] - 1) % 4) + 1}` : null;
}

// trays: slot key -> { idx, color } of what sits there (null if empty). active: the slot the printer draws from,
// used for a one-colour print whose filament matches no tray. Returns the weight attributes, the total, and the
// grams left open because no single tray fits.
export function gramsPerTray(filaments, trays, active = null, mapping = null) {
  const attrs = {};
  let total = 0, open = 0;
  for (const f of filaments) {
    total += f.grams;
    // The print job may say outright which tray feeds this filament (mapping: filament id -> slot key).
    const mapped = mapping?.[f.id] || null;
    let fits = mapped ? [mapped] : Object.entries(trays).filter(([, t]) => t && t.idx === f.idx && t.color === f.color).map(([k]) => k);
    // One filament in the whole print: the tray the printer draws from settles what the file cannot, a filament
    // that matches no tray, or two trays holding the same one.
    // The external spool counts even when the printer knows nothing about it: it has no sensor there.
    if (!mapped && filaments.length === 1 && active && (trays[active] || active === 'ext') && (!fits.length || (fits.length > 1 && fits.includes(active)))) fits = [active];
    const name = fits.length === 1 ? weightName(fits[0]) : null;
    if (name) attrs[name] = Math.round(((attrs[name] || 0) + f.grams) * 100) / 100;
    else open += f.grams;
  }
  return { attrs, total: Math.round(total * 100) / 100, open: Math.round(open * 100) / 100 };
}
