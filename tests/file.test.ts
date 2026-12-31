// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pack, unpack } from '../src/sim/file.ts';

const told = { of: 'ridge', name: 'Äyräs: 2/3', day: 12, residents: 340, view: [1, 2, 3, 0.5, -0.2, 90] };
const city = new TextEncoder().encode('MRTABLE1' + 'a line\nand more '.repeat(500)).buffer, maps = ['lakeside', 'ridge'];
const bytes = async (f: Blob) => new Uint8Array(await f.arrayBuffer());

test('a city comes back from its file as it was', async () => {
  const file = await pack(told, city); assert.equal(file.name, 'Äyräs  2 3.metrum');
  const back = await unpack(file, maps); assert.deepEqual(back.told, told); assert.deepEqual(new Uint8Array(back.city), new Uint8Array(city));
});
test('a damaged file is refused wherever the damage is', async () => {
  const good = await bytes(await pack(told, city));
  for (const cut of [0, 5, good.length >> 1, good.length - 1]) await assert.rejects(unpack(new Blob([good.slice(0, cut)]), maps), `cut at ${cut}`);
  for (const at of [good.length >> 1, good.length - 6]) { const bad = good.slice(); bad[at]! ^= 4; await assert.rejects(unpack(new Blob([bad]), maps), `changed at ${at}`); }
});
test('what is no city is refused', async () => {
  await assert.rejects(unpack(new Blob(['a holiday picture']), maps));
  await assert.rejects(unpack(await pack(told, new TextEncoder().encode('something else').buffer), maps), /no city/);
  for (const wrong of [{ of: 'moon' }, { day: -1 }, { name: ' ' }, { view: [1] }]) await assert.rejects(unpack(await pack({ ...told, ...wrong }, city), maps), /no sense/);
});
