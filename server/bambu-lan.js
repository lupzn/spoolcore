// Reading a Bambu Lab printer directly in the LAN, without Home Assistant.
//
// The printer publishes its state over MQTT (TLS, port 8883, user "bblp", the LAN access code as password) on
// device/<serial>/report. The first report after "pushall" is complete, later ones carry only what changed. This
// module merges them and turns the merged state into the report the Home Assistant blueprint sends, so the rest of
// SpoolCore books a print the same way whichever way the report came. SpoolCore only reads; it never sends the
// printer a command other than the request for a full report.
import crypto from 'node:crypto';
import { connect } from './mqtt.js';
import { download } from './ftps.js';
import { zipEntry, sliceFilaments, plateOf, gramsPerTray } from './threemf.js';

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

// Arrays of AMS units and trays come with an id per entry; a later report names only the entries that changed.
// A tray that comes with nothing but its id has been taken out.
function mergeList(old, add, inner) {
  const out = Array.isArray(old) ? old.map((x) => ({ ...x })) : [];
  for (const item of add) {
    const i = out.findIndex((x) => String(x.id) === String(item?.id));
    if (i < 0) out.push(item);
    else if (inner && Array.isArray(item[inner])) out[i] = { ...out[i], ...item, [inner]: mergeList(out[i][inner], item[inner]) };
    else if (Object.keys(item).length === 1) out[i] = { id: item.id };
    else out[i] = { ...out[i], ...item };
  }
  return out;
}

export function merge(state, msg) {
  const p = msg?.print;
  if (!isObj(p)) return state;
  const prev = state.print || {};
  const next = { ...prev, ...p };
  if (isObj(p.ams)) {
    next.ams = { ...prev.ams, ...p.ams };
    if (Array.isArray(p.ams.ams)) next.ams.ams = mergeList(prev.ams?.ams, p.ams.ams, 'tray');
  }
  if (isObj(p.vt_tray)) next.vt_tray = Object.keys(p.vt_tray).length === 1 ? { id: p.vt_tray.id } : { ...prev.vt_tray, ...p.vt_tray };
  return { ...state, print: next };
}

// Bambu Lab's own filaments have ids like GFA00; ids ending in 99 are its generic profiles (GFL99 Generic PLA).
function nameOf(t) {
  const idx = String(t.tray_info_idx || ''), sub = String(t.tray_sub_brands || '').trim(), type = String(t.tray_type || '');
  if (/^GF[A-Z]\d{2}$/.test(idx) && !/99$/.test(idx)) return 'Bambu ' + (sub || type);
  if (/^GF[A-Z]99$/.test(idx)) return 'Generic ' + type;
  return sub || type;
}

// One tray as the Home Assistant tray sensor shows it: state = name, attributes = type, color, ids.
function trayOf(t) {
  if (!isObj(t) || !t.tray_type) return { state: 'Empty', empty: true };
  const name = nameOf(t);
  return {
    state: name, name, type: t.tray_type, empty: false,
    color: t.tray_color ? '#' + t.tray_color : null,
    cols: Array.isArray(t.cols) ? t.cols.map((c) => '#' + c) : [],
    tray_uuid: t.tray_uuid || '', tag_uid: t.tag_uid || '', filament_id: t.tray_info_idx || null,
  };
}

const STATES = { IDLE: 'idle', PREPARE: 'prepare', SLICING: 'slicing', RUNNING: 'running', PAUSE: 'pause', FINISH: 'finish', FAILED: 'failed' };

// tray_now counts all AMS trays from 0 (unit * 4 + tray); 254 is the external spool, 255 means none.
// AMS HT units have ids from 128 and one tray each.
function activeOf(now) {
  const n = parseInt(now, 10);
  if (!Number.isInteger(n) || n === 255) return {};
  if (n === 254) return { ams_index: 255, tray_index: 0 };
  if (n >= 128 && n <= 135) return { ams_index: n, tray_index: 0 };
  if (n >= 0 && n < 16) return { ams_index: Math.floor(n / 4), tray_index: n % 4 };
  return {};
}

export function toReport(state, printer = {}, weights = null) {
  const p = state?.print || {};
  const w = weights && weights.key === taskKey(p) ? weights : null;
  const units = Array.isArray(p.ams?.ams) ? p.ams.ams : [];
  const first = units.find((u) => String(u.id) === '0');
  const trays = (u) => Object.fromEntries([0, 1, 2, 3].map((i) => [i, (u?.tray || []).find((t) => String(t.id) === String(i))]));
  const slots = {};
  if (first) { const t = trays(first); for (let i = 0; i < 4; i++) slots['ams' + (i + 1)] = trayOf(t[i]); }
  else for (let i = 1; i <= 4; i++) slots['ams' + i] = { state: 'unknown' };
  const vt = trayOf(p.vt_tray);
  slots.ext = vt.empty ? { state: 'Empty' } : vt;
  const more = units.filter((u) => String(u.id) !== '0').map((u) => {
    const id = parseInt(u.id, 10), n = id >= 128 ? id : id + 1, t = trays(u);
    return { n, trays: Object.fromEntries((id >= 128 ? [0] : [0, 1, 2, 3]).map((i) => [i + 1, trayOf(t[i])])) };
  }).filter((u) => (u.n >= 2 && u.n <= 4) || (u.n >= 128 && u.n <= 135));
  return {
    printer: { id: printer.id || '', name: printer.name || '' },
    status: STATES[String(p.gcode_state || '').toUpperCase()] || (p.gcode_state ? String(p.gcode_state).toLowerCase() : 'unknown'),
    progress: p.mc_percent ?? null,
    task: p.subtask_name || '',
    // Grams per tray from the print file. The rest is open: this connection knows the external spool's grams too.
    weight: w ? w.total : '0', weight_attrs: w ? w.attrs : {}, weight_rest: w ? 'open' : '',
    end: '',
    active: activeOf(p.ams?.tray_now),
    ext_active: 'off',
    slots,
    units: more,
  };
}

// ---------- grams per tray from the print file ----------

// One print: its name and gcode path, so the grams of an earlier print are never reused.
export const taskKey = (p) => `${p?.subtask_name || ''}|${p?.gcode_file || ''}`;

// Where the printer keeps the print file. Printed from Bambu Studio in the LAN it lies on the SD card under its
// own name; sent through the cloud it lands in /cache. The exact place differs between models and firmware, so
// SpoolCore tries these in turn (not yet checked on every model).
export function filePaths(p) {
  const name = String(p?.subtask_name || ''), g = String(p?.gcode_file || '');
  const out = [];
  if (/\.3mf$/i.test(g)) out.push(g.startsWith('/') ? g : '/' + g);
  if (name) out.push(`/cache/${name}.gcode.3mf`, `/${name}.gcode.3mf`, `/cache/${name}.3mf`, `/${name}.3mf`);
  return [...new Set(out)];
}

// What sits in each slot, by Bambu filament id and colour, for matching the print file's filaments.
function traysOf(p) {
  const out = {};
  const one = (t) => (isObj(t) && t.tray_type ? { idx: t.tray_info_idx || null, color: String(t.tray_color || '').slice(0, 6).toUpperCase() } : null);
  for (const u of Array.isArray(p.ams?.ams) ? p.ams.ams : []) {
    const id = parseInt(u.id, 10);
    for (const t of Array.isArray(u.tray) ? u.tray : []) {
      const i = parseInt(t.id, 10);
      if (id >= 0 && id <= 3 && i >= 0 && i <= 3) out['ams' + (id * 4 + i + 1)] = one(t);
      else if (id >= 128 && id <= 135) out['ht' + (id - 127)] = one(t);
    }
  }
  out.ext = one(p.vt_tray);
  return out;
}

function activeSlot(p) {
  const a = activeOf(p.ams?.tray_now);
  if (a.ams_index === 255) return 'ext';
  if (a.ams_index >= 128) return 'ht' + (a.ams_index - 127);
  return a.ams_index != null ? 'ams' + (a.ams_index * 4 + a.tray_index + 1) : null;
}

// Tray number as the printer counts them -> slot key: 0-15 AMS trays, 128-135 AMS HT units, 254 the external spool.
const slotOfTray = (n) => (n >= 0 && n <= 15 ? 'ams' + (n + 1) : n >= 128 && n <= 135 ? 'ht' + (n - 127) : n === 254 ? 'ext' : null);

// The ams_mapping of a print job: entry i names the tray for filament i + 1 of the file, -1 means unused.
// Seen on a real A1: filament id 2, ams_mapping [-1, 3], printed from slot 4.
export function mappingOf(list) {
  if (!Array.isArray(list)) return null;
  const out = {};
  list.forEach((n, i) => { const key = slotOfTray(Number(n)); if (key) out[i + 1] = key; });
  return out;
}

// The filaments of the plate being printed, with their grams. Null if the file names no plate to read.
// plateHint is the gcode path of the job (Metadata/plate_2.gcode), where the printer told it.
export function fileFilaments(p, xml, plateHint = null) {
  const plate = plateOf(plateHint || p?.gcode_file, xml);
  const filaments = plate == null ? [] : sliceFilaments(xml, plate);
  return filaments.length ? filaments : null;
}

// Those filaments spread over the trays as the printer reports them right now.
export const spread = (filaments, p, mapping = null) => gramsPerTray(filaments, traysOf(p), activeSlot(p), mapping);

export function weightsFor(p, xml) {
  const filaments = fileFilaments(p, xml);
  return filaments ? { key: taskKey(p), ...spread(filaments, p) } : null;
}

// The printer's id in SpoolCore: derived from the serial number, so neither the log nor the store shows it.
export const printerId = (serial) => 'lan-' + crypto.createHash('sha256').update(String(serial)).digest('hex').slice(0, 12);

// Keeps a connection to one printer and hands every change to `onReport`, at most every `settle` ms.
// Retries a lost connection with growing pauses; stops for good when the access code is refused.
export function watchPrinter({ host, serial, code, name = '', onReport, onStatus = () => {}, settle = 1500, port = 8883, tls = true, firstRetry = 5000,
  fetchFile = (path) => download({ host, tls, user: 'bblp', pass: code, path }), onRaw = null, heartbeat = 5 * 60 * 1000 }) {
  let state = {}, client = null, timer = null, retry = null, wait = firstRetry, stopped = false, job = null, tried = null;
  // The print job as the printer echoed it when it was sent from the slicer: its name, the plate, and which tray
  // feeds each filament. A print started another way has none, and then the trays are matched instead.
  let plan = null;
  const id = printerId(serial);
  // Random per watcher: two installations on one printer must not share an id, or the broker drops one of them.
  const clientId = 'spoolcore-' + crypto.randomBytes(6).toString('hex');
  // The grams of the running print per tray. Which tray a filament comes from can become clear only after the
  // print started (the printer loads it then), and must not get lost when it unloads at the end: the answer that
  // leaves the fewest grams open is kept.
  const weightsNow = () => {
    if (!job || job.key !== taskKey(state.print)) return null;
    const now = spread(job.filaments, state.print, job.mapping);
    if (!job.best || now.open < job.best.open) job.best = now;
    return { key: job.key, ...job.best };
  };
  // A printer sends a message about every second, mostly temperatures. Only a report that differs in what SpoolCore
  // reads is handed on (each one makes the server write its store), plus one every `heartbeat` ms as a sign of life.
  let lastSent = '', lastAt = 0;
  const flush = () => {
    timer = null;
    const report = toReport(state, { id, name }, weightsNow());
    const text = JSON.stringify(report);
    if (text === lastSent && Date.now() - lastAt < heartbeat) return;
    lastSent = text;
    lastAt = Date.now();
    onReport(report);
  };
  // Once per print, when it starts: fetch the print file and read the grams per tray out of it.
  const fetchWeights = async (p) => {
    const key = taskKey(p);
    const mine = plan && plan.name === p.subtask_name ? plan : null;
    for (const path of filePaths(p)) {
      try {
        const xml = zipEntry(await fetchFile(path), 'Metadata/slice_info.config');
        const filaments = xml && fileFilaments(p, xml.toString('utf8'), mine?.plate);
        if (filaments && taskKey(state.print) === key) { job = { key, filaments, best: null, mapping: mine?.mapping || null }; if (!timer) timer = setTimeout(flush, settle); }
        if (filaments) return;
      } catch (e) {
        if (e.code !== 'missing') { onStatus('file', e.code || e.message); return; }
      }
    }
    onStatus('nofile');
  };
  const open = () => {
    client = connect({ host, port, tls, username: 'bblp', password: code, clientId });
    client.on('connect', () => {
      wait = firstRetry;
      // A new connection starts from nothing: the printer may have been switched off in between, and `pushall`
      // brings its whole state anyway. The first report is handed on even if it says what the last one said,
      // because whoever was told the printer is off must hear that it is back.
      state = {};
      lastSent = '';
      onStatus('connected');
      client.subscribe(`device/${serial}/report`);
      client.publish(`device/${serial}/request`, JSON.stringify({ pushing: { sequence_id: '0', command: 'pushall' } }));
    });
    client.on('message', (topic, payload) => {
      let msg;
      try { msg = JSON.parse(payload.toString()); } catch { return; }
      onRaw?.(msg); // diagnostics only: every message as it came
      if (isObj(msg.print) && msg.print.command === 'project_file') {
        plan = { name: String(msg.print.subtask_name || ''), plate: msg.print.param || null, mapping: mappingOf(msg.print.ams_mapping) };
      }
      const next = merge(state, msg);
      if (next === state) return;
      state = next;
      const p = state.print;
      if (['PREPARE', 'RUNNING'].includes(String(p.gcode_state).toUpperCase()) && p.subtask_name && tried !== taskKey(p)) {
        tried = taskKey(p);
        fetchWeights(p);
      }
      if (!timer) timer = setTimeout(flush, settle);
    });
    client.on('error', (err) => {
      if (err.code === 'auth') { stopped = true; onStatus('auth'); }
      else onStatus('error', err.code || err.message);
    });
    client.on('close', () => {
      // A report still waiting to be handed on is from before: after "closed" it would say the printer is on.
      clearTimeout(timer);
      timer = null;
      onStatus('closed');
      if (stopped) return;
      retry = setTimeout(open, wait);
      wait = Math.min(wait * 2, 5 * 60 * 1000);
    });
  };
  open();
  return { id, stop() { stopped = true; clearTimeout(timer); clearTimeout(retry); client?.end(); } };
}
