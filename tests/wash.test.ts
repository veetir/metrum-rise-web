// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toWorld } from '../src/buildings/site.ts';
import { FRONT, PARKED, Wash } from '../src/drive/wash.ts';

const BAY = { type: 'autopesu', x: 300, z: -80, yaw: 0.7, level: 12 }, SIZE = { long: 4.7, wide: 1.8, high: 1.5 };
/** A car whose nose is so far along the bay, turned from straight by `off`. */
const car = (nose: number, off = 0, speed = 2, size = SIZE) => { const [x, z] = toWorld(BAY, 4, nose + size.long / 2); return { x, y: 12.02, z, heading: BAY.yaw + off, speed, size }; };
const wash = () => new Wash(() => BAY), stands = (w: Wash, c: ReturnType<typeof car>) => { let said = ''; for (let i = 0; i < 120; i++) said ||= w.advance(1 / 60, c, 0.5); return said; };

test('a car that drives in is caught at the mark, washed from its nose to its tail and let go once', () => {
  const w = wash(); w.advance(1 / 60, car(-5), 0.5); assert.ok(!w.working); w.advance(1 / 60, car(-9), 0.5); assert.ok(w.working); assert.ok(w.washed < -SIZE.long / 2);
  let last = -Infinity, far = PARKED, seconds = 0; while (w.working && seconds < 10) { w.advance(1 / 60, car(-9.6, 0, 0), 0.5); seconds += 1 / 60; if (!w.working) break; assert.ok(w.washed >= last - 1e-9); last = w.washed; far = Math.max(far, w.gantry); }
  assert.ok(Math.abs(seconds - 2.95) < 0.05, `${seconds}`); assert.ok(last > SIZE.long / 2); assert.ok(far > FRONT - 0.05); assert.equal(w.turning, 0);
  for (let i = 0; i < 60; i++) w.advance(1 / 60, car(-9.6, 0, 0), 0.5); assert.ok(!w.working); w.advance(1 / 60, car(3), 0.5); w.advance(1 / 60, car(-9), 0.5); assert.ok(w.working);
});
test('the brushes keep off the car', () => {
  const w = wash(); w.advance(0.1, car(-9.6), 0.5); while (w.working) { w.advance(1 / 60, car(-9.6, 0, 0), 0.5); if (!w.working) break; const side = w.gantry + 0.62; if (side > -9.6 && side < -9.6 + SIZE.long) assert.ok(w.across > SIZE.wide / 2, `${w.across}`); }
});
test('one that gets no wash is told why', () => {
  assert.equal(stands(wash(), car(-9.6, Math.PI, 0)), 'Drive in nose first to be washed'); assert.equal(stands(wash(), car(-9.6, 0.5, 0)), 'Straighten up to be washed'); assert.equal(stands(wash(), car(-6, 0, 0)), 'Drive further in to be washed');
  assert.equal(wash().advance(0.1, car(-9.6, 0, 1, { long: 8, wide: 2.5, high: 3.4 }), 0.5), 'Too big for this car wash'); assert.equal(wash().advance(0.1, car(-9.6), 0.01), 'The vehicle is clean already');
  const w = wash(); assert.equal(w.advance(0.1, { ...car(-9.6), y: 20 }, 0.5), ''); assert.ok(!w.working); w.advance(0.1, car(-9, 0, 9), 0.5); assert.ok(!w.working);
});
