// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chimneys, homeShare } from '../src/sim/smoke.ts';

const HOURS = { days: 3, hours: [[6, 9], [17, 23]] } as const;
/** A chimney as the simulation packs it. */
const flue = (x: number, wide: number, kind: number, seed: number) => [wide, 0, 0, x, 0, wide, 0, 12, 0, 0, wide, 5, 1, 0.1, seed, kind];
const words = (...rows: number[][]) => new Uint32Array(new Float32Array(rows.flat()).buffer);

test('the fires of a home are lit and die down within six minutes', () => {
  assert.deepEqual([5.9, 6, 6.05, 7, 8.95, 9, 12, 20, 23].map(hour => Math.round(homeShare(HOURS, hour) * 100)), [0, 0, 50, 100, 50, 0, 0, 100, 0]);
});
test('a works is seen from afar, a home only near and on its own day', () => {
  const c = new Chimneys(), near = (x: number, day: number, hour: number) => { c.look(x, 0, day, hour); return c.puffs; }; c.hours = HOURS; c.put('0 0', words(flue(100, 0.4, 1, 0.4), flue(300, 2, 0, 0.2)));
  // 0.4 of three days is the second one.
  assert.deepEqual([near(0, 4, 7), near(0, 5, 7), near(0, 4, 12), near(2000, 4, 7), near(5000, 4, 7), near(0, 4, 7)], [25, 20, 20, 20, 0, 25]);
  const into = new Float32Array(25 * 9); assert.equal(c.fill(into), 25 * 9); assert.deepEqual([...into.subarray(0, 4), into[8 + 9]], [300, 12, 5, 2, 1]); assert.equal(into[20 * 9], 100);
  assert.equal(c.look(5, 0, 4, 7), false); c.put('0 0', words()); assert.equal(near(5, 4, 7), 0);
});
