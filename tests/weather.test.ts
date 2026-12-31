// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Sky } from '../src/sim/state.ts';
import { Weather } from '../src/world/weather.ts';

const FAIR: Sky = { chosen: -1, cloudsX: 100, cloudsZ: 200, coverage: 0.47, depth: 1.05, highX: 0, highZ: 0, ice: 0.2, clock: 50, windX: 0.94, windZ: 0.35, rain: 0, after: false };
const RAIN: Sky = { ...FAIR, coverage: 1, depth: 4, rain: 1 };
/** Lets the wind's clock run through `seconds` of a sky. */
const run = (w: Weather, sky: Sky, seconds: number, from: { clock: number }) => { for (let i = 0; i < seconds * 10; i++) { from.clock += 0.1; const now = { ...sky, clock: from.clock % 16384 }; w.step(now, now, 1, 0.1); } };

test('clouds drift on where the simulation\'s begin anew, and stand while it does', () => {
  const w = new Weather(), a = { ...FAIR, cloudsX: 3 }, b = { ...FAIR, cloudsX: 65533 };
  w.step(a, a, 1, 0.01); w.step(a, b, 0.5, 0.01); assert.equal(w.clouds[0], 0); w.step(a, b, 1, 0.01); assert.equal(w.clouds[0], -3);
  w.step(b, b, 1, 0.01); assert.equal(w.clouds[0], -3); assert.equal(w.passed, 0);
});

test('rain soaks the ground in half a minute, and it dries in four', () => {
  const w = new Weather(), at = { clock: 16370 }; run(w, FAIR, 1, at); assert.equal(w.wet, 0);
  // Over the end of the clock.
  run(w, RAIN, 15, at); assert.ok(Math.abs(w.wet - 0.5) < 0.01, `${w.wet}`); run(w, RAIN, 16, at); assert.equal(w.wet, 1); assert.ok(w.pools < 0.25);
  run(w, FAIR, 120, at); assert.ok(Math.abs(w.wet - 0.5) < 0.01, `${w.wet}`); assert.ok(w.bow === 1 && w.coverage < 0.48);
});

test('a city that is loaded in the rain is wet, and paused nothing dries', () => {
  const w = new Weather(); w.step(RAIN, RAIN, 1, 0.01); assert.deepEqual([w.wet, w.pools, w.rain, w.deck], [1, 1, 1, 1]);
  for (let i = 0; i < 1000; i++) w.step(FAIR, FAIR, 1, 0.1); assert.equal(w.wet, 1);
});

test('a weather that is picked comes over without a jump, paused too', () => {
  const w = new Weather(); w.step(FAIR, FAIR, 1, 0.01); let last = w.coverage;
  for (let i = 0; i < 1800; i++) { w.step(RAIN, RAIN, 1, 1 / 120); assert.ok(w.coverage - last < 0.01); last = w.coverage; }
  assert.deepEqual([w.coverage, w.rain, w.changed], [1, 1, false]);
});

test('after a shower that was picked the ground stays wet and the bow is out', () => {
  const w = new Weather(), at = { clock: 0 }; run(w, { ...FAIR, chosen: 5, after: true }, 600, at); assert.deepEqual([w.wet, w.pools, w.bow, w.rain], [1, 1, 1, 0]);
});
