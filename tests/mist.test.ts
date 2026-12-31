// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mistiness, MistMap, mistyDay } from '../src/world/mist.ts';

const calm = { gale: 0.5, coverage: 0.3 }, day = mistyDay();
test('mist comes on some calm mornings and is gone by ten', () => {
  assert.equal(mistiness(day, 6, calm), 1); assert.equal(mistiness(day, 2, calm), 0); assert.equal(mistiness(day, 10, calm), 0); assert.equal(mistiness(day, 12, calm), 0);
  assert.equal(mistiness(day, 3.5, calm), 0.5); assert.equal(mistiness(day, 8.5, calm), 0.5);
  assert.equal(mistiness(day, 6, { gale: 1, coverage: 0.3 }), 0.5); assert.equal(mistiness(day, 6, { gale: 1.6, coverage: 0.3 }), 0);
  assert.ok(Math.abs(mistiness(day, 6, { gale: 0, coverage: 1 }) - 0.4) < 1e-9);
  const days = Array.from({ length: 4000 }, (_, d) => mistiness(d, 6, calm)).filter(m => m > 0).length; assert.ok(Math.abs(days / 4000 - 0.4) < 0.03, `${days}`);
});
test('it lies on the water, at its height, and a little way up the shore', () => {
  // A lake west of 0, and a pond 6 m higher in the east.
  let filled = false; const pond = (x: number, z: number) => !filled && Math.hypot(x - 700, z) < 100;
  const land = { half: 1024, header: { lake: 80 }, lakeDepth: (x: number, z: number) => x < 0 || pond(x, z) ? 2 : -3, level: (x: number, z: number) => pond(x, z) ? 86 : 80 };
  const map = new MistMap(land), at = (x: number, z: number) => { const k = (Math.round((z + 1024) / 32) * map.side + Math.round((x + 1024) / 32)) * 2; return [map.data[k], map.data[k + 1]]; };
  assert.deepEqual(at(-500, 0), [1, 0]); assert.deepEqual(at(704, 0), [1, 6]); assert.equal(at(96, 0)[0], 0); assert.equal(at(300, 0)[0], 0); assert.ok(at(32, 0)[0]! > 0.4 && at(32, 0)[0]! < 0.6);
  assert.equal(map.top, 6); filled = true; map.lay(600, -100, 800, 100); assert.deepEqual(at(704, 0), [0, 0]); assert.deepEqual(at(-500, 0), [1, 0]);
});
