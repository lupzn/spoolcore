// Downloading one file from a Bambu Lab printer: FTP over implicit TLS on port 990, user "bblp", the LAN access
// code as password. Only what that needs: log in, binary, passive, RETR, quit.
//
// The printer expects the data connection to resume the control connection's TLS session, so the data socket is
// opened with that session. The data connection goes to the printer's address even if the PASV answer names
// another one. The certificate is Bambu Lab's own, so it is not checked; the connection stays encrypted.
import net from 'node:net';
import tls from 'node:tls';

const err = (code, message) => Object.assign(new Error(message), { code });

export function download({ host, port = 990, tls: useTls = true, user, pass, path, timeout = 20000 }) {
  return new Promise((resolve, reject) => {
    const opts = { host, port, rejectUnauthorized: false };
    const ctrl = useTls ? tls.connect(opts) : net.connect(opts);
    let buf = '', waiting = null, dataSock = null, done = false;
    const queue = []; // replies that came before anyone asked for them
    const finish = (e, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      dataSock?.destroy();
      if (e) ctrl.destroy();
      else { ctrl.end('QUIT\r\n'); setTimeout(() => ctrl.destroy(), 2000).unref(); } // a polite goodbye; the printer closes its side
      e ? reject(e) : resolve(value);
    };
    const timer = setTimeout(() => finish(err('timeout', 'FTP: no answer from the printer')), timeout);
    ctrl.on('error', (e) => finish(err(e.code || 'network', e.message)));
    ctrl.on('close', () => finish(err('closed', 'FTP: the printer closed the connection')));

    // Replies come as "NNN text"; multi-line replies start with "NNN-" and end with "NNN ". Two replies can arrive
    // in one packet (150 and 226 for a small file), so they queue up until they are asked for.
    ctrl.on('data', (d) => {
      buf += d.toString('latin1');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
        if (!/^\d{3} /.test(line)) continue;
        const r = { code: parseInt(line, 10), line };
        if (waiting) { const w = waiting; waiting = null; w(r); } else queue.push(r);
      }
    });
    const reply = () => (queue.length ? Promise.resolve(queue.shift()) : new Promise((r) => { waiting = r; }));
    const send = async (cmd) => { ctrl.write(cmd + '\r\n'); return reply(); };
    const expect = (r, ok, code, msg) => { if (!ok.includes(Math.floor(r.code / 100) * 100) && !ok.includes(r.code)) throw err(code, `FTP: ${msg} (${r.line})`); };

    (async () => {
      expect(await reply(), [200], 'refused', 'no greeting');
      expect(await send('USER ' + user), [300, 200], 'auth', 'user refused');
      const p = await send('PASS ' + pass);
      if (p.code !== 230 && p.code !== 202) throw err('auth', 'FTP: access code refused');
      if (useTls) { await send('PBSZ 0'); expect(await send('PROT P'), [200], 'tls', 'no protected data channel'); }
      expect(await send('TYPE I'), [200], 'type', 'no binary mode');
      const pasv = await send('PASV');
      const m = /\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/.exec(pasv.line);
      if (pasv.code !== 227 || !m) throw err('pasv', 'FTP: no passive mode');
      const dataPort = (+m[5]) * 256 + (+m[6]);
      const chunks = [];
      const dataOpts = { host, port: dataPort, rejectUnauthorized: false, session: useTls ? ctrl.getSession() : undefined };
      dataSock = useTls ? tls.connect(dataOpts) : net.connect(dataOpts);
      const ended = new Promise((res, rej) => { dataSock.on('data', (c) => chunks.push(c)); dataSock.on('end', res); dataSock.on('error', rej); });
      ended.catch(() => {}); // a refused download ends here before the data channel is awaited
      const r = await send('RETR ' + path);
      if (r.code === 550 || r.code === 450) throw err('missing', 'FTP: file not on the printer');
      expect(r, [100], 'retr', 'download refused');
      const last = reply();
      await ended;
      expect(await last, [200], 'retr', 'download not finished');
      finish(null, Buffer.concat(chunks));
    })().catch((e) => finish(e.code ? e : err('ftp', e.message)));
  });
}
