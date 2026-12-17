// Several direct LAN connections (SpoolCore Pro): the first is the one the settings page knows, every further one
// has its own file. Uses the same stand-in for watchPrinter as lan.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openLans } from '../server/lans.js';

function withDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spoolcore-lans-'));
  return Promise.resolve(fn(dir)).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}
function fakeWatch() {
  const runs = [];
  const watch = (cfg) => { const run = { cfg, stopped: false }; runs.push(run); return { stop() { run.stopped = true; } }; };
  return { watch, runs };
}
const GOOD = { host: '192.0.2.10', serial: '01p00a000000001', code: 'ab12cd34', name: 'A1' };
const OTHER = { host: '192.0.2.11', serial: '01P00A000000002', code: 'ef56gh78', name: 'X1C' };

test('the first printer goes to the old file, and a second one needs more', () => withDir((dir) => {
  const w = fakeWatch();
  const lans = openLans(dir, { env: {}, watch: w.watch, more: () => false });
  assert.equal(lans.add(GOOD).n, 1);
  assert.ok(fs.existsSync(path.join(dir, 'printer-lan.json')));
  assert.equal(lans.first.status().host, '192.0.2.10');
  assert.throws(() => lans.add(OTHER), { status: 402 });
  assert.equal(w.runs.length, 1);
}));

test('with more, a second printer gets its own file and connection, and survives a restart', () => withDir((dir) => {
  const w = fakeWatch();
  const lans = openLans(dir, { env: {}, watch: w.watch, more: () => true });
  lans.add(GOOD);
  const st = lans.add(OTHER);
  assert.equal(st.n, 2);
  assert.equal(st.serial, '…0002');
  assert.match(st.printerId, /^lan-[0-9a-f]{12}$/);
  assert.deepEqual(lans.list().map((s) => s.n), [1, 2]);
  assert.equal(w.runs.length, 2);
  assert.ok(fs.existsSync(path.join(dir, 'printer-lan-2.json')));
  assert.ok(!JSON.stringify(lans.list()).includes(OTHER.code));
  lans.stop();
  const w2 = fakeWatch();
  const again = openLans(dir, { env: {}, watch: w2.watch, more: () => true });
  assert.deepEqual(again.list().map((s) => s.name), ['A1', 'X1C']);
  assert.equal(w2.runs.length, 2);
}));

test('the same printer twice is refused', () => withDir((dir) => {
  const w = fakeWatch();
  const lans = openLans(dir, { env: {}, watch: w.watch, more: () => true });
  lans.add(GOOD);
  assert.throws(() => lans.add({ ...GOOD, host: '192.0.2.99' }), { status: 409 });
  assert.equal(w.runs.length, 1);
}));

test('removing stops the connection and deletes its file', () => withDir((dir) => {
  const w = fakeWatch();
  const lans = openLans(dir, { env: {}, watch: w.watch, more: () => true });
  lans.add(GOOD);
  lans.add(OTHER);
  lans.remove(2);
  assert.equal(w.runs[1].stopped, true);
  assert.ok(!fs.existsSync(path.join(dir, 'printer-lan-2.json')));
  assert.throws(() => lans.remove(9), { status: 404 });
  assert.equal(lans.removePrinter(lans.list()[0].printerId), true);
  assert.equal(w.runs[0].stopped, true);
  assert.deepEqual(lans.list(), []);
  assert.equal(lans.removePrinter('lan-000000000000'), false);
}));

test('a freed first place is used again before a new file', () => withDir((dir) => {
  const w = fakeWatch();
  const lans = openLans(dir, { env: {}, watch: w.watch, more: () => true });
  lans.add(GOOD);
  lans.add(OTHER);
  lans.remove(1);
  assert.equal(lans.add(GOOD).n, 1);
}));

test('a connection set by environment variables is left alone when its printer is removed', () => withDir((dir) => {
  const w = fakeWatch();
  const env = { BAMBU_HOST: '192.0.2.10', BAMBU_SERIAL: '01P00A000000001', BAMBU_ACCESS_CODE: 'ab12cd34' };
  const lans = openLans(dir, { env, watch: w.watch, more: () => true });
  assert.equal(lans.removePrinter(lans.list()[0].printerId), false);
  assert.equal(w.runs[0].stopped, false);
  assert.equal(lans.list()[0].source, 'env');
}));
