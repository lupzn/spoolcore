// Runs the tests of the core, and those of SpoolCore Pro when the private pro/ repository is checked out next to it.
import { readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const files = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).map((f) => `${dir}/${f}`) : []);
const all = [...files('test'), ...files('pro/test')];
if (!existsSync('pro/server/index.js')) console.log('pro/ is not checked out: testing the plain MIT build, the Pro tests are skipped.');
const r = spawnSync(process.execPath, ['--test', ...all], { stdio: 'inherit' });
process.exit(r.status ?? 1);
