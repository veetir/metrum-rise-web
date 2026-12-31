// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SIDE, townMap, type Spot } from '../src/ui/town_map.ts';

const NONE = () => false, HERE = { x: 0, z: 0 }, count = (map: Uint8Array, ink: number) => map.filter(v => v === ink).length;
const block = (side: number, apart: number, x = 0, z = 0): Spot[] => Array.from({ length: side * side }, (_, k) => ({ x: x + (k % side - side / 2 + 0.5) * apart, z: z + (Math.floor(k / side) - side / 2 + 0.5) * apart }));

test('north is up and east is right', () => {
  const map = townMap([], HERE, (x, z) => x > 0 && z < 0);
  for (let k = 0; k < map.length; k++) assert.equal(map[k], k % SIDE >= SIDE / 2 && k < map.length / 2 ? 1 : 0, `square ${k}`);
});
test('an empty map is seen from where its lake shows best', () => {
  assert.ok(count(townMap([], HERE, x => x > 1500), 1) >= 24);
  assert.ok(count(townMap([], HERE, (x, z) => Math.hypot(x - 200, z) < 150), 1) >= 20);
  assert.equal(count(townMap([], HERE, NONE), 0), SIDE * SIDE);
});
test('the town is in the middle wherever it stands', () => {
  const map = townMap(block(4, 40, 3000, -2000), HERE, NONE), at = [...map.keys()].filter(k => map[k]! > 1);
  assert.ok(at.length); for (const k of at) for (const n of [k % SIDE, Math.floor(k / SIDE)]) assert.ok(n >= 5 && n <= 10, `square ${k}`);
});
test('one house far off does not shrink the town', () => {
  const town = block(20, 40); assert.deepEqual(townMap([...town, { x: 9000, z: 9000 }], HERE, NONE), townMap(town, HERE, NONE));
});
test('only the thick of the town is red, however even it is', () => {
  const map = townMap(block(56, 30), HERE, NONE), red = count(map, 3), all = red + count(map, 2);
  assert.ok(red > 0 && red <= Math.ceil(all / 10), `${red} of ${all}`);
  assert.equal(count(townMap(block(2, 100), HERE, NONE), 3), 0);
});
