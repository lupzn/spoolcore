// The direct LAN connection as set in the settings: where it is stored, what the page may see, and when it restarts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openLan } from '../server/lan.js';
import { printerId } from '../server/bambu-lan.js';

function withDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spoolcore-lan-'));
  return Promise.resolve(fn(dir)).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

// Stands in for watchPrinter: records every start and stop, and lets the test speak for the printer.
function fakeWatch() {
  const runs = [];
  const watch = (cfg) => {
    const run = { cfg, stopped: false, status: cfg.onStatus, report: cfg.onReport };
    runs.push(run);
    return { id: 'lan-x', stop() { run.stopped = true; } };
  };
  return { watch, runs, last: () => runs.at(-1) };
}

const GOOD = { host: '192.0.2.10', serial: '01p00a000000001', code: 'ab12cd34', name: 'A1' };

test('nothing set: no connection, and the page sees that it is off', () => withDir((dir) => {
  const w = fakeWatch();
  const lan = openLan(dir, { env: {}, watch: w.watch });
  assert.equal(w.runs.length, 0);
  assert.deepEqual(lan.status(), { source: null, state: 'off' });
}));

test('saving connects, keeps the code out of everything the page sees, and survives a restart', () => withDir((dir) => {
  const w = fakeWatch();
  const lan = openLan(dir, { env: {}, watch: w.watch });
  const st = lan.save(GOOD);
  assert.equal(w.runs.length, 1);
  assert.deepEqual({ host: w.last().cfg.host, serial: w.last().cfg.serial, code: w.last().cfg.code, name: w.last().cfg.name }, { ...GOOD, serial: '01P00A000000001' });
  assert.deepEqual(st, { source: 'settings', state: 'connecting', host: '192.0.2.10', name: 'A1', serial: '…0001', printerId: printerId('01P00A000000001'), seenAt: null });
  assert.ok(!JSON.stringify(st).includes('ab12cd34'));
  const file = path.join(dir, 'printer-lan.json');
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const again = fakeWatch();
  openLan(dir, { env: {}, watch: again.watch });
  assert.equal(again.last().cfg.code, 'ab12cd34', 'the stored code is used after a restart');
}));

test('the state follows what the connection reports', () => withDir((dir) => {
  const w = fakeWatch();
  const lan = openLan(dir, { env: {}, watch: w.watch });
  lan.save(GOOD);
  w.last().status('connected');
  assert.equal(lan.status().state, 'connected');
  w.last().report({ printer: 'A1' });
  assert.ok(lan.status().seenAt > 0, 'a report from the printer is noted');
  w.last().status('closed');
  assert.equal(lan.status().state, 'lost');
  w.last().status('auth');
  w.last().status('closed');
  assert.equal(lan.status().state, 'auth', 'a refused code stays the reason after the connection closes');
}));

test('a lost connection tells the stock once that the printer is off', () => withDir((dir) => {
  const w = fakeWatch(), got = [];
  const lan = openLan(dir, { env: {}, watch: w.watch, onReport: (b) => got.push(b) });
  lan.save(GOOD);
  const idle = { status: 'idle', printer: { id: 'lan-x', name: 'A1' } };
  w.last().status('connected');
  w.last().report(idle);
  w.last().status('closed');
  w.last().status('closed'); // every retry that fails closes again
  assert.deepEqual(got, [idle, { status: 'offline', printer: { id: 'lan-x', name: 'A1' } }]);
  w.last().status('connected');
  w.last().report(idle);
  w.last().status('closed');
  assert.equal(got.filter((b) => b.status === 'offline').length, 2, 'the next loss is told again');
}));

test('a connection that never got a report through says nothing about the printer when it closes', () => withDir((dir) => {
  const w = fakeWatch(), got = [];
  const lan = openLan(dir, { env: {}, watch: w.watch, onReport: (b) => got.push(b) });
  lan.save(GOOD);
  w.last().status('closed');
  w.last().status('auth');
  w.last().status('closed');
  assert.deepEqual(got, []);
}));

test('changing the address without typing the code again keeps the stored code and restarts the connection', () => withDir((dir) => {
  const w = fakeWatch();
  const lan = openLan(dir, { env: {}, watch: w.watch });
  lan.save(GOOD);
  lan.save({ ...GOOD, host: '192.0.2.11', code: '' });
  assert.equal(w.runs[0].stopped, true);
  assert.equal(w.last().cfg.host, '192.0.2.11');
  assert.equal(w.last().cfg.code, 'ab12cd34');
  assert.throws(() => lan.save({ ...GOOD, serial: '01P00A000000002', code: '' }), { key: 'err.lan_code' }, 'another printer needs its own code');
  lan.save({ host: '192.0.2.12', serial: '', code: '', name: 'A1' });
  assert.deepEqual([w.last().cfg.host, w.last().cfg.serial, w.last().cfg.code], ['192.0.2.12', '01P00A000000001', 'ab12cd34'], 'an empty serial keeps the stored one too');
}));

test('what cannot be right is refused with a worded error', () => withDir((dir) => {
  const lan = openLan(dir, { env: {}, watch: fakeWatch().watch });
  assert.throws(() => lan.save({ ...GOOD, host: 'http://192.0.2.10' }), { status: 400, key: 'err.lan_host' });
  assert.throws(() => lan.save({ ...GOOD, host: '' }), { key: 'err.lan_host' });
  assert.throws(() => lan.save({ ...GOOD, serial: 'abc' }), { key: 'err.lan_serial' });
  assert.throws(() => lan.save({ ...GOOD, code: 'a b' }), { key: 'err.lan_code' });
  assert.throws(() => lan.save({ ...GOOD, code: '' }), { key: 'err.lan_code' }, 'the first time the code is needed');
  assert.throws(() => lan.save({ ...GOOD, serial: '' }), { key: 'err.lan_serial' }, 'the first time the serial is needed');
  assert.equal(lan.status().state, 'off');
}));

test('removing stops the connection and deletes the stored data', () => withDir((dir) => {
  const w = fakeWatch();
  const lan = openLan(dir, { env: {}, watch: w.watch });
  lan.save(GOOD);
  assert.deepEqual(lan.remove(), { source: null, state: 'off' });
  assert.equal(w.last().stopped, true);
  assert.equal(fs.existsSync(path.join(dir, 'printer-lan.json')), false);
}));

test('environment variables win and cannot be changed from the page', () => withDir((dir) => {
  const w = fakeWatch();
  const env = { BAMBU_HOST: '192.0.2.20', BAMBU_SERIAL: '01P00A000000009', BAMBU_ACCESS_CODE: 'zz99zz99', BAMBU_NAME: 'X1C' };
  const lan = openLan(dir, { env, watch: w.watch });
  assert.equal(w.last().cfg.host, '192.0.2.20');
  assert.equal(lan.status().source, 'env');
  assert.equal(lan.status().serial, '…0009');
  assert.throws(() => lan.save(GOOD), { status: 409, key: 'err.lan_env' });
  assert.throws(() => lan.remove(), { status: 409, key: 'err.lan_env' });
}));

test('a trace function is handed to the connection, and only when one is given', () => withDir((dir) => {
  const w = fakeWatch();
  const seen = [];
  const lan = openLan(dir, { env: {}, watch: w.watch, trace: (m) => seen.push(m) });
  lan.save(GOOD);
  w.last().cfg.onRaw({ print: { a: 1 } });
  assert.deepEqual(seen, [{ print: { a: 1 } }]);
  const plain = fakeWatch();
  openLan(dir, { env: {}, watch: plain.watch });
  assert.equal(plain.last().cfg.onRaw, undefined);
}));
