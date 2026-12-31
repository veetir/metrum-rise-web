// SPDX-License-Identifier: GPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
// @ts-expect-error: a plain script without types
import { packs } from '../tools/packs.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
/** The module anew, with a server that answers with `on`. */
const served = async (name: string, on: (path: string) => Response) => {
  const asked: string[] = []; globalThis.fetch = (async (path: string) => { asked.push(path); return on(path); }) as typeof fetch;
  return { asked, ...((await import(`../src/files.ts?${name}`)) as typeof import('../src/files.ts')) };
};
const text = (b: ArrayBuffer) => new TextDecoder().decode(b), json = (o: unknown) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
const index = { '/a': ['k', 0, 2, 2], '/b': ['k', 2, 3, 2] };

test('files of a group come with one request, and a group that failed is asked for again', async () => {
  let down = true;
  const { asked, file } = await served('group', path => (path === '/files.json' ? json(index) : down ? new Response('', { status: 503 }) : new Response('aabbb')));
  await assert.rejects(file('/a'), /503/); down = false;
  assert.deepEqual((await Promise.all([file('/a'), file('/b')])).map(text), ['aa', 'bbb']);
  assert.deepEqual(asked, ['/files.json', '/assets/k.pack', '/assets/k.pack']);
  await assert.rejects(file('/c'), /Missing file/);
});
test('a server that knows no groups gives each file by itself', async () => {
  const { asked, file } = await served('single', path => new Response(path === '/files.json' ? '<html>' : 'aa', { headers: { 'content-type': path === '/files.json' ? 'text/html' : '' } }));
  assert.equal(text(await file('/a')), 'aa'); assert.deepEqual(asked, ['/files.json', '/a']);
});
test('phone pictures that were not made are known to be missing', async () => {
  const { has } = await served('phone', () => json(index)); assert.deepEqual([await has('/a'), await has('/phone/a')], [true, false]);
});
test('the groups hold every picture, those for phones where they were made, and give back what was put in', () => {
  const { index, pack, files } = packs(root), of = (folder: string, end: string) => { const at = `${root}public/${folder}`; return existsSync(at) ? readdirSync(at).filter(f => f.endsWith(end)).map(f => `/${folder}/${f}`) : []; };
  for (const f of ['cars', 'cars/special', 'impostors'].flatMap(folder => [...of(folder, '.webp'), ...of('phone/' + folder, '.astc')])) assert.ok(index[f], f);
  // Only what the list of buildings asks for: a picture that no building has any more is left out.
  const whole = of('buildings', '.webp').filter(f => index[f]), small = of('phone/buildings', '.astc').filter(f => index[f]); assert.ok(whole.length > 0); if (small.length) assert.equal(small.length, whole.length);
  for (const path of [whole[0]!, ...small.slice(0, 1)]) { const [key, at, size] = index[path]!; assert.ok(files.has(key)); assert.deepEqual(gunzipSync(pack(key, 1)).subarray(at, at + size), readFileSync(root + 'public' + path)); }
});
