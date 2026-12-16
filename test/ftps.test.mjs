// Downloading one file from the printer over FTP(S), against a fake server (plain FTP here; TLS works the same way).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import { download } from '../server/ftps.js';

function fakeFtp(files, { user = 'bblp', pass = '12345678' } = {}) {
  const seen = [];
  const server = net.createServer((s) => {
    let data = null, buf = '';
    const say = (line) => s.write(line + '\r\n');
    say('220 fake printer');
    s.on('error', () => {});
    s.on('data', (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        const [cmd, ...rest] = line.split(' '), arg = rest.join(' ');
        seen.push(cmd === 'PASS' ? 'PASS ***' : line);
        if (cmd === 'USER') say(arg === user ? '331 password please' : '530 no');
        else if (cmd === 'PASS') say(arg === pass ? '230 in' : '530 Login incorrect.');
        else if (cmd === 'PBSZ' || cmd === 'PROT' || cmd === 'TYPE') say('200 ok');
        else if (cmd === 'PASV') {
          // The client may connect before or after RETR; keep the socket until there is something to send.
          data = net.createServer();
          data.sock = new Promise((r) => data.once('connection', r));
          data.listen(0, '127.0.0.1', () => { const p = data.address().port; say(`227 Entering Passive Mode (10,0,0,9,${p >> 8},${p & 255})`); });
        } else if (cmd === 'RETR') {
          if (!(arg in files)) { say('550 not found'); data.sock.then((ds) => ds.destroy()); data.close(); continue; }
          say('150 here it comes');
          data.sock.then((ds) => ds.end(files[arg], () => { data.close(); say('226 done'); }));
        } else if (cmd === 'QUIT') { say('221 bye'); s.end(); }
        else say('502 ?');
      }
    });
  });
  return { server, seen };
}

async function start(files, opts) {
  const f = fakeFtp(files, opts);
  f.server.listen(0, '127.0.0.1');
  await once(f.server, 'listening');
  return { ...f, port: f.server.address().port };
}

test('logs in, switches to binary and passive mode, and returns the file', async (t) => {
  const body = Buffer.alloc(300000, 7);
  const f = await start({ '/cache/Kabelclip.gcode.3mf': body });
  t.after(() => f.server.close());
  const got = await download({ host: '127.0.0.1', port: f.port, tls: false, user: 'bblp', pass: '12345678', path: '/cache/Kabelclip.gcode.3mf' });
  assert.equal(got.length, body.length);
  assert.ok(got.equals(body));
  assert.deepEqual(f.seen.slice(0, 2), ['USER bblp', 'PASS ***']);
  assert.ok(f.seen.includes('TYPE I') && f.seen.includes('PASV'));
});

test('connects the data channel to the printer, not to the address the PASV answer names', async (t) => {
  // The fake answers with 10.0.0.9; reaching the file at all shows the client used the control host.
  const f = await start({ '/a.3mf': Buffer.from('x') });
  t.after(() => f.server.close());
  assert.equal((await download({ host: '127.0.0.1', port: f.port, tls: false, user: 'bblp', pass: '12345678', path: '/a.3mf' })).toString(), 'x');
});

test('a missing file and a wrong code come back as errors with a code', async (t) => {
  const f = await start({});
  t.after(() => f.server.close());
  await assert.rejects(download({ host: '127.0.0.1', port: f.port, tls: false, user: 'bblp', pass: '12345678', path: '/nope.3mf' }), { code: 'missing' });
  await assert.rejects(download({ host: '127.0.0.1', port: f.port, tls: false, user: 'bblp', pass: 'wrong', path: '/a.3mf' }), { code: 'auth' });
});

test('gives up after the time limit instead of hanging', async (t) => {
  const quiet = net.createServer(() => {}); // never says hello
  quiet.listen(0, '127.0.0.1');
  await once(quiet, 'listening');
  t.after(() => quiet.close());
  await assert.rejects(download({ host: '127.0.0.1', port: quiet.address().port, tls: false, user: 'u', pass: 'p', path: '/x', timeout: 200 }), { code: 'timeout' });
});

// ---------- over TLS, the way the printer does it ----------
// Bambu Lab printers refuse a data connection that does not resume the control connection's TLS session
// (vsftpd's require_ssl_reuse). This fake does the same: one TLS server for control, one per PASV for data,
// sharing their ticket keys so a session can carry over, and a 522 for a data connection that starts afresh.
import tls from 'node:tls';
import fs from 'node:fs';
import crypto from 'node:crypto';

const TLS_FILES = { key: fs.readFileSync(new URL('./fixtures/test-key.pem', import.meta.url)), cert: fs.readFileSync(new URL('./fixtures/test-cert.pem', import.meta.url)) };

async function fakeFtps(files, maxVersion) {
  const opts = { ...TLS_FILES, maxVersion, ticketKeys: crypto.randomBytes(48) };
  const seen = { reused: [] };
  const server = tls.createServer(opts, (s) => {
    let data = null, buf = '';
    const say = (line) => s.write(line + '\r\n');
    s.on('error', () => {});
    say('220 fake printer');
    s.on('data', (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        const [cmd, ...rest] = line.split(' '), arg = rest.join(' ');
        if (cmd === 'USER') say('331 password please');
        else if (cmd === 'PASS') say(arg === '12345678' ? '230 in' : '530 Login incorrect.');
        else if (cmd === 'PBSZ' || cmd === 'PROT' || cmd === 'TYPE') say('200 ok');
        else if (cmd === 'PASV') {
          data = tls.createServer(opts);
          data.sock = new Promise((r) => data.once('secureConnection', (ds) => { ds.on('error', () => {}); seen.reused.push(ds.isSessionReused()); r(ds); }));
          data.listen(0, '127.0.0.1', () => { const p = data.address().port; say(`227 Entering Passive Mode (127,0,0,1,${p >> 8},${p & 255})`); });
        } else if (cmd === 'RETR') {
          const srv = data;
          srv.sock.then((ds) => {
            if (!ds.isSessionReused()) { say('522 SSL connection failed: session reuse required'); ds.destroy(); srv.close(); return; }
            say('150 here it comes');
            ds.end(files[arg], () => { srv.close(); say('226 done'); });
          });
        } else if (cmd === 'QUIT') { say('221 bye'); s.end(); }
        else say('502 ?');
      }
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, seen, port: server.address().port };
}

for (const version of ['TLSv1.2', 'TLSv1.3']) {
  test(`over ${version} the data connection resumes the control connection's session, as the printer demands`, async (t) => {
    const body = crypto.randomBytes(70000);
    const f = await fakeFtps({ '/cache/Clip.gcode.3mf': body }, version);
    t.after(() => f.server.close());
    const got = await download({ host: '127.0.0.1', port: f.port, user: 'bblp', pass: '12345678', path: '/cache/Clip.gcode.3mf', timeout: 5000 });
    assert.deepEqual(f.seen.reused, [true]);
    assert.ok(got.equals(body));
  });
}
