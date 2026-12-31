// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import site from '../tools/site/worker.ts';

const asked: string[] = [], ASSETS = { fetch: (r: Request) => { asked.push(new URL(r.url).pathname); return Promise.resolve(new Response('file', { headers: { 'content-type': 'x/y' } })); } }, env = { ASSETS, PASSWORD: 'kukko' };
const go = (path: string, init?: RequestInit, of: { ASSETS: typeof ASSETS; PASSWORD?: string } = env) => site.fetch(new Request('https://a.test' + path, init), of);
const enter = (password: string) => go('/enter', { method: 'POST', body: new URLSearchParams({ password }) });

test('nothing is served without the password, or when none is set', async () => {
  for (const path of ['/', '/index.html', '/sim/metrum.wasm', '/sim/metrum.wasm.gz', '/assets/a.js']) assert.equal((await go(path)).status, 401);
  assert.equal((await go('/', { headers: { cookie: '__Host-metrum=' } })).status, 401); assert.equal((await go('/', { headers: { cookie: '__Host-metrum=' + 'a'.repeat(64) } })).status, 401);
  assert.equal((await go('/', {}, { ASSETS })).status, 503); assert.deepEqual(asked, []);
});

test('the password opens it, another does not, and large files come packed', async () => {
  const no = await enter('kana'); assert.equal(no.status, 401); assert.equal(no.headers.get('set-cookie'), null); assert.match(await no.text(), /not the password/);
  const yes = await enter('kukko'), set = yes.headers.get('set-cookie')!; assert.equal(yes.status, 303); assert.match(set, /HttpOnly; Secure/); assert.ok(!set.includes('kukko'));
  const headers = { cookie: 'other=1; ' + set.split(';')[0]! }; assert.equal((await go('/', { headers })).status, 200);
  const wasm = await go('/sim/metrum.wasm', { headers }); assert.equal(asked.at(-1), '/sim/metrum.wasm.gz'); assert.equal(wasm.headers.get('content-encoding'), 'gzip'); assert.equal(wasm.headers.get('content-type'), 'application/wasm');
  const group = await go('/assets/abc.pack', { headers }); assert.equal(asked.at(-1), '/assets/abc.pack.gz'); assert.equal(group.headers.get('content-encoding'), 'gzip'); assert.match(group.headers.get('cache-control')!, /immutable/);
  const shape = await go('/cars/close/car.bin', { headers }); assert.equal(asked.at(-1), '/cars/close/car.bin.gz'); assert.equal(shape.headers.get('content-encoding'), 'gzip');
  await go('/world/ground.bin', { headers }); assert.equal(asked.at(-1), '/world/ground.bin');
  assert.equal((await go('/', { headers }, { ASSETS, PASSWORD: 'new' })).status, 401);
});
