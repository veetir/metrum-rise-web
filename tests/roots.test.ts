// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Roots } from '../src/render/roots.ts';
import { SOIL } from './soil.ts';
import type { World } from '../src/world/world.ts';

function meadow() {
  const size = 128, samples = 33, n = samples ** 2, natural = new Float32Array(n).fill(82);
  return { header: { size, cell: 4, samples, lake: 80, roads: [], models: [] }, half: size / 2, natural, height: natural.slice(),
    biome: new Uint8Array(n).fill(8), trees: new Map(), types: new Uint8Array(n).fill(8), water: new Float32Array(n), rock: SOIL, wet: () => false, land: () => 82, fine: () => undefined } as unknown as World;
}

test('roots follow both ground triangles and stop above standing water', () => {
  const world = meadow(), roots = new Roots(world);
  world.height[0] = 78; world.height[34] = 90;
  assert.equal(roots.height(-63, -63), 80);
  assert.equal(roots.height(-61, -61), 86);
  assert.equal(roots.biome(-63, 80, -63), -1);
  world.water[34] = 87;
  assert.equal(roots.biome(-57, 82, -57), -1);
  assert.equal(roots.biome(-61, 86, -61), -1);
  assert.equal(roots.biome(0, 82, 0), 8);
});

test('taken ground is bare, and grows again once it is free', () => {
  const roots = new Roots(meadow()), at = (x: number, z: number) => roots.biome(x, 82, z), taken = new Uint8Array(64 * 64).fill(1);
  roots.take(-64, 0, 64, taken); assert.deepEqual([at(-63.5, 0.5), at(-0.5, 63.5), at(0.5, 0.5), at(-0.5, -0.5)], [-1, -1, 8, 8]);
  // A wide plant keeps a metre off.
  assert.equal(roots.biome(0.5, 82, 0.5, 0, true), -1);
  taken.fill(0); taken[0] = 1; roots.take(-64, 0, 64, taken); assert.deepEqual([at(-63.5, 0.5), at(-62.5, 0.5)], [-1, 8]);
  roots.take(-64, 0, 64); assert.equal(at(-63.5, 0.5), 8);
});
