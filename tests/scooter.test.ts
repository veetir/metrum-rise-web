// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scooter } from '../src/play/scooter.ts';
import type { World } from '../src/world/world.ts';
/** A round lake 4 m deep with a shore 200 m out. */
const lake = { level: () => 80, lakeDepth: (x: number, z: number) => Math.min(4, (200 - Math.hypot(x, z)) * 0.2) } as unknown as World;
const ride = (seconds: number, gas: number, turn: number, from?: Scooter, rate = 60) => {
  const s = from ?? new Scooter(lake); if (!from) s.place(0, 150, 0, 0);
  for (let i = 0; i < seconds * rate; i++) s.advance(1 / rate, { gas, turn, loose: false });
  return s;
};
test('full jet nears the top speed and never passes it', () => { const s = ride(9, 1, 0); assert.ok(s.speed > 21 && s.speed <= 25, String(s.speed)); });
test('left turns left', () => assert.ok(ride(1.5, 1, 1).heading > 0.3));
test('it coasts almost straight without the jet', () => { const s = ride(4, 1, 0); const h = s.heading; ride(1, 0, 1, s); assert.ok(Math.abs(s.heading - h) < 0.6); });
test('the shore stops it', () => { const s = ride(60, 1, 0); assert.ok(Math.hypot(s.x, s.z) < 201); assert.ok(Math.abs(s.speed) < 1); });
test('it floats at rest', () => { const s = ride(10, 0, 0); assert.ok(Math.abs(s.y - 80) < 0.2 && Math.abs(s.pitch) < 0.1 && Math.abs(s.roll) < 0.2); });
test('the screen rate does not change the ride', () => { const a = ride(6, 1, 0.4), b = ride(6, 1, 0.4, undefined, 120); assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.6); });
