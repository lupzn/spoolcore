// Which language the server answers in: the header x-spoolcore-lang of the request, else the instance's SPOOLCORE_LANG, else English.
// The second half starts the real server on a free port, next to a stand-in for Spoolman that fails every call.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const { requestLang, tr, Fail, errorText } = await import('../server/i18n.js');
const req = (value) => ({ headers: value === undefined ? {} : { 'x-spoolcore-lang': value } });

test('the request names its language in the header x-spoolcore-lang', () => {
  assert.equal(requestLang(req('de'), 'en'), 'de');
  assert.equal(requestLang(req('en'), 'de'), 'en');
  assert.equal(requestLang(req('de-DE'), 'en'), 'de');
  assert.equal(requestLang(req('EN-gb'), 'de'), 'en');
});

test('without a header, or with a language the app does not speak, the instance language answers', () => {
  assert.equal(requestLang(req(undefined), 'de'), 'de');
  assert.equal(requestLang(req(undefined), 'en'), 'en');
  assert.equal(requestLang(req('fr'), 'de'), 'de');
  assert.equal(requestLang(req(''), 'en'), 'en');
  assert.equal(requestLang(undefined, 'en'), 'en');
});

test('an error carries its key and is worded for whoever asked', () => {
  const e = new Fail(404, 'err.empty_not_found');
  assert.equal(e.status, 404);
  assert.equal(errorText(e, 'de'), 'Leerspule nicht gefunden.');
  assert.equal(errorText(e, 'en'), 'Empty spool not found.');
  assert.equal(errorText(new Fail(502, 'err.spoolman_down', { code: 'ECONNREFUSED' }), 'en'), 'Spoolman cannot be reached (ECONNREFUSED).');
  // errors that did not come from the dictionary keep their own message
  assert.equal(errorText(new TypeError('boom'), 'de'), 'boom');
  assert.equal(errorText({}, 'de'), tr('de', 'err.unknown'));
});

// ---------- the running server ----------

const freePort = async () => {
  const s = http.createServer().listen(0, '127.0.0.1');
  await once(s, 'listening');
  const { port } = s.address();
  s.close();
  await once(s, 'close');
  return port;
};

async function withServer(env, fn) {
  // Stand-in for Spoolman and for the catalogue downloads: every call fails at once, nothing leaves this machine.
  const stub = http.createServer((q, s) => { s.writeHead(500, { 'content-type': 'application/json' }); s.end('{"detail":"stub says no"}'); }).listen(0, '127.0.0.1');
  await once(stub, 'listening');
  const stubUrl = `http://127.0.0.1:${stub.address().port}`;
  const port = await freePort();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spoolcore-lang-'));
  const clean = { ...process.env };
  delete clean.SPOOLCORE_LANG;
  const child = spawn(process.execPath, ['server/server.js'], {
    env: { ...clean, PORT: String(port), DATA_DIR: dir, SPOOLMAN_URL: stubUrl, CATALOG_URL: stubUrl + '/catalog', BAMBU_COLORS_URL: stubUrl + '/colors', PUBLIC_PORT: '', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', () => {});
  try {
    for (let i = 0; i < 100 && !out.includes(String(port)); i++) await new Promise((r) => setTimeout(r, 50));
    const call = async (p, lang) => {
      const r = await fetch(`http://127.0.0.1:${port}${p}`, { headers: lang ? { 'x-spoolcore-lang': lang } : {} });
      return { status: r.status, text: await r.text() };
    };
    await fn({ call, started: out.trim() });
  } finally {
    child.kill();
    await once(child, 'exit').catch(() => {});
    stub.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('a German instance (SPOOLCORE_LANG=de) answers German by default and English on request', async () => {
  await withServer({ SPOOLCORE_LANG: 'de' }, async ({ call, started }) => {
    assert.match(started, /^SpoolCore läuft auf Port \d+$/);
    assert.deepEqual(await call('/api/nope'), { status: 404, text: '{"error":"Unbekannte Adresse."}' });
    assert.deepEqual(await call('/api/nope', 'de'), { status: 404, text: '{"error":"Unbekannte Adresse."}' });
    assert.deepEqual(await call('/api/nope', 'en'), { status: 404, text: '{"error":"Unknown address."}' });
    assert.deepEqual(await call('/api/nope', 'fr'), { status: 404, text: '{"error":"Unbekannte Adresse."}' });
    assert.deepEqual(await call('/nope.png'), { status: 404, text: 'Nicht gefunden' });
    // texts that come from deeper down follow the request as well: Spoolman's client, slot names, bundled empty spools
    assert.deepEqual(await call('/api/spools/1', 'de'), { status: 502, text: '{"error":"Spoolman meldet einen Fehler: stub says no"}' });
    assert.deepEqual(await call('/api/spools/1', 'en'), { status: 502, text: '{"error":"Spoolman reports an error: stub says no"}' });
    const slots = async (lang) => JSON.parse((await call('/api/printer', lang)).text).slots.map((s) => s.label);
    assert.deepEqual(await slots('de'), ['Slot 1', 'Slot 2', 'Slot 3', 'Slot 4', 'Externe Spule']);
    assert.deepEqual(await slots('en'), ['Slot 1', 'Slot 2', 'Slot 3', 'Slot 4', 'External spool']);
    const empties = async (lang) => JSON.parse((await call('/api/empties', lang)).text).map((e) => e.name);
    assert.deepEqual(await empties('de'), ['Bambu Lab Mehrwegspule', 'Sunlu Kunststoffspule']);
    assert.deepEqual(await empties('en'), ['Bambu Lab reusable spool', 'Sunlu plastic spool']);
  });
});

test('without SPOOLCORE_LANG the instance is English, and German on request', async () => {
  await withServer({}, async ({ call, started }) => {
    assert.match(started, /^SpoolCore is running on port \d+$/);
    assert.deepEqual(await call('/api/nope'), { status: 404, text: '{"error":"Unknown address."}' });
    assert.deepEqual(await call('/api/nope', 'de'), { status: 404, text: '{"error":"Unbekannte Adresse."}' });
    assert.deepEqual(await call('/nope.png'), { status: 404, text: 'Not found' });
    const empties = async (lang) => JSON.parse((await call('/api/empties', lang)).text).map((e) => e.name);
    assert.deepEqual(await empties(), ['Bambu Lab reusable spool', 'Sunlu plastic spool']);
    assert.deepEqual(await empties('de'), ['Bambu Lab Mehrwegspule', 'Sunlu Kunststoffspule']);
  });
});
