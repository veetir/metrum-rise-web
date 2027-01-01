// SPDX-License-Identifier: GPL-3.0-or-later
// npm run assets -- GAME PACK...
// Makes everything the page needs, in `public/` and `made/`, out of the game's folder and the packs. Of two packs with the same building the last one wins.
// A step whose files are there and whose sources have not changed is skipped. Each works in a folder of its own, and what it made is moved into place once all of it is done.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), work = join(root, 'out/assets'), tool = name => join(root, 'tools', name);
const [gameArg, ...packArgs] = process.argv.slice(2).map(p => resolve(process.env.INIT_CWD ?? '.', p));
if (!gameArg) { console.log('npm run assets -- GAME PACK...\nGAME is the folder of the game, a PACK the folder or the .metrum.zip of a pack.'); process.exit(1); }

/** Every map: where one starts (x, z, turn), and the first view (x, height, z, turn, tilt, metres back). */
const MAPS = {
  lakeside: ['lakeside', 205, 300, -1.2, -142.9964, 86.9992, 183.5674, -1.2852, -0.763, 150],
  ridge: ['ridge', -625, -240, -0.6, -1150, 92, 110, -2.13, -0.6, 235],
  kuopio: ['kuopio_18432m_8m', 2820, 2400, -0.75, 2700, 101, 5000, 1.212, -0.55, 440],
};

const says = (program, ...args) => { const r = spawnSync(program, args, { encoding: 'utf8', maxBuffer: 1 << 26 }); return r.status === 0 ? r.stdout : undefined; };
const filesIn = folder => (existsSync(folder) ? readdirSync(folder, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => join(f.parentPath, f.name)).sort() : []);

// What has to be there, all of it asked before anything is made.
const missing = [], lacks = (what, how) => missing.push(`- ${what}\n    ${how}`);
const own = join(root, '.venv/bin/python'), python = process.env.PYTHON ?? (existsSync(own) ? own : 'python3');
const pythonWorks = says(python, '-c', 'import sys, tomllib, numpy; from PIL import features; sys.exit(not features.check("webp"))') !== undefined;
if (!pythonWorks) lacks('Python 3.12 or later with Pillow and numpy', 'python3 -m venv .venv && .venv/bin/pip install -r requirements.txt');
if (!existsSync(join(root, 'node_modules/three'))) lacks("The page's own packages", 'npm install');
if (!says('ffmpeg', '-hide_banner', '-encoders')?.includes(' libopus ')) lacks('ffmpeg with libopus', 'Linux: apt install ffmpeg, macOS: brew install ffmpeg');
const rust = says('rustc', '--print', 'sysroot')?.trim();
if (!rust || !says('cargo', '--version')) lacks('Rust', 'https://rustup.rs, then: rustup target add wasm32-unknown-unknown');
else if (!existsSync(join(rust, 'lib/rustlib/wasm32-unknown-unknown'))) lacks("Rust's target for browsers", 'rustup target add wasm32-unknown-unknown');
if (!says('cc', '--version')) lacks('A C compiler', 'Linux: apt install build-essential, macOS: xcode-select --install');

const isPointer = f => statSync(f).size < 200 && readFileSync(f, 'utf8').startsWith('version https://git-lfs');
if (!existsSync(join(gameArg, 'godot/bootstrap/worlds'))) lacks(`The game: ${gameArg} is not its folder`, 'git clone -b web/zoning https://github.com/veetir/metrum_rise');
else {
  if (!existsSync(join(gameArg, 'rust/web/web.mjs'))) lacks(`The simulation for browsers: ${gameArg} is on another branch`, `git -C ${gameArg} checkout web/zoning`);
  const pointers = filesIn(join(gameArg, 'godot')).filter(isPointer).length;
  if (pointers) lacks(`${pointers} files of the game are only pointers of Git LFS`, `Install git-lfs, then: git -C ${gameArg} lfs install && git -C ${gameArg} lfs pull`);
  else if (!existsSync(join(gameArg, 'godot/assets/models'))) lacks(`${gameArg}/godot/assets`, `git -C ${gameArg} sparse-checkout disable`);
}

/** The folder of a pack; a zip is unpacked once. */
function packFolder(path) {
  if (!existsSync(path)) { lacks(`The pack ${path}`, 'There is no such file or folder.'); return undefined; }
  let folder = path;
  if (statSync(path).isFile()) {
    if (!pythonWorks) return undefined;
    const { size, mtimeMs } = statSync(path); folder = join(root, 'out/packs', `${basename(path).replace(/(\.metrum)?\.zip$/, '')}-${size}-${Math.round(mtimeMs)}`);
    if (!existsSync(folder)) {
      rmSync(folder + '.part', { recursive: true, force: true });
      if (says(python, '-m', 'zipfile', '-e', path, folder + '.part') === undefined) { lacks(`The pack ${path}`, 'It is not a whole zip file. Download it again.'); return undefined; }
      renameSync(folder + '.part', folder);
    }
  }
  const found = [folder, ...readdirSync(folder, { withFileTypes: true }).filter(f => f.isDirectory()).map(f => join(folder, f.name))].find(f => existsSync(join(f, 'pack.toml')));
  if (!found) lacks(`The pack ${path}`, 'It has no pack.toml, so it is not a pack.');
  else if (filesIn(found).some(isPointer)) { lacks(`The pack ${path}`, 'Some of its files are only pointers of Git LFS: git lfs pull'); return undefined; }
  return found;
}
const packs = packArgs.map(packFolder), trees = packs.findLast(p => p && existsSync(join(p, 'vegetation/trees'))), houses = packs.filter(p => p && existsSync(join(p, 'assets')));
if (!packs.includes(undefined)) {
  if (!trees) lacks('The pack of trees', 'https://metrumrise.com/packs/vegetation/vegetation-high-0.1.0.metrum.zip');
  if (!houses.length) lacks('A pack of buildings', 'The Kuopio pack from https://metrumrise.com');
}
if (missing.length) { console.error(`Missing:\n${missing.join('\n')}`); process.exit(1); }

const game = gameArg, web = join(game, 'rust/web'), native = join(web, 'target/release/metrum-web'), module = join(web, 'target/wasm32-unknown-unknown/release/metrum_rise_web.wasm');
const encoder = process.env.ASTCENC ?? ['astcenc', 'astcenc-avx2', 'astcenc-sse4.1', 'astcenc-sse2', 'astcenc-neon', 'astcenc-native'].find(p => says(p, '-version') !== undefined);
const vegetation = join(trees, 'vegetation'), stocked = [...houses, join(game, 'godot/bootstrap/mods')];
const GAME = ['assets', 'bootstrap'].map(f => join(game, 'godot', f)), TREES = [vegetation], SIM = [native];
/** A WebAssembly file without its custom sections: the functions' names are a fifth of it, and only a debugger reads them. */
function withoutNames(file) {
  const parts = [file.subarray(0, 8)];
  for (let at = 8; at < file.length;) { let to = at + 1, size = 0, shift = 0, b; do { b = file[to++]; size += (b & 127) * 2 ** shift; shift += 7; } while (b > 127); to += size; if (file[at]) parts.push(file.subarray(at, to)); at = to; }
  return Buffer.concat(parts);
}
const made = folder => join(root, 'public', folder), export_ = (name, ...args) => [python, tool(`export_${name}.py`), ...args];
/** `from`: the files and folders it reads; `after`: the steps that make some of them; `folders`: what its programs expect to find in the folder they work in. */
const STEPS = [
  { name: 'buildings', from: [...GAME, ...houses], run: [export_('buildings', game, ...houses)] },
  ...['street', 'vehicles', 'closeups', 'people', 'figures', 'helicopter', 'sites'].map(name => ({ name, from: GAME, run: [export_(name, game)] })),
  { name: 'sounds', from: GAME, run: [export_('sounds', game, 'public/sounds')] },
  { name: 'floor', from: [...GAME, ...TREES], run: [export_('floor', game, vegetation)] },
  { name: 'plants', from: TREES, run: [export_('plants', vegetation)] },
  { name: 'impostors', from: TREES, run: [export_('impostors', vegetation, 'public/impostors')] },
  { name: 'sky', from: [], run: [[process.execPath, tool('bake_sky.ts')]] },
  { name: 'simulation', always: true, from: [], run: [[process.execPath, join(web, 'web.mjs'), 'build']] },
  { name: 'packs', after: ['simulation'], from: [...GAME, ...houses, ...SIM], folders: ['public/sim', 'public/sites'], run: [[native, 'packs', 'public/sim/packs.json', ...stocked], [native, 'sites', 'public/sites', ...stocked]] },
  ...Object.entries(MAPS).map(([id, [file, ...view]]) => {
    const map = join(game, 'godot/bootstrap/worlds', file + '.sqlite');
    return { name: id, after: ['simulation'], from: [map, ...SIM, tool('pack_world.py'), join(root, 'src/world')], folders: ['public/sim/worlds'],
      run: [[native, 'tables', map, `public/sim/worlds/${id}.tables`], [native, 'world', map, id], export_('world', id + '.sqlite', id + '.f32', `public/world/${id}`, ...view), [process.execPath, tool('survey.mjs'), id]] };
  }),
  { name: 'small pictures', after: ['closeups'], from: [made('cars/close')], run: [[python, tool('shrink_pictures.py')]] },
  { name: 'phone pictures', after: ['buildings', 'vehicles', 'closeups', 'impostors', 'plants', 'floor', 'street'], from: ['buildings', 'cars', 'impostors', 'trees', 'floor', 'ground', 'low', 'street'].map(made), run: [[python, tool('phone_pictures.py'), encoder]],
    without: encoder ? undefined : 'left out: there is no astcenc (https://github.com/ARM-software/astc-encoder), so phones use the normal pictures' },
];

const listed = new Map(), about = path => { const { size, mtimeMs } = statSync(path); return [path, size, mtimeMs]; };
/** Changes when a file of these does. Those the steps make are looked at anew. */
const stateOf = path => { if (path.startsWith(root)) return look(path); if (!listed.has(path)) listed.set(path, look(path)); return listed.get(path); };
const look = path => (statSync(path).isDirectory() ? filesIn(path) : [path]).map(about);
const place = file => join(root, file);

/** Runs one program in a folder, its words into the log. */
const run = ([program, ...args], cwd, log) => new Promise(done => {
  const child = spawn(program, args.map(String), { cwd, stdio: ['ignore', log, log] });
  child.on('error', e => { writeFileSync(log, String(e)); done(false); }); child.on('close', code => done(code === 0));
});

const jobs = new Map(), waiting = []; let free = Math.max(2, availableParallelism() >> 1), failed = false;
const turn = () => (free > 0 ? void free-- : new Promise(go => waiting.push(go))), leave = () => { const next = waiting.shift(); if (next) next(); else free++; };
async function make(step) {
  const say = text => console.log(`${step.name.padEnd(15)} ${text}`);
  if ((await Promise.all((step.after ?? []).map(name => jobs.get(name)))).includes(false)) { say('left out: a step before it failed'); return false; }
  await turn();
  const start = performance.now(), name = step.name.replace(' ', '_'), folder = join(work, name), stamp = folder + '.json', log = folder + '.log';
  try {
    const scripts = step.run.flat().filter(a => String(a).startsWith(tool(''))), sources = [...step.from, ...scripts].map(stateOf);
    const key = createHash('sha256').update(JSON.stringify([step.run.map(r => r.filter(a => a !== encoder)), sources])).digest('hex'), last = existsSync(stamp) ? JSON.parse(readFileSync(stamp, 'utf8')) : { files: [] };
    if (!step.always && last.key === key && last.files.every(f => existsSync(place(f)))) { say('up to date'); return true; }
    if (step.without) { rmSync(stamp, { force: true }); for (const f of last.files) rmSync(place(f), { force: true }); say(step.without); return true; }
    rmSync(folder, { recursive: true, force: true }); for (const f of ['', ...(step.folders ?? [])]) mkdirSync(join(folder, f), { recursive: true });
    const out = openSync(log, 'w');
    try {
      for (const program of step.run) if (!await run(program, folder, out)) { say(`FAILED\n${readFileSync(log, 'utf8').trimEnd().split('\n').slice(-15).join('\n')}\nAll of it is in ${log}`); return false; }
    } finally { closeSync(out); }
    if (step.name === 'simulation') { const to = place('public/sim/metrum.wasm'), bytes = withoutNames(readFileSync(module)); if (!existsSync(to) || !bytes.equals(readFileSync(to))) { mkdirSync(join(folder, 'public/sim'), { recursive: true }); writeFileSync(join(folder, 'public/sim/metrum.wasm'), bytes); } }
    const files = ['public', 'made'].flatMap(f => filesIn(join(folder, f))).map(f => f.slice(folder.length + 1));
    rmSync(stamp, { force: true });
    for (const f of files) { mkdirSync(dirname(place(f)), { recursive: true }); renameSync(join(folder, f), place(f)); }
    if (!step.always) { for (const f of last.files) if (!files.includes(f)) rmSync(place(f), { force: true }); writeFileSync(stamp, JSON.stringify({ key, files })); }
    rmSync(folder, { recursive: true });
    say(`${((performance.now() - start) / 1000).toFixed(0)} s`); return true;
  } catch (e) { say(`FAILED: ${e.message}`); return false; } finally { leave(); }
}
mkdirSync(work, { recursive: true });
for (const step of STEPS) jobs.set(step.name, make(step).then(ok => { failed ||= !ok; return ok; }));
await Promise.all(jobs.values());
console.log(failed ? 'Not everything was made. Run it again once that is mended; what is done is kept.' : 'Everything is there. npm run play starts the game.');
process.exit(failed ? 1 : 0);
