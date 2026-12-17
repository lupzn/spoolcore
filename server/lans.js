// Several direct LAN connections, for SpoolCore Pro. The first is the one in printer-lan.json that the settings page
// and the environment variables set; every further printer has its own printer-lan-<n>.json. Without more() (Pro)
// there is one connection at most.
import fs from 'node:fs';
import path from 'node:path';
import { openLan } from './lan.js';
import { printerId } from './bambu-lan.js';
import { fail } from './i18n.js';

const FILE = /^printer-lan-(\d+)\.json$/;

export function openLans(dataDir, { more = () => false, ...opts } = {}) {
  const first = openLan(dataDir, opts);
  const extra = new Map(); // n -> openLan
  const open = (n) => openLan(dataDir, { ...opts, file: `printer-lan-${n}.json`, useEnv: false });
  let names = [];
  try { names = fs.readdirSync(dataDir); } catch {}
  for (const f of names) {
    const m = FILE.exec(f);
    if (m && Number(m[1]) >= 2) { const c = open(Number(m[1])); if (c.serialOf()) extra.set(Number(m[1]), c); }
  }

  const all = () => [[1, first], ...[...extra].sort((a, b) => a[0] - b[0])].filter(([, c]) => c.serialOf());
  const list = () => all().map(([n, c]) => ({ n, ...c.status() }));

  function add(body) {
    const taken = all();
    if (taken.length && !more()) throw fail(402, 'err.pro_required');
    const serial = String(body?.serial ?? '').trim().toUpperCase();
    if (serial && taken.some(([, c]) => c.serialOf() === serial)) throw fail(409, 'err.lan_duplicate');
    if (!first.serialOf()) return { n: 1, ...first.save(body) };
    let n = 2;
    while (extra.has(n)) n++;
    const c = open(n);
    try { c.save(body); } catch (e) { c.stop(); throw e; }
    extra.set(n, c);
    return { n, ...c.status() };
  }

  function remove(n) {
    if (n === 1 && first.serialOf()) { first.remove(); return; }
    const c = extra.get(n);
    if (!c) throw fail(404, 'err.lan_unknown');
    c.remove();
    c.stop();
    extra.delete(n);
  }

  // The printer page removed a printer: drop its connection too, if it has one.
  function removePrinter(id) {
    const hit = all().find(([, c]) => printerId(c.serialOf()) === id);
    // A connection set by environment variables stays: only the container setup can take it away.
    if (!hit || hit[1].status().source === 'env') return false;
    remove(hit[0]);
    return true;
  }

  return { first, list, add, remove, removePrinter, stop: () => { first.stop(); for (const c of extra.values()) c.stop(); } };
}
