// A small MQTT 3.1.1 client: just what SpoolCore needs to read a Bambu Lab printer in the LAN.
// Connect with user and password, subscribe, receive and send QoS 0 messages, keep the connection alive.
// Reconnecting is left to the caller, which knows whether a closed connection is worth another try.
import net from 'node:net';
import tls from 'node:tls';
import { EventEmitter } from 'node:events';

const len = (n) => { const out = []; do { let b = n % 128; n = Math.floor(n / 128); if (n > 0) b |= 128; out.push(b); } while (n > 0); return Buffer.from(out); };
const packet = (first, body) => Buffer.concat([Buffer.from([first]), len(body.length), body]);
const str = (s) => { const b = Buffer.from(String(s)); return Buffer.concat([Buffer.from([b.length >> 8, b.length & 255]), b]); };
const RETURN_CODES = { 1: 'protocol', 2: 'client_id', 3: 'unavailable', 4: 'auth', 5: 'auth' };

// Bambu Lab printers use a certificate signed by Bambu Lab's own authority, so `tls` defaults to not checking it.
// The connection stays encrypted; only the printer's identity is taken on trust, as in the LAN.
export function connect({ host, port = 8883, tls: useTls = true, username, password, clientId = 'spoolcore-' + Math.random().toString(16).slice(2, 10), keepalive = 30, rejectUnauthorized = false }) {
  const c = new EventEmitter();
  const sock = useTls ? tls.connect({ host, port, rejectUnauthorized, servername: net.isIP(host) ? undefined : host }) : net.connect({ host, port });
  let buf = Buffer.alloc(0), ready = false, nextId = 1, ping = null, ended = false;
  const write = (b) => { if (!sock.destroyed) sock.write(b); };

  sock.once(useTls ? 'secureConnect' : 'connect', () => {
    let flags = 2; // clean session
    const payload = [str(clientId)];
    if (username != null) { flags |= 128; payload.push(str(username)); }
    if (password != null) { flags |= 64; payload.push(str(password)); }
    const ka = Math.max(1, Math.ceil(keepalive));
    write(packet(0x10, Buffer.concat([str('MQTT'), Buffer.from([4, flags, ka >> 8, ka & 255]), ...payload])));
  });

  sock.on('data', (d) => {
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    for (;;) {
      if (buf.length < 2) return;
      let mul = 1, rl = 0, i = 1, b;
      do {
        if (i >= buf.length) return; // length not complete yet
        b = buf[i++]; rl += (b & 127) * mul; mul *= 128;
      } while (b & 128);
      if (buf.length < i + rl) return;
      const first = buf[0], body = buf.subarray(i, i + rl);
      buf = buf.subarray(i + rl);
      onPacket(first >> 4, first & 15, body);
    }
  });

  function onPacket(type, flags, body) {
    if (type === 2) { // CONNACK
      const code = body[1];
      if (code !== 0) {
        const err = Object.assign(new Error('MQTT connection refused: ' + (RETURN_CODES[code] || code)), { code: RETURN_CODES[code] || 'refused' });
        c.emit('error', err);
        sock.destroy();
        return;
      }
      ready = true;
      ping = setInterval(() => write(Buffer.from([0xc0, 0])), Math.max(50, keepalive * 1000 * 0.75));
      c.emit('connect');
    } else if (type === 3) { // PUBLISH
      const n = body.readUInt16BE(0), topic = body.subarray(2, 2 + n).toString();
      const qos = (flags >> 1) & 3;
      let o = 2 + n;
      if (qos > 0) {
        const id = body.readUInt16BE(o); o += 2;
        if (qos === 1) write(packet(0x40, Buffer.from([id >> 8, id & 255]))); // PUBACK
      }
      c.emit('message', topic, body.subarray(o));
    }
    // SUBACK, PINGRESP: nothing to do.
  }

  sock.on('error', (err) => { if (!ended) c.emit('error', err); });
  sock.on('close', () => { clearInterval(ping); ready = false; if (!ended) c.emit('close'); });

  c.subscribe = (topic) => {
    const id = nextId++ & 0xffff || (nextId = 2, 1);
    write(packet(0x82, Buffer.concat([Buffer.from([id >> 8, id & 255]), str(topic), Buffer.from([0])])));
  };
  c.publish = (topic, payload) => write(packet(0x30, Buffer.concat([str(topic), Buffer.from(payload)])));
  c.end = () => {
    ended = true;
    clearInterval(ping);
    if (ready) write(Buffer.from([0xe0, 0])); // DISCONNECT
    sock.end();
    sock.destroy();
  };
  Object.defineProperty(c, 'connected', { get: () => ready });
  return c;
}
