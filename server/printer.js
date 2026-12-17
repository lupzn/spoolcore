// Printer bridge. Home Assistant pushes a snapshot of the Bambu Lab printer on every change;
// this module keeps the slot mapping in sync and books filament usage when a print ends.
import { db, save, nextId, SLOT_KEYS, ALL_SLOT_KEYS, isSlotKey, slotState } from './store.js';
import { sm, getSpool, setTag, findSpoolByTag } from './spoolman.js';
import { findBambu, catalogEntry, nameOf, storeNameOf } from './catalog.js';
import { INSTANCE_LANG, tr, fail, isDefaultText } from './i18n.js';

const ACTIVE = new Set(['prepare', 'slicing', 'running', 'pause']);
const DONE = new Set(['finish', 'failed', 'idle']);
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const zero = (s) => !s || /^0+$/.test(String(s));
const round1 = (n) => Math.round(n * 10) / 10;
const hex6 = (c) => { const h = String(c || '').replace('#', '').slice(0, 6).toUpperCase(); return /^[0-9A-F]{6}$/.test(h) ? h : null; };
const isTray = (k) => /^ams\d+$/.test(k);

// SpoolCore Pro reads the AMS units beyond the first, AMS HT and the second external spool from the report, and
// keeps further printers. Without it those slots stay out of the snapshot and other printers are only named.
let extension = null;
export function extendPrinter(ext) { extension = ext; }
const extended = () => !!extension?.active();

// A printer the bridge works on. The first one lives in db.printer and its slots are plain keys (ams1, ext);
// further printers (Pro) have their own state and a key that prefixes their slots (p2:ams1). All slots share
// db.slots, so a spool sits in one slot of one printer at most.
const mainCtx = () => ({ pre: '', st: db.printer });
const ctxOf = (st) => ({ pre: st.key + ':', st });
// A printer that has since become the main printer (see useInstead) is not listed a second time.
const others = () => (extended() ? extension.printers().filter((p) => !p.id || p.id !== db.printer.id) : []);
const contexts = () => [mainCtx(), ...others().map(ctxOf)];
const splitKey = (key) => { const i = String(key).indexOf(':'); return i < 0 ? ['', String(key)] : [key.slice(0, i), key.slice(i + 1)]; };
function ctxOfSlot(key) {
  const [pk] = splitKey(key);
  if (!pk) return mainCtx();
  const st = others().find((p) => p.key === pk);
  return st ? ctxOf(st) : null;
}
const ownSlot = (ctx, k) => (ctx.pre ? k.startsWith(ctx.pre) : !k.includes(':'));

function normSlot(raw, key) {
  if (!raw || typeof raw !== 'object') return null;
  const st = String(raw.state ?? '');
  if (!st || st === 'unavailable' || st === 'unknown') return null;
  // The external holder has no presence sensor: without a type it tells us nothing.
  const empty = key === 'ext' ? !raw.type : raw.empty === true || st === 'Empty';
  const cols = Array.isArray(raw.cols) ? raw.cols.map(hex6).filter(Boolean) : [];
  return {
    empty,
    name: empty ? null : String(raw.name || st),
    type: empty ? null : raw.type || null,
    color: empty ? null : hex6(raw.color),
    colors: !empty && cols.length > 1 ? cols : null,
    trayUuid: empty || zero(raw.tray_uuid) ? null : String(raw.tray_uuid),
    rfid: !empty && !zero(raw.tag_uid),
    filaId: empty ? null : raw.filament_id || null,
  };
}

export function normalize(body) {
  const slots = {};
  for (const k of SLOT_KEYS) slots[k] = normSlot(body.slots?.[k], k);
  if (extended()) for (const [k, raw] of Object.entries(extension.slots(body))) if (isSlotKey(k) && !SLOT_KEYS.includes(k)) slots[k] = normSlot(raw, k);
  // Grams per tray as Home Assistant's print weight sensor lists them, for every AMS unit.
  const trayWeights = {};
  for (const [k, v] of Object.entries(body.weight_attrs || {})) {
    const g = num(v), m = /^AMS (\d+) Tray (\d+)$/.exec(k);
    if (!(g > 0)) continue;
    if (m && +m[1] >= 1 && +m[1] <= 4 && +m[2] >= 1 && +m[2] <= 4) trayWeights['ams' + ((+m[1] - 1) * 4 + +m[2])] = g;
    else if (k === 'External Spool') trayWeights.ext = g;
    else if (k === 'External Spool 2') trayWeights.ext2 = g;
  }
  // ams_index counts AMS units from 0, AMS HT from 128; 255 is the external spool.
  let activeKey = null, activeOther = false;
  const act = body.active;
  if (act && typeof act === 'object') {
    const ti = num(act.tray_index), ai = num(act.ams_index);
    if (ai === 0 && ti != null && ti >= 0 && ti < 4) activeKey = 'ams' + (ti + 1);
    else if (ai === 255 && ti === 0) activeKey = 'ext';
    else if (ai != null && ai !== 255) {
      activeKey = extended() ? extension.activeKey(act) : null;
      activeOther = !activeKey;
    }
  }
  if (!activeKey && body.ext_active === 'on') activeKey = 'ext';
  // Further AMS units the report carries but this installation does not manage (shown as a hint).
  const more = extended() ? 0 : (Array.isArray(body.units) ? body.units.length : 0) + (body.slots?.ext2 ? 1 : 0);
  const task = body.task && !['unknown', 'unavailable', ''].includes(String(body.task)) ? String(body.task) : null;
  const end = body.end && !['unknown', 'unavailable'].includes(String(body.end)) ? String(body.end) : null;
  return {
    status: String(body.status || 'unknown'), progress: num(body.progress), task,
    weight: num(body.weight), trayWeights, slots, activeKey, activeOther, more, end, at: Date.now(),
    // The direct LAN connection knows the external spool's grams too, so a rest there is not the external spool's.
    restOpen: body.weight_rest === 'open',
  };
}

const sigOf = (rep) => (rep.empty ? '' : [rep.trayUuid || '', rep.type || '', rep.color || '', rep.name || ''].join('|'));

function place(key, spoolId) {
  for (const k of Object.keys(db.slots)) if (k !== key && db.slots[k].spoolId === spoolId) { db.slots[k].spoolId = null; db.slots[k].since = null; }
  slotState(key).spoolId = spoolId;
  db.slots[key].since = Date.now();
  const job = ctxOfSlot(key)?.st.job;
  if (job) job.slotSeen[key] = spoolId;
}

// An AMS that starts up reports every slot empty until it has read its trays (seen on an A1 with AMS lite: 16 to
// 41 seconds). For that long after the printer came on, an empty slot that has not been read yet says nothing.
const START_UP = 2 * 60 * 1000;
const startingUp = (st, slot, at) => st.onSince != null && at - st.onSince < START_UP && !slot.read;

// A spool swapped in a slot: the phone and the printer page ask which spool from the stock it is. A chipped spool
// the stock knows is put in place at once and only waits for a confirmation. One open question per slot.
const DAY = 86400000;
function askAbout(key, rep, { spoolId = null, previous = null } = {}) {
  db.slotChanges = (db.slotChanges || []).filter((c) => c.slot !== key);
  db.slotChanges.push({
    id: nextId('w'), slot: key, at: Date.now(), spoolId, previous, chip: !!rep.trayUuid,
    reported: { name: rep.name, type: rep.type, color: rep.color, colors: rep.colors || null, filaId: rep.filaId || null },
  });
}
const forgetQuestion = (key) => { if (db.slotChanges?.some((c) => c.slot === key)) db.slotChanges = db.slotChanges.filter((c) => c.slot !== key); };

export function slotChanges() {
  const fresh = (db.slotChanges || []).filter((c) => Date.now() - c.at < DAY);
  if (fresh.length !== (db.slotChanges || []).length) { db.slotChanges = fresh; save(); }
  return fresh;
}

export function slotChangesView(lang = INSTANCE_LANG) {
  return slotChanges().map((c) => {
    const [pk, k] = splitKey(c.slot);
    const st = ctxOfSlot(c.slot)?.st;
    const label = slotLabel(k, lang, /^ams([5-9]|1\d)$|^ht/.test(k));
    const reported = reportedView(c.reported, lang);
    const what = reported?.match ? `${reported.match.line} ${reported.match.name}` : [reported?.name, reported?.color && '#' + reported.color].filter(Boolean).join(' ');
    // Ready-made texts for the phone's notification, in the language the app asked in.
    const note = c.spoolId != null
      ? { title: tr(lang, 'change.note_chip_title', { slot: label }), body: tr(lang, 'change.note_chip_body', { spool: '#' + c.spoolId, what }) }
      : { title: tr(lang, 'change.note_ask_title', { slot: label }), body: tr(lang, 'change.note_ask_body', { what }) };
    return { ...c, label, printer: (pk ? st?.name : db.printer.name) || null, reported, note };
  });
}

// The answer: this spool sits in the slot now (or none from the stock, spoolId null).
export async function resolveSlotChange(id, spoolId) {
  const c = slotChanges().find((x) => x.id === id);
  if (!c) throw fail(404, 'err.change_unknown');
  if (spoolId != null || db.slots[c.slot]?.spoolId != null) await assignSlot(c.slot, spoolId);
  forgetQuestion(c.slot);
  save();
  return slotChanges();
}

async function syncSlots(ctx, snap) {
  for (const k of Object.keys(snap.slots)) {
    const rep = snap.slots[k], key = ctx.pre + k;
    if (!rep) continue;
    const slot = slotState(key);
    const sig = sigOf(rep);
    if (!rep.empty) slot.read = true;
    if (slot.sig === sig) continue;
    const first = slot.sig === undefined || slot.sig === null;
    if (rep.empty) {
      // Also for a slot without a spool: otherwise its roll coming back would look like a new one.
      if (startingUp(ctx.st, slot, snap.at)) continue;
      slot.sig = sig;
      forgetQuestion(key);
      if (k !== 'ext' && slot.spoolId != null) { slot.spoolId = null; slot.since = null; }
      continue;
    }
    if (rep.trayUuid) {
      // A chipped Bambu Lab spool: look it up by its tag, whether it was created here or scanned with the phone.
      let hit = null;
      try { hit = await findSpoolByTag(rep.trayUuid); } catch { continue; } // Spoolman down: try again on the next snapshot
      slot.sig = sig;
      if (hit) {
        const previous = slot.spoolId;
        place(key, hit.id);
        if (!first) askAbout(key, rep, { spoolId: hit.id, previous });
        continue;
      }
    }
    slot.sig = sig;
    if (first) continue;
    // The printer reports a different filament than before: the assigned spool was swapped. Ask which one it is.
    const previous = slot.spoolId;
    if (slot.spoolId != null) { slot.spoolId = null; slot.since = null; }
    askAbout(key, rep, { previous });
  }
}

// Re-check slots that hold a chipped spool nobody is assigned to yet (e.g. just scanned with the phone).
export async function rematchSlots() {
  let changed = false;
  for (const ctx of contexts()) {
    const snap = ctx.st.snapshot;
    if (!snap) continue;
    for (const k of Object.keys(snap.slots)) {
      const rep = snap.slots[k], key = ctx.pre + k;
      if (!rep || rep.empty || !rep.trayUuid || slotState(key).spoolId != null) continue;
      const hit = await findSpoolByTag(rep.trayUuid).catch(() => null);
      if (hit) { place(key, hit.id); changed = true; }
    }
  }
  if (changed) save();
}

// Slots this installation manages: the first AMS and the external spool of the main printer; with Pro every slot
// of every printer.
export function managed(key) {
  const [pk, k] = splitKey(key);
  if (!pk) return SLOT_KEYS.includes(k) || (extended() && isSlotKey(k));
  return !!ctxOfSlot(key) && isSlotKey(k);
}

export async function assignSlot(key, spoolId) {
  if (!managed(key)) throw fail(400, 'err.unknown_slot');
  forgetQuestion(key); // assigned by hand: that answers an open question about the slot
  if (spoolId == null) {
    slotState(key).spoolId = null; db.slots[key].since = null;
  } else {
    place(key, spoolId);
    // What the printer last said about the slot counts only while it is on: a spool loaded with the printer off
    // is not the one the old report shows. Then the next report is the first about this spool, not a swap.
    const st = ctxOfSlot(key).st;
    const rep = isOn(st) ? st.snapshot?.slots?.[splitKey(key)[1]] : null;
    if (!rep) db.slots[key].sig = null;
    else if (!rep.empty) {
      db.slots[key].sig = sigOf(rep);
      // Remember the chip so this spool is recognised whenever it is loaded again.
      if (rep.trayUuid) await setTag(spoolId, rep.trayUuid).catch((e) => console.error(tr(INSTANCE_LANG, 'log.tag_not_saved'), e.message));
    }
  }
  save();
}

// What a log line says about the spool it was booked from. The label is kept as text, so it survives the
// spool being deleted. If the filament carries the name this app wrote to Spoolman, the catalogue id is kept
// too, and the line can be worded in the language of whoever reads it (see logView).
function labelOf(sp) {
  const f = sp.filament || {};
  const cat = f.external_id ? catalogEntry(f.external_id)?.g : null;
  const ours = !!cat && (f.name === cat.storeDe || f.name === cat.storeEn);
  return {
    label: [f.vendor?.name, f.material, f.name].filter(Boolean).join(' '), color: f.color_hex || (f.multi_color_hexes || '').split(',')[0] || null,
    catalogId: ours ? f.external_id : null, vendor: f.vendor?.name || '', material: f.material || '',
  };
}

async function book(item, spoolId, grams) {
  try {
    const sp = await sm('PUT', `/spool/${spoolId}/use`, { use_weight: grams });
    Object.assign(item, { spoolId, grams, applied: true, error: null, err: null, ...labelOf(sp) });
  } catch (e) {
    // `error` is the text in the language of the instance, `err` lets logView word it for the reader.
    Object.assign(item, { spoolId, grams, applied: false, error: e.message, err: e.key ? { key: e.key, params: e.params || null } : null });
  }
}

async function settle(ctx, result) {
  const p = ctx.st, job = p.job, snap = p.snapshot;
  p.job = null;
  if (snap && snap.task === job.task && snap.weight > 0) {
    job.weight = snap.weight;
    job.restOpen = !!snap.restOpen;
    if (Object.keys(snap.trayWeights).length) job.trayWeights = snap.trayWeights;
  }
  const progress = result === 'finish' ? 100 : Math.max(0, Math.min(100, job.progress ?? 0));
  const factor = progress / 100;
  const items = [];
  const sum = Object.values(job.trayWeights).reduce((a, b) => a + b, 0);
  for (const [slot, g] of Object.entries(job.trayWeights)) items.push({ slot: ctx.pre + slot, planned: g, grams: round1(g * factor) });
  // Grams no tray accounts for came from a slot without a weight of its own: the external spool, or an AMS HT
  // (Home Assistant lists no grams for those). With more than one candidate, or one this installation cannot
  // name, the line stays without a slot and is booked by hand.
  const rest = (job.weight || 0) - sum;
  if (rest > 0.5) {
    const sinks = job.usedSlots.filter((k) => !isTray(k) && !(k in job.trayWeights));
    const slot = job.restOpen || job.usedOther || sinks.length > 1 ? null : sinks[0] || 'ext';
    items.push({ slot: slot && ctx.pre + slot, planned: round1(rest), grams: round1(rest * factor) });
  }
  if (!items.length) for (const slot of job.usedSlots) items.push({ slot: ctx.pre + slot, planned: null, grams: null });
  for (const item of items) {
    item.applied = false; item.spoolId = null; item.error = null;
    const spoolId = (item.slot && (db.slots[item.slot]?.spoolId ?? job.slotSeen[item.slot])) ?? null;
    if (spoolId != null && item.grams > 0) await book(item, spoolId, item.grams);
    else if (spoolId != null) item.spoolId = spoolId;
  }
  db.log.unshift({
    id: nextId('p'), task: job.task || tr(INSTANCE_LANG, 'print.unnamed'), startedAt: job.startedAt, endedAt: Date.now(),
    result, progress, estimated: result !== 'finish', items, printer: p.name || null,
  });
  if (db.log.length > 600) db.log.length = 600;
}

async function step(ctx, snap) {
  const p = ctx.st;
  const wasOn = isOn(p);
  p.snapshot = snap; p.seenAt = snap.at;
  if (!wasOn && isOn(p)) {
    p.onSince = snap.at;
    for (const k of Object.keys(db.slots)) if (ownSlot(ctx, k)) db.slots[k].read = false;
  }
  // A printer that is off says nothing true about its slots (Home Assistant may keep old or empty trays).
  if (isOn(p)) await syncSlots(ctx, snap);
  const st = snap.status;
  if (ACTIVE.has(st)) {
    // A new task name while we still hold a job means we missed the end of the previous print.
    if (p.job && p.job.task && snap.task && p.job.task !== snap.task && (st === 'prepare' || st === 'slicing')) await settle(ctx, 'unklar');
    if (!p.job) p.job = { task: snap.task, startedAt: snap.at, progress: 0, weight: null, trayWeights: {}, usedSlots: [], slotSeen: {} };
    const job = p.job;
    if (!job.task && snap.task) job.task = snap.task;
    if (snap.progress != null) job.progress = snap.progress;
    if (snap.weight > 0) { job.weight = snap.weight; job.trayWeights = snap.trayWeights; job.restOpen = !!snap.restOpen; }
    if (snap.activeKey && !job.usedSlots.includes(snap.activeKey)) job.usedSlots.push(snap.activeKey);
    if (snap.activeOther) job.usedOther = true;
    for (const k of Object.keys(db.slots)) if (ownSlot(ctx, k) && db.slots[k].spoolId != null) job.slotSeen[k] = db.slots[k].spoolId;
  } else if (DONE.has(st) && p.job) {
    await settle(ctx, st === 'finish' ? 'finish' : 'failed');
  }
  save();
}

// Which printer a report is about. The blueprint names it by its Home Assistant device; an older automation
// without that name always means the main printer. The first printer to name itself becomes the main printer.
function route(body) {
  const id = body.printer && typeof body.printer === 'object' && body.printer.id ? String(body.printer.id).slice(0, 80) : null;
  // A device name that still ends in the serial number (A1_0123...) is cut back to the model.
  const name = id && body.printer.name ? String(body.printer.name).replace(/_[0-9A-F]{10,}$/i, '').slice(0, 80) || null : null;
  // A printer removed from the printer page stays away until it is taken back (SpoolCore Pro). A report without
  // a printer id stands for the main printer of an older automation and is ignored under '-'.
  const ignored = db.ignoredPrinters?.[id || '-'];
  if (ignored) {
    if (name) ignored.name = name;
    ignored.seenAt = Date.now();
    save();
    return null;
  }
  const p = db.printer;
  if (!id || !p.id || p.id === id) {
    if (id && !p.id) p.id = id;
    if (name) p.name = name;
    return mainCtx();
  }
  if (extended()) return ctxOf(extension.printer(id, name));
  (db.otherPrinters ||= {})[id] = { name: name || db.otherPrinters[id]?.name || null, seenAt: Date.now() };
  save();
  return null;
}

let chain = Promise.resolve();
export function ingest(body) {
  const run = () => {
    const ctx = route(body);
    return ctx ? step(ctx, normalize(body)) : null;
  };
  chain = chain.then(run).catch((e) => console.error(tr(INSTANCE_LANG, 'log.printer_report'), e));
  return chain;
}

// Without Pro SpoolCore follows one printer. After a printer is replaced, the new one takes its place: the slots
// stay, and the next report keeps every assignment whose filament the new printer reports in the same slot.
export function useInstead(id) {
  const o = db.otherPrinters?.[id];
  if (!o) throw fail(404, 'err.printer_unknown');
  if (db.printer.job) throw fail(409, 'err.printer_busy');
  const old = db.printer;
  delete db.otherPrinters[id];
  if (old.id) db.otherPrinters[old.id] = { name: old.name || null, seenAt: old.seenAt };
  db.printer = { id, name: o.name, snapshot: null, seenAt: null, job: null };
  save();
}

// Whether the printer is on and has reported recently. Only then does a unit it leaves out count as gone.
const isOn = (st) => !!st.seenAt && Date.now() - st.seenAt < 25 * 60 * 1000 && !['offline', 'unavailable', 'unknown'].includes(st.snapshot?.status);

// The slots of a unit beyond the first AMS: AMS 2 holds ams5 to ams8; an AMS HT and the second external spool
// are a slot each.
function unitKeys(group) {
  const m = /^ams([2-4])$/.exec(group);
  if (m) return [1, 2, 3, 4].map((t) => 'ams' + ((Number(m[1]) - 1) * 4 + t));
  return /^ht[1-8]$/.test(group) || group === 'ext2' ? [group] : null;
}

// Forget an AMS unit or a further printer that is gone (SpoolCore Pro). Its slots leave the printer page and the
// spools in them are free again. Both come back by themselves when the printer reports them again.
export function forget({ printer, group } = {}) {
  if (!extended()) throw fail(402, 'err.pro_required');
  if (printer) {
    const st = others().find((p) => p.key === printer);
    if (!st) throw fail(404, 'err.printer_unknown');
    if (st.job) throw fail(409, 'err.printer_busy');
    for (const k of Object.keys(db.slots)) if (k.startsWith(st.key + ':')) delete db.slots[k];
    extension.forget(st.id);
  } else {
    const ctx = group ? ctxOfSlot(group) : null, keys = group ? unitKeys(splitKey(group)[1]) : null;
    if (!ctx || !keys) throw fail(400, 'err.unknown_slot');
    // A printer that is off reports no unit at all, so only a printer that is on can tell which unit is gone.
    if (!isOn(ctx.st)) throw fail(409, 'err.printer_off');
    if (keys.some((k) => ctx.st.snapshot?.slots?.[k])) throw fail(409, 'err.unit_reported');
    for (const k of keys) delete db.slots[ctx.pre + k];
  }
  save();
}

// Remove a printer from the printer page (SpoolCore Pro): its slots are free, the log stays, and its reports are
// ignored until it is taken back. Removing the main printer makes the next one the main printer; its slot keys lose
// their prefix (p2:ams1 becomes ams1) and keep their spools. Returns the removed printer's id ('main' had none: null).
export async function removePrinter(key) {
  if (!extended()) throw fail(402, 'err.pro_required');
  const ctx = key === 'main' ? mainCtx() : (() => { const st = others().find((p) => p.key === key); return st ? ctxOf(st) : null; })();
  if (!ctx) throw fail(404, 'err.printer_unknown');
  // A printer that prints right now stays. One that dropped off mid-print (sold, broken) can go: its print is
  // closed as unclear at its last progress, like a print whose end SpoolCore missed.
  if (ctx.st.job && isOn(ctx.st) && ACTIVE.has(ctx.st.snapshot?.status)) throw fail(409, 'err.printer_busy');
  if (ctx.st.job) await settle(ctx, 'unklar');
  for (const k of Object.keys(db.slots)) if (ownSlot(ctx, k)) {
    // The main printer keeps the five base slots; slots of further units go with the printer.
    if (ctx.pre || !SLOT_KEYS.includes(k)) delete db.slots[k];
    else db.slots[k] = { spoolId: null, sig: undefined, since: null };
  }
  db.slotChanges = (db.slotChanges || []).filter((c) => !ownSlot(ctx, c.slot));
  const id = ctx.st.id || null;
  (db.ignoredPrinters ||= {})[id || '-'] = { name: ctx.st.name || null, seenAt: ctx.st.seenAt || null };
  if (ctx.pre) extension.forget(id);
  else {
    const next = others()[0];
    if (next) {
      const pre = next.key + ':', strip = (k) => (k.startsWith(pre) ? k.slice(pre.length) : k);
      for (const k of Object.keys(db.slots)) if (k.startsWith(pre)) { db.slots[strip(k)] = db.slots[k]; delete db.slots[k]; }
      for (const c of db.slotChanges) if (c.slot?.startsWith(pre)) c.slot = strip(c.slot);
      if (next.job?.slotSeen) next.job.slotSeen = Object.fromEntries(Object.entries(next.job.slotSeen).map(([k, v]) => [strip(k), v]));
      db.printer = { id: next.id, name: next.name, snapshot: next.snapshot, seenAt: next.seenAt, job: next.job, onSince: next.onSince };
      extension.forget(next.id);
    } else db.printer = { snapshot: null, seenAt: null, job: null };
  }
  save();
  return { id };
}

// Taking a printer back needs no Pro: after the licence ends, a removed printer must not stay silent for ever.
export function readdPrinter(id) {
  if (!db.ignoredPrinters?.[id]) throw fail(404, 'err.printer_unknown');
  delete db.ignoredPrinters[id];
  save();
}

// Whether a printer has reported to this installation (the first one is free, every further one needs Pro).
export const hasPrinter = () => !!db.printer.seenAt;

// Adds the exact Bambu Lab filament (name, colour code) when the printer's report identifies one.
function reportedView(rep, lang) {
  if (!rep || rep.empty || !rep.filaId || !rep.color) return rep || null;
  const g = findBambu(rep.filaId, rep.color);
  return g ? { ...rep, match: { id: g.variants[0].id, name: nameOf(g, lang), code: g.code, line: g.line } } : rep;
}

// Which AMS unit a slot belongs to, and what to call it. With one AMS the slots are just numbered.
export function slotLabel(key, lang, multi = false) {
  const m = /^(ams|ht)(\d+)$/.exec(key || '');
  if (!m) return tr(lang, key === 'ext2' ? 'slot.ext2' : key === 'ext' ? 'slot.ext' : 'slot.unknown');
  const n = Number(m[2]);
  if (m[1] === 'ht') return tr(lang, 'slot.ht', { n });
  return multi ? tr(lang, 'slot.unit_tray', { unit: Math.ceil(n / 4), tray: ((n - 1) % 4) + 1 }) : tr(lang, 'slot.tray', { tray: n });
}
const groupOf = (key) => (/^ams/.test(key) ? 'ams' + Math.ceil(Number(key.slice(3)) / 4) : /^ht/.test(key) ? key : 'ext');

function viewOf(ctx, lang) {
  const p = ctx.st, s = p.snapshot, job = p.job;
  const sum = job ? Object.values(job.trayWeights).reduce((a, b) => a + b, 0) : 0;
  // Pro shows every slot the printer has ever reported, so a further AMS keeps its place while the printer is off;
  // without Pro the first AMS and the external spool.
  const extra = extended() ? ALL_SLOT_KEYS.filter((k) => !SLOT_KEYS.includes(k) && (s?.slots?.[k] || ctx.pre + k in db.slots)) : [];
  const keys = ALL_SLOT_KEYS.filter((k) => SLOT_KEYS.includes(k) || extra.includes(k));
  const multi = keys.some((k) => groupOf(k) !== 'ams1' && groupOf(k) !== 'ext');
  const rest = job ? job.weight - sum : 0;
  return {
    id: p.id || null, key: p.key || null, name: p.name || null,
    connected: !!p.seenAt, seenAt: p.seenAt, stale: !p.seenAt || Date.now() - p.seenAt > 25 * 60 * 1000, on: isOn(p),
    status: s?.status || null, printing: !!s && ACTIVE.has(s.status), progress: s?.progress ?? null, task: s?.task || null,
    weight: s?.weight ?? null, end: s?.end || null, more: s?.more || 0,
    slots: keys.map((k) => ({
      key: ctx.pre + k, group: groupOf(k), label: slotLabel(k, lang, multi), reported: reportedView(s?.slots?.[k], lang),
      spoolId: db.slots[ctx.pre + k]?.spoolId ?? null,
      active: !!s && ACTIVE.has(s.status) && s.activeKey === k,
      planned: job ? job.trayWeights[k] ?? (k === 'ext' && rest > 0.5 && !job.restOpen ? round1(rest) : null) : null,
    })),
  };
}

export function printerView(lang = INSTANCE_LANG) {
  // Printers Home Assistant reports that this installation does not follow (without Pro: all but the first).
  const unmanaged = extended() ? [] : Object.entries(db.otherPrinters || {}).map(([id, o]) => ({ id, name: o.name }));
  const ignored = Object.entries(db.ignoredPrinters || {}).map(([id, o]) => ({ id, name: o.name, seenAt: o.seenAt }));
  return { ...viewOf(mainCtx(), lang), others: others().map((st) => viewOf(ctxOf(st), lang)), unmanaged, ignored, changes: slotChangesView(lang) };
}

// The stored log is language-neutral where it can be; these two word it for the reader.
// A print without a name was stored under the instance's word for it: say it in the reader's language.
export const taskName = (task, lang) => (!task || isDefaultText(task, 'print.unnamed') ? tr(lang, 'print.unnamed') : task);
export function itemView(item, lang = INSTANCE_LANG) {
  const { err, catalogId, vendor, material, ...out } = item;
  const g = catalogId ? catalogEntry(catalogId)?.g : null;
  if (g) out.label = [vendor, material, storeNameOf(g, lang)].filter(Boolean).join(' ');
  if (err) out.error = tr(lang, err.key, err.params);
  return out;
}
export const logView = (entry, lang = INSTANCE_LANG) => ({ ...entry, task: taskName(entry.task, lang), items: entry.items.map((it) => itemView(it, lang)) });

function findItem(logId, idx) {
  const entry = db.log.find((e) => e.id === logId);
  const item = entry?.items?.[idx];
  if (!item) throw fail(404, 'err.log_item_gone');
  return item;
}

// Book a log item that could not be booked when the print ended (no spool assigned, weight unknown).
export async function applyLogItem(logId, idx, { spoolId, grams }, lang) {
  const item = findItem(logId, idx);
  if (item.applied) throw fail(409, 'err.already_booked');
  const g = grams != null ? Number(grams) : item.grams;
  if (!(g > 0)) throw fail(400, 'err.amount_grams');
  await getSpool(spoolId);
  await book(item, Number(spoolId), round1(g));
  save();
  if (!item.applied) throw item.err ? fail(502, item.err.key, item.err.params) : item.error ? Object.assign(new Error(item.error), { status: 502 }) : fail(502, 'err.booking_failed');
  return itemView(item, lang);
}

export async function undoLogItem(logId, idx, lang) {
  const item = findItem(logId, idx);
  if (!item.applied) throw fail(409, 'err.not_booked');
  const sp = await getSpool(item.spoolId);
  await sm('PATCH', '/spool/' + item.spoolId, { used_weight: Math.max(0, round1((sp.used_weight || 0) - item.grams)) });
  item.applied = false;
  save();
  return itemView(item, lang);
}
