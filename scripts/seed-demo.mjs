// Fills an EMPTY stock with a few example spools, for trying the app out or for screenshots.
//   node scripts/seed-demo.mjs http://localhost:3080
// It refuses to touch a stock that already has spools.
const base = (process.argv[2] || '').replace(/\/+$/, '');
if (!base) { console.error('Usage: node scripts/seed-demo.mjs http://<server>:3080'); process.exit(2); }

async function api(method, path, body) {
  const res = await fetch(base + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path}: ${data?.error || res.status}`);
  return data;
}

// search words, grams left (empty = full), how many, where it lies
const SPOOLS = [
  ['bambu pla basic jade white', null, 2, 'Shelf A'],
  ['bambu pla basic black', 640, 1, 'Shelf A'],
  ['bambu pla basic black', null, 1, 'Shelf A'],
  ['bambu pla basic light gray', 270, 1, 'Shelf A'],
  ['bambu pla basic orange', 815, 1, 'Shelf A'],
  ['bambu pla basic blue', null, 1, 'Shelf A'],
  ['bambu pla matte ivory white', 455, 1, 'Shelf B'],
  ['bambu pla matte charcoal', null, 1, 'Shelf B'],
  ['bambu pla matte dark red', 120, 1, 'Shelf B'],
  ['bambu pla matte grass green', 730, 1, 'Shelf B'],
  ['bambu pla silk gold', 380, 1, 'Shelf B'],
  ['bambu petg hf yellow', 905, 1, 'Dry box'],
  ['bambu petg translucent clear', 610, 1, 'Dry box'],
  ['sunlu pla+ 2.0 black', 766, 1, 'Shelf C'],
  ['sunlu pla+ 2.0 white', null, 2, 'Shelf C'],
  ['sunlu pla+ 2.0 red', 76, 1, 'Shelf C'],
  ['polyterra cotton white', 540, 1, 'Shelf C'],
  ['esun pla+ fire engine red', 370, 1, 'Shelf C'],
];

const existing = await api('GET', '/api/spools');
if (existing.length) { console.error(`This stock already has ${existing.length} spools. The demo data only goes into an empty stock.`); process.exit(1); }

let made = 0;
for (const [q, remaining, count, location] of SPOOLS) {
  const found = await api('GET', '/api/catalog?limit=1&q=' + encodeURIComponent(q));
  const item = found.items?.[0];
  if (!item) { console.log(`skipped, not in the catalogue: ${q}`); continue; }
  const body = { catalogId: item.variants[0].id, count, location };
  if (remaining != null) body.remaining = remaining;
  const spools = await api('POST', '/api/spools', body);
  made += spools.length;
  console.log(`#${spools.map((s) => s.id).join(', #')}  ${item.vendor} ${item.name}${item.code ? ' (' + item.code + ')' : ''}`);
}
console.log(`${made} spools created.`);
