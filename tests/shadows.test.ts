// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL, covers, facing, halves, LAYERS, LEAST, PX, rests, slid, throws, windowAt, type P3 } from '../src/render/windows.ts';

const sun = (high: number, round: number): P3 => [Math.cos(high) * Math.sin(round), Math.sin(high), Math.cos(high) * Math.cos(round)];
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const suns = [sun(0.06, 0.4), sun(0.5, 2.1), sun(0.9, -1.2)];

test('the sun sees right and up square to itself, up being up', () => {
  for (const way of suns) { const { right, up } = facing(way); for (const [a, b, c] of [[right, right, 1], [up, up, 1], [right, up, 0], [right, way, 0], [up, way, 0]] as const) assert.ok(Math.abs(dot(a, b) - c) < 1e-9); assert.ok(up[1] > 0); }
});

test('the eye rests on the ground ahead, near for a low eye and farther for a high one', () => {
  const flat = () => 90, low = rests([0, 92, 0], [0, 0, -1], flat); assert.deepEqual(low.at, [0, 90, -35]);
  const down = rests([10, 190, 0], [0, -1, 0], flat); assert.deepEqual(down.at, [10, 90, 0]); assert.equal(down.far, 100);
  assert.ok(rests([0, 190, 0], [0, -0.05, -Math.sqrt(1 - 0.0025)], flat).at[2] > -121, 'not off at the skyline');
});

test('layers widen evenly to the whole map, and small changes of height leave them', () => {
  const near = halves(5); assert.equal(near.length, LAYERS); assert.equal(near[0], LEAST); assert.ok(Math.abs(near[LAYERS - 1]! - ALL) < 1e-6);
  const a = halves(150); assert.equal(halves(170, a), a); assert.notEqual(halves(300, a), a); assert.ok(halves(5000)[0]! < halves(5000)[1]!);
});

test('a window holds all the ground round what is looked at and what stands there, until it is drawn again', () => {
  for (const way of suns) for (const half of [48, 150]) {
    const at: P3 = [300, 88, -200], { right, up } = facing(way), w = windowAt(at, half, way);
    for (let a = 0; a < 6.28; a += 0.3) for (const high of [0, 20]) { const p: P3 = [at[0] + Math.cos(a) * half * 0.84, at[1] + high, at[2] + Math.sin(a) * half * 0.84]; assert.ok(Math.abs(dot(p, right) - w.x) < w.wide && Math.abs(dot(p, up) - w.y) < w.tall, `${a} ${high}`); }
    assert.ok(!slid([at[0] + half * 0.1, 88, -200], at, half)); assert.ok(slid([at[0] + half * 0.2, 88, -200], at, half)); assert.ok(slid([900, 88, 0], at, ALL));
  }
});

test('windows move by whole dots, so still shadows keep still', () => {
  for (const way of suns) { const a = windowAt([3, 90, 7], 48, way), b = windowAt([9.137, 90.4, 1.71], 48, way); for (const d of [(a.x - b.x) / (2 * a.wide / PX), (a.y - b.y) / (2 * a.tall / PX)]) assert.ok(Math.abs(d - Math.round(d)) < 1e-6 && d !== 0); }
});

test('what throws a shadow into a window is found however far sunward it stands, and nothing else is', () => {
  for (const way of suns) {
    const at: P3 = [100, 90, 50], into = throws(windowAt(at, 48, way), way), far = 300, { right } = facing(way);
    assert.ok(into(at[0] + way[0] * far, at[1] + way[1] * far, at[2] + way[2] * far, 1)); assert.ok(!into(at[0] + right[0] * 60, 90, at[2] + right[2] * 60, 5)); assert.ok(into(at[0] + right[0] * 60, 90, at[2] + right[2] * 60, 15));
  }
});

test("the patch under the player's vehicle holds all of its shadow", () => {
  for (const way of [...suns, sun(0.17, 3), sun(0.3, -2.2)]) for (const [wide, high, long] of [[1.8, 1.5, 4.7], [2.5, 3.6, 10]] as const) {
    const s = { x: way[0], y: way[1], z: way[2] }, { x, z, w, l } = covers(wide, high, long, s);
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (const up of [0, high]) {
      const px = a * wide / 2 - s.x / s.y * up, pz = b * long / 2 - s.z / s.y * up; assert.ok(Math.abs(px - x) <= w && Math.abs(pz - z) <= l, `${px}, ${pz}`);
    }
  }
});
