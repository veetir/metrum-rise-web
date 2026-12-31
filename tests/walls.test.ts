// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { first } from '../src/drive/town.ts';
import { LINED, VERTEX, ZONE } from '../src/roads/corners.ts';
import { blocks, partsOf } from '../src/roads/walls.ts';

type P = [number, number, number];
const mesh = (...triangles: { zone: number; up: number; at: [P, P, P] }[]) => {
  const vertices = new Float32Array(triangles.length * 3 * VERTEX);
  triangles.forEach(({ zone, up, at }, t) => at.forEach((p, c) => { const k = (t * 3 + c) * VERTEX; vertices.set(p, k); vertices[k + 4] = up; vertices[k + 10] = zone; }));
  return { vertices, index: Uint32Array.from({ length: triangles.length * 3 }, (_, i) => i) };
};
const wall: [P, P, P] = [[0, 0, 0], [10, 0, 0], [10, 6, 0]], roof: [P, P, P] = [[0, 5, 0], [20, 5, 0], [0, 5, 20]];

test('a tunnel is what is lined, a retaining wall what is concrete and upright', () => {
  const all = mesh({ zone: LINED, up: -1, at: roof }, { zone: ZONE.concrete, up: 0, at: wall }, { zone: ZONE.concrete, up: 1, at: roof }, { zone: ZONE.lawn, up: 0, at: wall });
  assert.deepEqual([...partsOf(all, true)], roof.flat()); assert.deepEqual([...partsOf(all, false)], wall.flat());
});

test('wide ground is in the way under a ceiling and beside a wall, not over them or far off', () => {
  const lined = Float32Array.from(roof.flat()), upright = Float32Array.from(wall.flat());
  assert.ok(blocks(lined, 4, 3, 4, 1)); assert.ok(!blocks(lined, 4, 8, 4, 1)); assert.ok(!blocks(lined, 18, 3, 18, 1)); assert.ok(!blocks(lined, -5, 3, 4, 1));
  assert.ok(blocks(upright, 5, 2, 1, 2)); assert.ok(!blocks(upright, 5, -1, 1, 2)); assert.ok(!blocks(upright, 5, 2, 3, 2)); assert.ok(!blocks(upright, -5, 2, 1, 2)); assert.ok(!blocks(upright, 15, 2, 1, 2));
});

test('a look stops at the first wall in its way, and passes over, under and beside it', () => {
  const faces = new Float32Array([5, -5, 5, 5, 0, 3, 8, -5, 8, 5, 0, 3]), look = (y0: number, y1: number, z = 0) => first(faces, 0, y0, z, 10, y1, z, 1);
  assert.equal(look(1, 1), 0.5); assert.equal(look(4, 4), 1); assert.equal(look(-1, -1), 1); assert.equal(look(1, 1, 6), 1); assert.ok(Math.abs(look(5, 1.5) - 0.8) < 1e-9);
  assert.equal(first(faces, 0, 1, 0, 10, 1, 0, 0.3), 0.3); assert.equal(first(faces, 0, 1, 0, 4, 1, 0, 1), 1);
});
