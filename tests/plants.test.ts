// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freeEnds } from '../src/world/hedge.ts';
import { add, HEDGE, LOW, NUMBERS, read, sortOf, TREES as TALL, type Plant, type Stands } from '../src/world/plants.ts';

const all = (s: Stands): Plant[] => [...s].flatMap(([key, a]) => Array.from({ length: a.length / NUMBERS }, (_, k) => read(key, a, k * NUMBERS)));
const plant = (x: number, z: number, yaw: number, model: number): Plant => ({ x, z, yaw, width: 1.1, height: 0.9, model, tint: 0.8, byHand: true });

test('the numbers of the models are those that maps hold', () => {
  const names = [...TALL, ...LOW], at = (name: string) => names.indexOf(name);
  assert.deepEqual([at('pine_0'), at('aspen_2'), at('alder_0'), at('snag_2'), at('lilac'), at('lupine'), at('hedge_0'), at('rock_0'), at('stump_0'), at('trunk_2')], [0, 11, 12, 20, 21, 28, 32, 35, 41, 46]); assert.equal(names.length, 47);
  assert.deepEqual([at('snag_2'), at('lilac'), at('hedge_2'), at('rock_0'), at('trunk_2')].map(sortOf), ['tree', 'yard', 'yard', 'rock', 'rock']);
});
test('only the outer ends of a hedge are free', () => {
  const along = [0.5, 1.5, 2.5, 3.5].map(x => plant(x, 0, 0, HEDGE[0]!)), aside = plant(4, 0.8, Math.PI / 2, HEDGE[0]!), s = add(new Map(), [...along, aside]);
  assert.deepEqual(along.map(p => freeEnds(s, p)), [[true, false], [false, false], [false, false], [false, false]]);
});
test('a plant is read back as it was written', () => {
  const p = plant(-1023.4, 511.9, 3, 11), [q] = all(add(new Map(), [p]));
  for (const k of ['x', 'z', 'yaw', 'width', 'height', 'tint'] as const) assert.ok(Math.abs(p[k] - q![k]) < 0.005, k); assert.equal(q!.model, p.model); assert.equal(q!.byHand, true);
});
