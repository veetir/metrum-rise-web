// SPDX-License-Identifier: GPL-3.0-or-later
// Makes `dist`, what the web address serves: the page, its files, and the simulation packed. Test cities stay at home.
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { packed } from './packed.ts';
import { packs } from '../packs.mjs';
import { build } from 'vite';
const root = fileURLToPath(new URL('../..', import.meta.url)), dist = root + 'dist/', LARGEST = 25 * 1024 * 1024, MOST = 20000;
/** Of the cities beside the maps, the ones a link may open. */
const CITIES = ['services', 'rich'].filter(c => existsSync(`${root}public/sim/${c}/city.tables`));
/** Compiled code names the folders it was made in, and so who made it. As many letters stay, so nothing moves. */
const home = Buffer.from(homedir()), nobody = Buffer.from('/build'.padEnd(home.length, '_')); if (nobody.length !== home.length) throw new Error('The home folder has too short a name');
const nameless = bytes => { for (let at = bytes.indexOf(home); at >= 0; at = bytes.indexOf(home, at)) nobody.copy(bytes, at); return bytes; };
await build({ root, publicDir: false, logLevel: 'warn', build: { outDir: dist, emptyOutDir: true, target: 'esnext', chunkSizeWarningLimit: 5000 }, worker: { format: 'es' } });
const { index, files: groups, pack } = packs(root);
await writeFile(dist + 'files.json', JSON.stringify(index));
for (const key of groups.keys()) await writeFile(dist + 'assets/' + key + '.pack.gz', pack(key, 9));
for (const name of await readdir(root + 'public')) if (name !== 'sim' && !name.startsWith('.')) await cp(`${root}public/${name}`, dist + name, { recursive: true, filter: async f => {
  const path = f.slice(root.length + 6);
  if (index[path] || /\/\.[^/]*$/.test(f)) return false;
  if (!packed.test(path)) return true;
  await writeFile(dist + path.slice(1) + '.gz', gzipSync(await readFile(f), { level: 9 })); return false;
} });
const sim = ['metrum.wasm', 'packs.json', ...(await readdir(root + 'public/sim/worlds')).filter(f => f.endsWith('.tables')).map(f => 'worlds/' + f), ...CITIES.map(c => c + '/city.tables')];
for (const file of sim) { const to = `${dist}sim/${file}.gz`; await mkdir(to.slice(0, to.lastIndexOf('/')), { recursive: true }); await writeFile(to, gzipSync(nameless(await readFile(`${root}public/sim/${file}`)), { level: 9 })); }
let files = 0, bytes = 0; const large = [];
for (const f of await readdir(dist, { recursive: true, withFileTypes: true })) { if (!f.isFile()) continue; const path = `${f.parentPath}/${f.name}`, { size } = await stat(path); files++; bytes += size; if (size > LARGEST) large.push(`${path} ${size}`); }
if (large.length || files > MOST) { console.error(`Too much for the host: ${files} files`, ...large); await rm(dist, { recursive: true }); process.exit(1); }
console.log(`${files} files, ${(bytes / 1e6).toFixed(0)} MB`);
