// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Waters } from '../src/world/waters.ts';
import { World } from '../src/world/world.ts';

const N = 129, CELL = 4;
const made = (): World => World.of({ size: (N - 1) * CELL, cell: CELL, samples: N, low: 0, high: 20, lake: 5, start: { x: 0, z: 0, heading: 0 }, trees: 0, roads: [], home: [0, 0, 0, 0, 0, 0] }, new Float32Array(N * N).fill(10), new Float32Array(N * N).fill(-Infinity), new Uint8Array(N * N));
const boxes = (w: Waters): number[][] => { const out: number[][] = []; w.some((...box) => { out.push(box); return false; }); return out; };

test('dry land has no water to draw', () => assert.deepEqual(boxes(new Waters(made())), []));

test('ground dug under the lake shows water in its own tile only, and none once it is filled', () => {
  const world = made(), waters = new Waters(world), k = 40 * N + 70;
  world.height[k] = 4; waters.look([70, 40, 70, 40]);
  assert.deepEqual(boxes(waters), [[2 * 128 - 256, 4, 128 - 256, 3 * 128 - 256, 6, 2 * 128 - 256]]);
  world.height[k] = 10; waters.look([70, 40, 70, 40]); assert.deepEqual(boxes(waters), []);
});

test('a pond over the lake counts at its own level, and a sample on a border in both tiles', () => {
  const world = made(); world.water[32 * N + 64] = 12; const waters = new Waters(world);
  assert.deepEqual(boxes(waters).map(b => b[1]), [11, 11, 11, 11]);
  assert.equal(waters.some(() => true), true);
});
