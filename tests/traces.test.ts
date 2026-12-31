// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DrivenCar } from '../src/drive/car.ts';
import type { City, Ground } from '../src/drive/city.ts';
import { Tools } from '../src/drive/tools.ts';
import { CELLS, FADES, GRAVEL, Marks, PIECE, PIECES, RUBBER, SAND, SIDE, Swept, Traces } from '../src/drive/traces.ts';
import { flat } from './flat.ts';

const piece = (m: Marks, i: number) => [...m.rows.subarray(i * PIECE, (i + 1) * PIECE)];
const near = (a: number, b: number, by = 1e-4) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
/** A car on ground of one kind, that goes as it is told and leaves traces. */
const on = (ground: Ground, water = -Infinity, sweeps = false) => {
  const city = { ...flat(), ground: (() => ground) as City['ground'], water: () => water } as City, car = new DrivenCar(city, () => {}), traces = new Traces(city), tools = new Tools(); car.fit({ long: 4.4, wide: 1.8, high: 1.5, wheels: [[-0.75, 0.32, 1.3], [0.75, 0.32, 1.3], [-0.75, 0.32, -1.3], [0.75, 0.32, -1.3]], sweeps } as never); car.place(0, 0, 0, 0); tools.fit(sweeps, false);
  let now = 1; return { car, traces, tools, go: (seconds: number, pedal: number, turn = 0, hand = false) => { let meets = 0; for (let i = 0; i < seconds * 60; i++) { now += 1 / 60; tools.advance(1 / 60); car.advance(1 / 60, pedal, turn, hand, []); meets = traces.follow(car, tools, now); } return meets; } };
};

test('a mark goes on from piece to piece and runs out where the wheel is lifted', () => {
  const m = new Marks(1); for (let i = 0; i <= 10; i++) m.lay(0, 0, 0, -i * 0.1, 0.2, 0.8, RUBBER, i);
  assert.equal(m.count, 3); const [a, b] = [piece(m, 0), piece(m, 1)]; assert.deepEqual(a.slice(4, 7), b.slice(0, 3)); assert.equal(a[8], 0); near(a[9]!, 0.8); near(b[8]!, 0.8); near(b[12]!, 0.3);
  m.lay(0, 0, 0, -1, 0.2, 0, RUBBER, 11); assert.equal(piece(m, 2)[9], 0); m.lay(0, 0, 0, -1.3, 0.2, 0.8, RUBBER, 12); assert.equal(m.count, 3); m.lay(0, 0, 0, -1.6, 0.2, 0.8, RUBBER, 13); assert.equal(piece(m, 3)[8], 0);
});

test('in a bend two pieces meet along one line, on both sides of the mark', () => {
  for (const way of [1, -1]) {
    const m = new Marks(1), a = 0.6 * way; m.lay(0, 0, 0, 0, 0.3, 1, SAND, 0); m.lay(0, 0, 0, -1, 0.3, 1, SAND, 0); m.lay(0, Math.sin(a), 0, -1 - Math.cos(a), 0.3, 1, SAND, 0);
    const corner = (p: number[], end: boolean, u: number) => { const dx = p[4]! - p[0]!, dz = p[6]! - p[2]!, l = Math.hypot(dx, dz), s = p[end ? 11 : 10]! * u, i = end ? 4 : 0; return [p[i]! - dz / l * u + dx / l * s, p[i + 2]! + dx / l * u + dz / l * s] as const; };
    for (const u of [-0.15, 0.15]) { const [x, z] = corner(piece(m, 0), true, u), [p, q] = corner(piece(m, 1), false, u); near(x, p); near(z, q); assert.ok(Math.hypot(x, z + 1) > 0.15); }
  }
});

test('a jump leaves no mark across the town, and the oldest pieces give way', () => {
  const m = new Marks(1); m.lay(0, 0, 0, 0, 0.2, 1, RUBBER, 0); m.lay(0, 80, 0, 0, 0.2, 1, RUBBER, 0); assert.equal(m.count, 0); m.lay(0, 81, 0, 0, 0.2, 1, RUBBER, 0); assert.equal(m.count, 1);
  for (let i = 0; i < PIECES; i++) m.lay(0, 82 + i, 0, 0, 0.2, 1, RUBBER, i); assert.equal(m.count, PIECES); assert.equal(piece(m, 0)[4], 82 + PIECES - 1);
});

test('rubber is left only by sliding, and only on a road', () => {
  const road = on('road'); road.go(4, 1); assert.equal(road.traces.marks.count, 0); road.go(1, 0, 1, true); assert.ok(road.traces.marks.count > 10); assert.ok(piece(road.traces.marks, 5)[13] === RUBBER);
  const lawn = on('lawn'); lawn.go(4, 1); lawn.go(1, 0, 1, true); assert.equal(lawn.traces.marks.count, 0);
});

test('wheels press sand at any pace, gravel less, and nothing under water', () => {
  const sand = on('beach'); sand.go(3, 0.6); const { marks } = sand.traces, first = piece(marks, 4); assert.equal(first[13], SAND); near(first[9]!, 1); assert.ok(marks.count > 10);
  // Straight ahead only two grooves: the rear wheels roll over those of the front.
  const lanes = new Set(Array.from({ length: marks.count }, (_, i) => Math.round(piece(marks, i)[4]! * 100))); assert.deepEqual([...lanes].sort((a, b) => a - b), [-75, 75]); assert.ok(marks.count * 0.25 / 2 < -sand.car.z + 0.5);
  sand.go(1, 0.6, 1); assert.ok(marks.count * 0.25 / 2 > Math.hypot(sand.car.x, sand.car.z) + 1);
  const gravel = on('gravel'); gravel.go(3, 0.6); assert.equal(piece(gravel.traces.marks, 4)[13], GRAVEL); near(piece(gravel.traces.marks, 4)[9]!, 0.35);
  const edge = on('gravel'); (edge.traces as unknown as { city: City }).city.ground = x => x > -0.5 ? 'gravel' : 'road'; edge.go(3, 0.6); assert.ok(edge.traces.marks.count > 5); for (let i = 0; i < edge.traces.marks.count; i++) assert.ok(piece(edge.traces.marks, i)[4]! > 0);
  const lake = on('beach', 0.5); lake.go(3, 0.6); assert.equal(lake.traces.marks.count, 0);
});

test('a sweeper cleans the way before it, once, and that gets dirty again', () => {
  const s = on('road', -Infinity, true); s.go(2, 0.5); assert.equal(s.traces.swept.any, false); s.tools.toggle(); s.go(1.5, 0.5); const { swept } = s.traces, { car } = s, at = 1 + 3.5; assert.ok(s.go(0.5, 0.5) > 0.6);
  const front = car.z - 1.846; assert.ok(swept.clean(0.475, front, at + 1)); assert.ok(swept.clean(-0.475, front + 0.5, at + 1)); assert.ok(!swept.clean(0, front - 1.5, at + 1)); assert.ok(!swept.clean(1.6, front, at + 1));
  assert.ok(!swept.clean(0.475, front, at + FADES + 5));
  assert.ok(swept.sweep(car.x, car.z + 1, 0, at + 2) < 0.3);
});

test('swept ground is drawn round who looks, and is still there on coming back', () => {
  const s = new Swept(), drawn = (x: number, z: number) => { const i = Math.floor(x * 4), j = Math.floor(z * 4); return s.near[((((j >> 7) & 7) * SIDE + ((i >> 7) & 7)) * CELLS * CELLS + (j & 127) * CELLS + (i & 127)) * 2 + 1]!; };
  s.centre(10, 10); s.sweep(10, 10, 0, 7); assert.equal(drawn(10.475, 8.15), 7); assert.ok(s.changed.size > 0); s.changed.clear();
  s.centre(10 + 256, 10); assert.equal(drawn(10.475, 8.15), 0); assert.ok(s.changed.size > 0); s.centre(12, 10); assert.equal(drawn(10.475, 8.15), 7);
});

test('ground remembers when it was first swept, until it is dirty again', () => {
  const s = new Swept(), at = ((-8 & 127) * CELLS + 1) * 2, tile = () => { const slot = ((-8 >> 7) & 7) * SIDE; return [...s.near.slice(slot * CELLS * CELLS * 2 + at, slot * CELLS * CELLS * 2 + at + 2)]; };
  s.centre(0, 0); s.sweep(0, 0, 0, 7); assert.deepEqual(tile(), [7, 7]); s.lift(); s.sweep(0, 0, 0, 9); assert.deepEqual(tile(), [7, 9]); s.lift(); s.sweep(0, 0, 0, 12 + FADES); assert.deepEqual(tile(), [12 + FADES, 12 + FADES]);
});

test('the brushes are before the nose whichever way it points, and miss nothing in a fast frame', () => {
  const s = new Swept(); s.sweep(0, 0, Math.PI / 2, 5); assert.ok(s.clean(-1.846, 0.475, 6)); assert.ok(s.clean(-1.846, -0.475, 6)); assert.ok(!s.clean(1.846, 0.475, 6)); s.sweep(-4, 0, Math.PI / 2, 5); for (let x = -1.8; x > -5.8; x -= 0.2) assert.ok(s.clean(x, 0.475, 6));
});
