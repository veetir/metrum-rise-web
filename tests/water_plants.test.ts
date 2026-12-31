// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LILY, NONE, REED, SEDGE, WaterPlants, thick } from '../src/world/water_plants.ts';
import type { World } from '../src/world/world.ts';

/** A lake of water one metre deep out to `wide` metres from the middle, and land round it. */
function lake(wide: number, deep = 1, cell = 4): World {
  const n = 257, half = cell * 128, height = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) height[j * n + i] = Math.hypot(i * cell - half, j * cell - half) < wide ? 80 - deep : 83;
  return { half, height, water: new Float32Array(n * n).fill(-Infinity), header: { samples: n, cell, size: half * 2, lake: 80 }, top: (x: number, z: number) => height[Math.round((z + half) / cell) * n + Math.round((x + half) / cell)] } as unknown as World;
}
function count(plants: WaterPlants, wide: number): number[] {
  const all = [0, 0, 0, 0];
  for (let z = -508; z < 508; z += 3) for (let x = -508; x < 508; x += 3) { const what = plants.at(x, z, 0.5); all[what]!++; if (Math.hypot(x, z) > wide + 6) assert.equal(what, NONE, 'nothing stands on land'); }
  return all;
}

test('a sheltered lake has reeds, sedge and lilies, and open water between', () => {
  const all = count(new WaterPlants(lake(120)), 120);
  for (const what of [REED, SEDGE, LILY]) assert.ok(all[what]! > 20, `${what}: ${all[what]}`);
});
test('the middle of a wide lake is open', () => {
  const plants = new WaterPlants(lake(480));
  for (let z = -300; z < 300; z += 5) for (let x = -300; x < 300; x += 5) assert.equal(plants.at(x, z, 0), NONE);
});
test('no reeds in the waves or past their depth', () => {
  let calm = 0;
  for (let x = 0; x < 2000; x += 7) { assert.equal(thick(0.5, 0.7, 10, x, 0)[0], 0); assert.equal(thick(3, 0.7, 30, x, 0)[1], 0); calm += thick(0.5, 0.2, 10, x, 0)[0]; }
  assert.ok(calm > 30);
});
test('dug land is planted once it is surveyed again', () => {
  const world = lake(0), plants = new WaterPlants(world); assert.equal(count(plants, 0).slice(1).reduce((a, b) => a + b), 0);
  world.height.set(lake(120).height); assert.ok(plants.grow()); assert.equal(plants.grow(), undefined, 'nothing else grows the second time'); assert.ok(count(plants, 120)[REED]! > 20);
});
test('a local survey gives the same beds without visiting distant water', () => {
  const world = lake(1900, 1, 16);
  const before = new WaterPlants(world);
  for (let j = 114; j <= 132; j++) for (let i = 96; i <= 105; i++) world.height[j * 257 + i] = 90;
  const after = new WaterPlants(world);
  let visits = 0;
  const top = world.top.bind(world);
  world.top = (x, z) => { visits++; return top(x, z); };
  before.grow([96, 114, 105, 132]);
  assert.ok(visits < 24000);
  assert.deepEqual(before.reed, after.reed);
  assert.deepEqual(before.lily, after.lily);
});
