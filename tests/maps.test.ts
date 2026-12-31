// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { MAPS } from '../src/world/maps.ts';
import { World } from '../src/world/world.ts';

test('each map opens over land with a clear run from the jet ski launch', async t => {
  t.mock.method(globalThis, 'fetch', async (path: string) => new Response(await readFile(new URL('../public' + path, import.meta.url))));
  for (const { id } of MAPS) {
    const world = await World.load(id), { home, start } = world.header;
    const { samples, cell, lake } = world.header;
    const k = world.water.findIndex((y, i) => y > lake + 1 && y > world.height[i]! + 0.3);
    assert.ok(k >= 0, id + ' has a higher pond');
    const x = k % samples * cell - world.half, z = Math.floor(k / samples) * cell - world.half;
    assert.ok(Math.abs(world.lakeDepth(x, z) + world.top(x, z) - world.water[k]!) < 0.01, id + ' pond depth');
    assert.ok(!world.wet(home[0], home[2]), id);
    for (let d = 0; d <= 120; d += 2) {
      assert.ok(world.lakeDepth(start.x - d * Math.sin(start.heading), start.z - d * Math.cos(start.heading)) > 0.5, id + ' at ' + d);
    }
  }
});
