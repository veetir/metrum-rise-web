// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pair, turnOver, type Pair } from '../src/life/moving.ts';
import { Moves } from '../src/render/moves.ts';

/** One more step, with somebody of each id at x, y and heading. */
const put = (p: Pair, ...all: [id: number, x: number, y: number, heading: number][]) => { const s = turnOver(p); for (const [id, x, y, h] of all) { const i = s.count++; s.id[i] = id; s.place.set([x, y, 0], i * 3); s.heading[i] = h; } };

test('a frame shows each one between its own two places, whatever their order', () => {
  const p = pair(), m = new Moves(); put(p, [5, 0, 0, 3.1], [9, 100, 0, 0]); put(p, [9, 102, 0.1, 0], [5, 4, 0, -3.1]);
  m.step(p, 0, 1); assert.equal(m.at[15], 0); assert.equal(m.at[27], 100);
  m.step(p, 0.25, 1); assert.equal(m.at[15], 1); assert.equal(m.at[27], 100.5); assert.equal(m.gone[5], 1);
  assert.ok(Math.abs(Math.cos(m.heading[5]!) + 1) < 0.001, 'the short way round'); assert.ok(m.pitch[9]! > 0.04, 'nose up on a slope'); assert.equal(m.pitch[5], 0);
});
test('who comes fades in, and who goes stays where it was and fades out', () => {
  const p = pair(), m = new Moves(); put(p, [3, 7, 0, 0]); m.step(p, 1, 0.1); assert.ok(m.count === 1 && m.there[3]! > 0 && m.there[3]! < 1); m.step(p, 1, 1); assert.equal(m.there[3], 1);
  put(p); m.step(p, 0.5, 0.1); assert.ok(m.count === 1 && m.at[9] === 7 && m.there[3]! < 1); m.step(p, 1, 1); assert.equal(m.count, 0);
});
