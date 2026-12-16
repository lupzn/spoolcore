// Syntax check of every server and web module, without starting anything.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

let failed = 0;
for (const dir of ['server', 'web', 'web/lang', 'pro/server', 'pro/web', 'pro/test', 'scripts', 'test']) {
  let files = [];
  try { files = readdirSync(dir).filter((f) => f.endsWith('.js') || f.endsWith('.mjs')); } catch { continue; }
  for (const f of files) {
    const r = spawnSync(process.execPath, ['--check', `${dir}/${f}`], { stdio: 'inherit' });
    if (r.status !== 0) failed++;
  }
}
if (failed) { console.error(`${failed} file(s) with syntax errors`); process.exit(1); }
console.log('syntax ok');
