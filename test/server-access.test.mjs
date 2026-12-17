// Who gets in: the home network port answers everyone, the public port only requests that carry the app key
// as the cookie spoolcore_key or the header x-spoolcore-key. Starts the real server next to a stand-in for Spoolman.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

// SpoolCore Pro is a separate, private repository, checked out as pro/. Without it the server is the plain MIT build.
const HAS_PRO = fs.existsSync('pro/server/index.js');
const proTest = HAS_PRO ? test : test.skip;

const freePort = async () => {
  const s = http.createServer().listen(0, '127.0.0.1');
  await once(s, 'listening');
  const { port } = s.address();
  s.close();
  await once(s, 'close');
  return port;
};

async function withServer(fn) {
  const stub = http.createServer((q, s) => { s.writeHead(500, { 'content-type': 'application/json' }); s.end('{"detail":"stub says no"}'); }).listen(0, '127.0.0.1');
  await once(stub, 'listening');
  const stubUrl = `http://127.0.0.1:${stub.address().port}`;
  const [port, publicPort] = [await freePort(), await freePort()];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spoolcore-access-'));
  const env = { ...process.env, PORT: String(port), PUBLIC_PORT: String(publicPort), PUBLIC_URL: 'https://spoolcore.example.org/',
    DATA_DIR: dir, SPOOLMAN_URL: stubUrl, CATALOG_URL: stubUrl + '/catalog', BAMBU_COLORS_URL: stubUrl + '/colors', SPOOLCORE_LANG: 'en' };
  const child = spawn(process.execPath, ['server/server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', () => {});
  try {
    for (let i = 0; i < 100 && !out.includes(String(publicPort)); i++) await new Promise((r) => setTimeout(r, 50));
    const call = async (p, headers = {}, onPublic = false) => {
      const r = await fetch(`http://127.0.0.1:${onPublic ? publicPort : port}${p}`, { headers });
      return { status: r.status, text: await r.text() };
    };
    const key = fs.readFileSync(path.join(dir, 'app-key'), 'utf8').trim();
    const send = async (method, p, body, headers = {}) => {
      const r = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: r.status, json: await r.json() };
    };
    await fn({ call, send, key, dir });
  } finally {
    child.kill();
    await once(child, 'exit').catch(() => {});
    stub.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('the health check names the app and nothing else', async () => {
  await withServer(async ({ call }) => {
    assert.deepEqual(await call('/health'), { status: 200, text: '{"ok":true,"app":"spoolcore"}' });
  });
});

test('the settings page learns the version from the server, which takes it from package.json', async () => {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  await withServer(async ({ call }) => {
    // apk: whether this server hands out the Android app itself; otherwise the page links to the GitHub release.
    const apk = fs.existsSync('web/app/spoolcore.apk');
    assert.deepEqual(JSON.parse((await call('/api/about')).text), { app: 'spoolcore', version: pkg.version, repo: 'lupzn/spoolcore', apk });
  });
});

test('the home network hands out the key and the public address', async () => {
  await withServer(async ({ call, key }) => {
    assert.deepEqual(JSON.parse((await call('/api/app/key')).text), { key, url: 'https://spoolcore.example.org/' });
  });
});

test('the public port lets in the cookie spoolcore_key and the header x-spoolcore-key, nothing else', async () => {
  await withServer(async ({ call, key }) => {
    assert.equal((await call('/health', {}, true)).status, 401);
    assert.equal((await call('/health', { cookie: `spoolcore_key=${key}` }, true)).status, 200);
    assert.equal((await call('/health', { cookie: `theme=dark; spoolcore_key=${key}` }, true)).status, 200);
    assert.equal((await call('/health', { 'x-spoolcore-key': key }, true)).status, 200);
    assert.equal((await call('/health', { cookie: `spoolcore_key=${'0'.repeat(64)}` }, true)).status, 401);
    // the names from before SpoolCore no longer open anything
    assert.equal((await call('/health', { cookie: `lager_key=${key}` }, true)).status, 401);
    assert.equal((await call('/health', { 'x-lager-key': key }, true)).status, 401);
    // and the key never leaves through the public port
    assert.equal((await call('/api/app/key', { 'x-spoolcore-key': key }, true)).status, 404);
  });
});

test('the direct printer connection answers only in the home network: it holds the access code', async () => {
  await withServer(async ({ call, key }) => {
    assert.deepEqual(JSON.parse((await call('/api/lan')).text), { source: null, state: 'off' });
    assert.equal((await call('/api/lan', { 'x-spoolcore-key': key }, true)).status, 404);
    assert.deepEqual(JSON.parse((await call('/api/printers/lan')).text), []);
    assert.equal((await call('/api/printers/lan', { 'x-spoolcore-key': key }, true)).status, 404);
  });
});

test('the language travels in the header x-spoolcore-lang', async () => {
  await withServer(async ({ call }) => {
    assert.deepEqual(await call('/api/nope', { 'x-spoolcore-lang': 'de' }), { status: 404, text: '{"error":"Unbekannte Adresse."}' });
    assert.deepEqual(await call('/api/nope', { 'x-lager-lang': 'de' }), { status: 404, text: '{"error":"Unknown address."}' });
  });
});

test('Pro: the server names its installation id, starts without Pro, and refuses a pasted text that is no licence', async () => {
  await withServer(async ({ call, send, dir }) => {
    const id = fs.readFileSync(path.join(dir, 'install-id'), 'utf8').trim();
    assert.match(id, /^[0-9a-f]{32}$/);
    assert.deepEqual(JSON.parse((await call('/api/pro')).text), { install: id, active: false, since: null, available: HAS_PRO });
    assert.deepEqual(await send('POST', '/api/pro/licence', { licence: 'hello' }, { 'x-spoolcore-lang': 'de' }), { status: 400, json: { error: 'Das ist kein SpoolCore-Lizenztext.' } });
    assert.deepEqual(await send('POST', '/api/pro/activate', { key: ' ' }, { 'x-spoolcore-lang': 'en' }), { status: 400, json: { error: 'Enter your licence key.' } });
    assert.deepEqual((await send('DELETE', '/api/pro/licence')).json, { install: id, active: false, since: null });
  });
});

proTest('Pro features answer only with a licence, and their web files are served from pro/web under /pro/', async () => {
  await withServer(async ({ call }) => {
    assert.deepEqual(await call('/api/pro/stats', { 'x-spoolcore-lang': 'de' }), { status: 402, text: JSON.stringify({ error: 'Das gehört zu SpoolCore Pro. Freischalten kannst du es in den Einstellungen.' }) });
    const view = await call('/pro/view-statistik.js');
    assert.equal(view.status, 200);
    assert.match(view.text, /export async function render/);
    assert.equal((await call('/pro/../server/pro.js')).status, 404);
  });
});

proTest('NFC stickers are a Pro feature: lookup and linking answer 402 without a licence', async () => {
  await withServer(async ({ send }) => {
    for (const path of ['/api/pro/sticker', '/api/pro/sticker/link']) {
      const r = await send('POST', path, { uid: '04A1B2C3D4E5F6', spoolId: 1 }, { 'x-spoolcore-lang': 'en' });
      assert.equal(r.status, 402, path);
      assert.equal(r.json.error, 'This is part of SpoolCore Pro. You can unlock it in the settings.');
    }
  });
});

test('the app can ask for open spool changes at home and from outside with its key', async () => {
  await withServer(async ({ call, send, key }) => {
    assert.deepEqual(await call('/api/slot-changes'), { status: 200, text: '[]' });
    assert.deepEqual(await call('/api/slot-changes', { 'x-spoolcore-key': key }, true), { status: 200, text: '[]' });
    assert.equal((await call('/api/slot-changes', {}, true)).status, 401);
    const r = await send('POST', '/api/slot-changes/w99', { spoolId: null }, { 'x-spoolcore-lang': 'en' });
    assert.deepEqual(r, { status: 404, json: { error: 'This spool change is gone. It was answered already or is older than a day.' } });
  });
});
