// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DrivenCar } from '../src/drive/car.ts';
import { CELL, CELLS, LIES, Pressed, RISES, SIDE } from '../src/drive/pressed.ts';

const car = (x: number, z: number, on = true) => ({ x, y: 0, z, heading: 0, size: { wide: 1.8, long: 4.4, high: 1.5 }, rear: 1.3, track: 1.5, ground: on ? 'meadow' : 'road', offWheels: false }) as unknown as DrivenCar;
const cellOf = (p: Pressed, x: number, z: number) => { const i = Math.floor(x / CELL), j = Math.floor(z / CELL), slot = (j >> 5 & SIDE - 1) * SIDE + (i >> 5 & SIDE - 1), at = (slot * CELLS * CELLS + (j & 31) * CELLS + (i & 31)) * 2; return [p.rows[at]!, p.rows[at + 1]!] as const; };

test('wheels leave plants flat, the floor between them bent, and nothing beside or ahead', () => {
  const p = new Pressed(); for (let i = 0; i <= 40; i++) p.car(0.02, car(-0.5, 100 - i));
  assert.ok(p.flat(0.25, 80) > 0.9); assert.ok(p.flat(-0.5, 80) > 0.3 && p.flat(-0.5, 80) < 0.6); assert.equal(p.flat(1.5, 80), 0); assert.equal(p.flat(0.25, 60), 0);
  assert.ok(cellOf(p, 0.25, 99)[0] < cellOf(p, 0.25, 70)[0], 'the track keeps its age'); assert.equal(Math.floor(cellOf(p, 0.25, 80)[1]), 47, 'plants lie the way it went');
  for (let i = 0; i < 50; i++) p.car(0.02, car(-0.5, 60 - i, false)); assert.equal(p.flat(0.25, 26), 0, 'a map further on the old track does not come back');
});

test('a hull lays reeds over and outward, less beside it', () => {
  const p = new Pressed(); for (let i = 0; i <= 40; i++) p.hull(0.02, { x: 0, y: 100, z: 100 - i, heading: 0 }, true);
  const middle = p.flat(0.1, 80); assert.ok(middle > 0.8); assert.ok(p.flat(0.8, 80) < middle); assert.equal(p.flat(1.6, 80), 0); assert.ok(Math.abs(p.keel - 99.78) < 1e-6);
  const way = (x: number) => Math.cos(Math.floor(cellOf(p, x, 80)[1]) * Math.PI / 32); assert.ok(way(-0.6) < -0.1 && way(0.6) > 0.1);
});

test('feet bend a narrow way, and do not raise what a wheel pressed until it has risen by itself', () => {
  const p = new Pressed(), walk = () => { for (let i = 0; i <= 40; i++) p.walker(0.1, { x: 0.25, y: 0, z: 90 - i * 0.5, heading: 0 }, true); };
  walk(); assert.ok(Math.abs(p.flat(0.25, 80) - 0.6) < 1e-4); assert.equal(p.flat(0.9, 80), 0);
  for (let i = 0; i <= 40; i++) p.car(0.02, car(-0.5, 100 - i)); walk(); assert.ok(p.flat(0.25, 80) > 0.9);
  p.now += LIES + RISES; walk(); assert.ok(p.flat(0.25, 80) < 0.65);
});

test('a waiting car keeps its plants down, a jump draws no track, and lifting forgets all', () => {
  const p = new Pressed(), c = car(0, 0); p.walker(0.1, { x: 2, y: 0, z: 0, heading: 0 }, true); p.stand(c); assert.ok(p.flat(0.1, 1.9) > 0.9); const was = cellOf(p, 0.1, 1.9)[0];
  p.walker(20, { x: 2, y: 0, z: 0, heading: 0 }, true); p.stand(c); assert.ok(cellOf(p, 0.1, 1.9)[0] > was + 19);
  p.car(0.02, car(0, 0)); p.car(0.02, car(20, 0)); p.car(0.02, car(20, -1)); assert.equal(p.flat(10, 1.3), 0); assert.ok(p.flat(20.75, 0.8) > 0.9);
  p.lift(); assert.equal(p.flat(20.75, 0.8), 0); assert.equal(p.long, 0);
});
