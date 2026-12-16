// The small MQTT client SpoolCore uses to read a Bambu Lab printer in the LAN, against a fake broker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import { connect } from '../server/mqtt.js';

// Remaining length as MQTT encodes it: 7 bits per byte, high bit set while more bytes follow.
const len = (n) => { const out = []; do { let b = n % 128; n = Math.floor(n / 128); if (n > 0) b |= 128; out.push(b); } while (n > 0); return Buffer.from(out); };
const packet = (type, body) => Buffer.concat([Buffer.from([type]), len(body.length), body]);
const str = (s) => { const b = Buffer.from(s); return Buffer.concat([Buffer.from([b.length >> 8, b.length & 255]), b]); };

// A broker that knows one user, answers SUBSCRIBE, and lets the test push messages to the client.
function fakeBroker({ user = 'bblp', pass = '12345678' } = {}) {
  const seen = { connect: null, clientIds: [], subscribed: [], published: [], pings: 0 };
  let sock = null;
  const server = net.createServer((s) => {
    s.setNoDelay(true); // several messages in a row leave at once; Linux would hold the later ones back for ~40 ms
    sock = s;
    let buf = Buffer.alloc(0);
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (buf.length < 2) return;
        let mul = 1, rl = 0, i = 1, b;
        do { b = buf[i++]; rl += (b & 127) * mul; mul *= 128; } while (b & 128);
        if (buf.length < i + rl) return;
        const type = buf[0] >> 4, body = buf.subarray(i, i + rl);
        buf = buf.subarray(i + rl);
        if (type === 1) {
          let o = 2 + body.readUInt16BE(0) + 1; // protocol name, level
          const flags = body[o]; o += 3; // flags, keepalive
          const field = () => { const n = body.readUInt16BE(o); const v = body.subarray(o + 2, o + 2 + n).toString(); o += 2 + n; return v; };
          const clientId = field(), username = flags & 128 ? field() : null, password = flags & 64 ? field() : null;
          seen.connect = { clientId, username, password, clean: !!(flags & 2) };
          seen.clientIds.push(clientId);
          s.write(packet(0x20, Buffer.from([0, username === user && password === pass ? 0 : 5])));
        } else if (type === 8) {
          const id = body.readUInt16BE(0), n = body.readUInt16BE(2);
          seen.subscribed.push(body.subarray(4, 4 + n).toString());
          s.write(packet(0x90, Buffer.from([id >> 8, id & 255, 0])));
        } else if (type === 3) {
          const n = body.readUInt16BE(0);
          seen.published.push({ topic: body.subarray(2, 2 + n).toString(), payload: body.subarray(2 + n).toString() });
        } else if (type === 12) {
          seen.pings++;
          s.write(Buffer.from([0xd0, 0]));
        }
      }
    });
  });
  const send = (topic, payload) => sock.write(packet(0x30, Buffer.concat([str(topic), Buffer.from(payload)])));
  return { server, seen, send, drop: () => sock?.destroy() };
}

async function start(opts) {
  const b = fakeBroker(opts);
  b.server.listen(0, '127.0.0.1');
  await once(b.server, 'listening');
  return { ...b, port: b.server.address().port };
}

test('connects with user and password, subscribes, and receives a message', async () => {
  const b = await start();
  const c = connect({ host: '127.0.0.1', port: b.port, tls: false, username: 'bblp', password: '12345678', clientId: 'spoolcore-test' });
  await once(c, 'connect');
  assert.deepEqual(b.seen.connect, { clientId: 'spoolcore-test', username: 'bblp', password: '12345678', clean: true });
  c.subscribe('device/SERIAL/report');
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(b.seen.subscribed, ['device/SERIAL/report']);
  const got = once(c, 'message');
  b.send('device/SERIAL/report', '{"print":{"mc_percent":5}}');
  const [topic, payload] = await got;
  assert.equal(topic, 'device/SERIAL/report');
  assert.deepEqual(JSON.parse(payload.toString()), { print: { mc_percent: 5 } });
  c.end();
  b.server.close();
});

test('reads messages of every size, also several in one chunk and one split over chunks', async () => {
  const b = await start();
  const c = connect({ host: '127.0.0.1', port: b.port, tls: false, username: 'bblp', password: '12345678' });
  await once(c, 'connect');
  const sizes = [10, 200, 20000, 3000000];
  const got = [];
  const all = new Promise((resolve) => c.on('message', (t, p) => { got.push(p.length); if (got.length === sizes.length) resolve(); }));
  for (const n of sizes) b.send('t', 'x'.repeat(n));
  await all;
  assert.deepEqual(got, sizes);
  c.end();
  b.server.close();
});

test('publishes a message to the broker', async () => {
  const b = await start();
  const c = connect({ host: '127.0.0.1', port: b.port, tls: false, username: 'bblp', password: '12345678' });
  await once(c, 'connect');
  c.publish('device/SERIAL/request', JSON.stringify({ pushing: { sequence_id: '0', command: 'pushall' } }));
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(b.seen.published[0].topic, 'device/SERIAL/request');
  assert.equal(JSON.parse(b.seen.published[0].payload).pushing.command, 'pushall');
  c.end();
  b.server.close();
});

test('a wrong access code ends in an auth error, not in endless retries', async () => {
  const b = await start();
  const c = connect({ host: '127.0.0.1', port: b.port, tls: false, username: 'bblp', password: 'wrong' });
  const [err] = await once(c, 'error');
  assert.equal(err.code, 'auth');
  c.end();
  b.server.close();
});

test('pings while idle and reports a closed connection', async () => {
  const b = await start();
  const c = connect({ host: '127.0.0.1', port: b.port, tls: false, username: 'bblp', password: '12345678', keepalive: 0.1 });
  await once(c, 'connect');
  await new Promise((r) => setTimeout(r, 250));
  assert.ok(b.seen.pings >= 1);
  const closed = once(c, 'close');
  b.drop();
  await closed;
  c.end();
  b.server.close();
});

// ---------- the whole way: fake printer -> watchPrinter -> report ----------
import { watchPrinter } from '../server/bambu-lan.js';

// No print file on the printer: keeps a test from opening a real FTP connection when a print starts.
const noFile = async () => { throw Object.assign(new Error('no file'), { code: 'missing' }); };

// Closes the fake printer and the watcher after a test, also when an assertion failed on the way.
const cleanup = (t, b, w) => t.after(() => { w?.stop(); b.drop(); b.server.close(); });

test('watchPrinter asks for a full report, merges the changes and hands over one blueprint report', async (t) => {
  const b = await start();
  const reports = [];
  const w = watchPrinter({ host: '127.0.0.1', port: b.port, tls: false, serial: 'SERIAL1', code: '12345678', name: 'A1', settle: 150, fetchFile: noFile, onReport: (r) => reports.push(r) });
  cleanup(t, b, w);
  await new Promise((r) => setTimeout(r, 80));
  assert.deepEqual(b.seen.subscribed, ['device/SERIAL1/report']);
  assert.equal(JSON.parse(b.seen.published[0].payload).pushing.command, 'pushall');
  assert.equal(b.seen.published[0].topic, 'device/SERIAL1/request');
  b.send('device/SERIAL1/report', JSON.stringify({ print: { gcode_state: 'RUNNING', mc_percent: 10, subtask_name: 'Würfel' } }));
  b.send('device/SERIAL1/report', JSON.stringify({ print: { mc_percent: 11 } }));
  b.send('device/SERIAL1/report', 'not json');
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(reports.length, 1, 'changes close together become one report');
  assert.equal(reports[0].status, 'running');
  assert.equal(reports[0].progress, 11);
  assert.equal(reports[0].task, 'Würfel');
  assert.equal(reports[0].printer.name, 'A1');
  assert.doesNotMatch(JSON.stringify(reports[0]), /SERIAL1/, 'the report does not carry the serial number');
});

test('watchPrinter connects again after the printer dropped the connection', async (t) => {
  const b = await start();
  let connects = 0;
  b.server.on('connection', () => connects++);
  const w = watchPrinter({ host: '127.0.0.1', port: b.port, tls: false, serial: 'S', code: '12345678', onReport: () => {}, firstRetry: 20 });
  cleanup(t, b, w);
  await new Promise((r) => setTimeout(r, 60));
  b.drop();
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(connects, 2);
});

test('watchPrinter stops for good when the access code is wrong', async (t) => {
  const b = await start();
  const states = [];
  let connects = 0;
  b.server.on('connection', () => connects++);
  const w = watchPrinter({ host: '127.0.0.1', port: b.port, tls: false, serial: 'S', code: 'wrong', onReport: () => {}, onStatus: (s) => states.push(s), firstRetry: 20 });
  cleanup(t, b, w);
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(states.includes('auth'));
  assert.equal(connects, 1, 'no second try with a refused code');
});

test('watchPrinter fetches the print file once when a print starts and reports its grams', async (t) => {
  const { zip } = await import('./zip-helper.mjs');
  const b = await start();
  const reports = [], asked = [];
  const file = zip([['Metadata/slice_info.config', '<config><plate><metadata key="index" value="1"/><filament id="1" tray_info_idx="GFA00" type="PLA" color="#C12E1F" used_g="9.50"/></plate></config>']]);
  const fetchFile = async (p) => { asked.push(p); if (p !== '/cache/Clip.gcode.3mf') throw Object.assign(new Error('no'), { code: 'missing' }); return file; };
  const w = watchPrinter({ host: '127.0.0.1', port: b.port, tls: false, serial: 'S', code: '12345678', settle: 20, fetchFile, onReport: (r) => reports.push(r) });
  cleanup(t, b, w);
  await new Promise((r) => setTimeout(r, 60));
  const tray = { id: '0', tray_type: 'PLA', tray_sub_brands: 'PLA Basic', tray_color: 'C12E1FFF', tray_info_idx: 'GFA00' };
  b.send('device/S/report', JSON.stringify({ print: { gcode_state: 'RUNNING', mc_percent: 1, subtask_name: 'Clip', gcode_file: '/data/Metadata/plate_1.gcode', ams: { tray_now: '0', ams: [{ id: '0', tray: [tray, { id: '1' }, { id: '2' }, { id: '3' }] }] } } }));
  await new Promise((r) => setTimeout(r, 150));
  b.send('device/S/report', JSON.stringify({ print: { mc_percent: 50 } }));
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(asked, ['/cache/Clip.gcode.3mf'], 'one file, fetched once');
  const last = reports.at(-1);
  assert.equal(last.progress, 50);
  assert.deepEqual(last.weight_attrs, { 'AMS 1 Tray 1': 9.5 });
  assert.equal(last.weight, 9.5);
});

test('watchPrinter says so when the print file is missing or cannot be loaded', async (t) => {
  const b = await start();
  const seen = [];
  let fail = { code: 'missing' };
  const fetchFile = async () => { throw Object.assign(new Error('x'), fail); };
  const w = watchPrinter({ host: '127.0.0.1', port: b.port, tls: false, serial: 'S', code: '12345678', settle: 20, fetchFile, onReport: () => {}, onStatus: (s, d) => seen.push(d ? `${s}:${d}` : s) });
  cleanup(t, b, w);
  await new Promise((r) => setTimeout(r, 60));
  b.send('device/S/report', JSON.stringify({ print: { gcode_state: 'RUNNING', subtask_name: 'A' } }));
  await new Promise((r) => setTimeout(r, 80));
  fail = { code: 'timeout' };
  b.send('device/S/report', JSON.stringify({ print: { subtask_name: 'B' } }));
  await new Promise((r) => setTimeout(r, 80));
  assert.deepEqual(seen.filter((s) => s.startsWith('nofile') || s.startsWith('file')), ['nofile', 'file:timeout']);
});

test('two installations watching the same printer log in under different client ids', async (t) => {
  // A broker drops the older connection when a second one uses the same id; the probe and the real stock would
  // then throw each other out of the printer in turn.
  const b = await start();
  const one = watchPrinter({ host: '127.0.0.1', port: b.port, tls: false, serial: 'S', code: '12345678', onReport: () => {} });
  const two = watchPrinter({ host: '127.0.0.1', port: b.port, tls: false, serial: 'S', code: '12345678', onReport: () => {} });
  cleanup(t, b, one);
  t.after(() => two.stop());
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(b.seen.clientIds.length, 2);
  assert.notEqual(b.seen.clientIds[0], b.seen.clientIds[1]);
  assert.ok(b.seen.clientIds.every((id) => id.startsWith('spoolcore-') && id.length <= 23), 'short enough for any MQTT 3.1.1 broker');
});

test('the tray of a one-colour print is settled once the printer loads it, and stays settled after it unloads', async (t) => {
  const { zip } = await import('./zip-helper.mjs');
  const b = await start();
  const reports = [];
  const file = zip([['Metadata/slice_info.config', '<config><plate><metadata key="index" value="1"/><filament id="1" tray_info_idx="GFA00" type="PLA" color="#000000" used_g="21.50"/></plate></config>']]);
  const w = watchPrinter({ host: '127.0.0.1', port: b.port, tls: false, serial: 'S', code: '12345678', settle: 20, fetchFile: async () => file, onReport: (r) => reports.push(r) });
  cleanup(t, b, w);
  await new Promise((r) => setTimeout(r, 60));
  const twin = (id) => ({ id, tray_type: 'PLA', tray_color: '000000FF', tray_info_idx: 'GFA00' });
  // Preparing: two black spools the file cannot tell apart, and nothing loaded yet.
  b.send('device/S/report', JSON.stringify({ print: { gcode_state: 'PREPARE', subtask_name: 'Clip', gcode_file: '/data/Metadata/plate_1.gcode', ams: { tray_now: '255', ams: [{ id: '0', tray: [{ id: '0' }, { id: '1' }, twin('2'), twin('3')] }] } } }));
  await new Promise((r) => setTimeout(r, 120));
  assert.deepEqual(reports.at(-1).weight_attrs, {}, 'open while the printer has not loaded a tray');
  b.send('device/S/report', JSON.stringify({ print: { gcode_state: 'RUNNING', mc_percent: 5, ams: { tray_now: '3' } } }));
  await new Promise((r) => setTimeout(r, 120));
  assert.deepEqual(reports.at(-1).weight_attrs, { 'AMS 1 Tray 4': 21.5 });
  b.send('device/S/report', JSON.stringify({ print: { gcode_state: 'FINISH', mc_percent: 100, ams: { tray_now: '255' } } }));
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(reports.at(-1).status, 'finish');
  assert.deepEqual(reports.at(-1).weight_attrs, { 'AMS 1 Tray 4': 21.5 }, 'unloading at the end does not undo it');
});

test('a trace gets every message as the printer sent it, for diagnosing a printer nobody has tested yet', async (t) => {
  const b = await start();
  const raw = [];
  const w = watchPrinter({ host: '127.0.0.1', port: b.port, tls: false, serial: 'S', code: '12345678', settle: 20, fetchFile: noFile, onReport: () => {}, onRaw: (m) => raw.push(m) });
  cleanup(t, b, w);
  await new Promise((r) => setTimeout(r, 60));
  b.send('device/S/report', JSON.stringify({ print: { gcode_state: 'IDLE', wifi_signal: '-40dBm' } }));
  b.send('device/S/report', 'not json');
  await new Promise((r) => setTimeout(r, 80));
  assert.deepEqual(raw, [{ print: { gcode_state: 'IDLE', wifi_signal: '-40dBm' } }]);
});

test('temperatures and other chatter do not become reports; a real change does, and a heartbeat keeps the printer alive', async (t) => {
  // A real A1 sends a message about every second, mostly temperatures. Each report makes the server write its store.
  const b = await start();
  const reports = [];
  const w = watchPrinter({ host: '127.0.0.1', port: b.port, tls: false, serial: 'S', code: '12345678', settle: 20, heartbeat: 400, fetchFile: noFile, onReport: (r) => reports.push(r) });
  cleanup(t, b, w);
  await new Promise((r) => setTimeout(r, 60));
  b.send('device/S/report', JSON.stringify({ print: { gcode_state: 'IDLE', nozzle_temper: 21.1 } }));
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(reports.length, 1, 'the first report always goes out');
  for (const temp of [21.2, 21.3, 21.4]) {
    b.send('device/S/report', JSON.stringify({ print: { nozzle_temper: temp, wifi_signal: '-30dBm' } }));
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(reports.length, 1, 'nothing SpoolCore reads has changed');
  b.send('device/S/report', JSON.stringify({ print: { gcode_state: 'RUNNING', mc_percent: 1 } }));
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(reports.length, 2);
  assert.equal(reports[1].status, 'running');
  await new Promise((r) => setTimeout(r, 420));
  b.send('device/S/report', JSON.stringify({ print: { nozzle_temper: 220 } }));
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(reports.length, 3, 'after the heartbeat time an unchanged report goes out again');
});

test('a print job echoed by the printer settles every filament exactly, and is not reused for the next print', async (t) => {
  // The messages of a real A1 printing from Bambu Studio in LAN mode: the job first, then the status.
  const { zip } = await import('./zip-helper.mjs');
  const b = await start();
  const reports = [];
  const file = zip([['Metadata/slice_info.config', '<config><plate><metadata key="index" value="1"/><filament id="1" tray_info_idx="GFA00" type="PLA" color="#000000" used_g="5.00"/><filament id="2" tray_info_idx="GFA00" type="PLA" color="#000000" used_g="13.00"/></plate></config>']]);
  const w = watchPrinter({ host: '127.0.0.1', port: b.port, tls: false, serial: 'S', code: '12345678', settle: 20, fetchFile: async () => file, onReport: (r) => reports.push(r) });
  cleanup(t, b, w);
  await new Promise((r) => setTimeout(r, 60));
  const twin = (id) => ({ id, tray_type: 'PLA', tray_color: '000000FF', tray_info_idx: 'GFA00' });
  b.send('device/S/report', JSON.stringify({ print: { gcode_state: 'IDLE', gcode_file: '', subtask_name: '', ams: { tray_now: '255', ams: [{ id: '0', tray: [{ id: '0' }, { id: '1' }, twin('2'), twin('3')] }] } } }));
  await new Promise((r) => setTimeout(r, 60));
  b.send('device/S/report', JSON.stringify({ print: { command: 'project_file', subtask_name: 'Halter', url: 'ftp://Halter.gcode.3mf', param: 'Metadata/plate_1.gcode', ams_mapping: [2, 3], use_ams: true } }));
  b.send('device/S/report', JSON.stringify({ print: { command: 'push_status', gcode_file: 'Halter.gcode.3mf', subtask_name: 'Halter', gcode_state: 'RUNNING' } }));
  await new Promise((r) => setTimeout(r, 150));
  assert.deepEqual(reports.at(-1).weight_attrs, { 'AMS 1 Tray 3': 5, 'AMS 1 Tray 4': 13 }, 'two spools nothing else could tell apart');
  b.send('device/S/report', JSON.stringify({ print: { gcode_state: 'FINISH', mc_percent: 100 } }));
  await new Promise((r) => setTimeout(r, 80));
  // The same file again, started without a job message (from the printer's screen): the old mapping must not be used.
  b.send('device/S/report', JSON.stringify({ print: { gcode_state: 'RUNNING', mc_percent: 0, subtask_name: 'Halter zwei', gcode_file: 'Halter zwei.gcode.3mf' } }));
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(reports.at(-1).task, 'Halter zwei');
  assert.deepEqual(reports.at(-1).weight_attrs, {}, 'without a mapping the twins stay open');
});

test('with several plates in the file, the plate named by the print job is the one that counts', async (t) => {
  const { zip } = await import('./zip-helper.mjs');
  const b = await start();
  const reports = [];
  const plate = (n, g) => `<plate><metadata key="index" value="${n}"/><filament id="1" tray_info_idx="GFA00" type="PLA" color="#000000" used_g="${g}"/></plate>`;
  const file = zip([['Metadata/slice_info.config', `<config>${plate(1, '4.00')}${plate(2, '27.00')}</config>`]]);
  const w = watchPrinter({ host: '127.0.0.1', port: b.port, tls: false, serial: 'S', code: '12345678', settle: 20, fetchFile: async () => file, onReport: (r) => reports.push(r) });
  cleanup(t, b, w);
  await new Promise((r) => setTimeout(r, 60));
  b.send('device/S/report', JSON.stringify({ print: { command: 'project_file', subtask_name: 'Kiste', param: 'Metadata/plate_2.gcode', ams_mapping: [0] } }));
  b.send('device/S/report', JSON.stringify({ print: { gcode_state: 'RUNNING', subtask_name: 'Kiste', gcode_file: 'Kiste.gcode.3mf', ams: { tray_now: '0', ams: [{ id: '0', tray: [{ id: '0', tray_type: 'PLA', tray_color: '000000FF', tray_info_idx: 'GFA00' }] }] } } }));
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(reports.at(-1).weight, 27);
  assert.deepEqual(reports.at(-1).weight_attrs, { 'AMS 1 Tray 1': 27 });
});

// ---------- a printer that goes away and comes back ----------
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openLan } from '../server/lan.js';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// Waits for something to become true instead of guessing how long it takes (a loaded CI runner is slow).
async function until(what, check, ms = 5000) {
  for (const end = Date.now() + ms; Date.now() < end; await pause(10)) if (check()) return;
  assert.fail('waited in vain for: ' + what);
}
const connected = (b, n) => until(`connection ${n} to the printer`, () => b.seen.subscribed.length >= n);
const IDLE = JSON.stringify({ print: { gcode_state: 'IDLE' } });

test('the first report after the connection came back is handed on, also when nothing changed', async (t) => {
  const b = await start();
  const reports = [];
  const w = watchPrinter({ host: '127.0.0.1', port: b.port, tls: false, serial: 'S', code: '12345678', settle: 150, firstRetry: 100, fetchFile: noFile, onReport: (r) => reports.push(r) });
  cleanup(t, b, w);
  await connected(b, 1);
  b.send('device/S/report', IDLE);
  await until('the first report', () => reports.length === 1);
  b.drop();
  await connected(b, 2);
  b.send('device/S/report', IDLE);
  await until('a report after the connection came back, though nothing changed', () => reports.length === 2);
  assert.equal(reports[1].status, 'idle');
});

test('what the printer said before it went away does not leak into the reports after it came back', async (t) => {
  const b = await start();
  const reports = [];
  const w = watchPrinter({ host: '127.0.0.1', port: b.port, tls: false, serial: 'S', code: '12345678', settle: 150, firstRetry: 100, fetchFile: noFile, onReport: (r) => reports.push(r) });
  cleanup(t, b, w);
  await connected(b, 1);
  b.send('device/S/report', JSON.stringify({ print: { gcode_state: 'RUNNING', subtask_name: 'Würfel', mc_percent: 50 } }));
  await until('the report of the running print', () => reports.length === 1);
  b.drop();
  await connected(b, 2);
  // Switched off and on again: the printer starts from scratch and names no print.
  b.send('device/S/report', IDLE);
  await until('the report after the printer came back', () => reports.length === 2);
  assert.equal(reports.at(-1).status, 'idle');
  assert.equal(reports.at(-1).task, '', 'the print of the old connection is not carried over');
});

test('a report still waiting when the connection drops is not handed on afterwards', async (t) => {
  const b = await start();
  const reports = [], states = [];
  const w = watchPrinter({ host: '127.0.0.1', port: b.port, tls: false, serial: 'S', code: '12345678', settle: 1000, firstRetry: 100, fetchFile: noFile,
    onReport: (r) => reports.push(r), onStatus: (s) => states.push(s) });
  cleanup(t, b, w);
  await connected(b, 1);
  b.send('device/S/report', IDLE);
  await pause(60); // well inside the second the report waits
  b.drop();
  await until('the connection to be reported as closed', () => states.includes('closed'));
  await connected(b, 2);
  await pause(1200); // longer than the old report would have waited
  assert.deepEqual(reports, [], 'the stock is told the printer is off; an older report after that would switch it on again');
  // What the printer says on the new connection is handed on as usual.
  b.send('device/S/report', IDLE);
  await until('the report on the new connection', () => reports.length === 1);
});

test('a running print keeps the grams read from its file through a short drop, without fetching the file again', async (t) => {
  const { zip } = await import('./zip-helper.mjs');
  const b = await start();
  const reports = [], asked = [];
  const file = zip([['Metadata/slice_info.config', '<config><plate><metadata key="index" value="1"/><filament id="1" tray_info_idx="GFA00" type="PLA" color="#C12E1F" used_g="9.50"/></plate></config>']]);
  const fetchFile = async (p) => { asked.push(p); if (p !== '/cache/Clip.gcode.3mf') throw Object.assign(new Error('no'), { code: 'missing' }); return file; };
  const w = watchPrinter({ host: '127.0.0.1', port: b.port, tls: false, serial: 'S', code: '12345678', settle: 150, firstRetry: 100, fetchFile, onReport: (r) => reports.push(r) });
  cleanup(t, b, w);
  await connected(b, 1);
  const tray = { id: '0', tray_type: 'PLA', tray_sub_brands: 'PLA Basic', tray_color: 'C12E1FFF', tray_info_idx: 'GFA00' };
  const running = (percent) => JSON.stringify({ print: { gcode_state: 'RUNNING', mc_percent: percent, subtask_name: 'Clip', gcode_file: '/data/Metadata/plate_1.gcode', ams: { tray_now: '0', ams: [{ id: '0', tray: [tray] }] } } });
  b.send('device/S/report', running(10));
  await until('the grams of the print file in a report', () => reports.at(-1)?.weight === 9.5);
  b.drop();
  await connected(b, 2);
  b.send('device/S/report', running(60));
  await until('the report after the drop', () => reports.at(-1)?.progress === 60);
  const last = reports.at(-1);
  assert.equal(last.progress, 60);
  assert.equal(last.weight, 9.5);
  assert.deepEqual(last.weight_attrs, { 'AMS 1 Tray 1': 9.5 });
  assert.equal(asked.filter((p) => p === '/cache/Clip.gcode.3mf').length, 1, 'the file is fetched once per print');
});

test('the whole way: the stock hears that the printer is off, and that it is back', async (t) => {
  const b = await start();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spoolcore-lan-way-'));
  const got = [];
  const lan = openLan(dir, { env: {}, onReport: (r) => got.push(r),
    watch: (o) => watchPrinter({ ...o, port: b.port, tls: false, settle: 150, firstRetry: 100, fetchFile: noFile }) });
  t.after(() => { lan.stop(); b.drop(); b.server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  lan.save({ host: '127.0.0.1', serial: '01P00A000000001', code: '12345678', name: 'A1' });
  await connected(b, 1);
  b.send('device/01P00A000000001/report', IDLE);
  await until('the first report', () => got.length === 1);
  b.drop();
  await until('the word that the printer is off', () => got.length === 2);
  assert.deepEqual(got[1], { status: 'offline', printer: got[0].printer });
  await connected(b, 2);
  b.send('device/01P00A000000001/report', IDLE);
  await until('the report after the printer came back', () => got.length === 3);
  assert.equal(got[2].status, 'idle');
});
