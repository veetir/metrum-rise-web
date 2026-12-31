// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three/webgpu';
import { Blocks } from '../src/render/blocks.ts';
import { buildingsOf, groundOf, namesOf, plantsOf, roadsideOf, shapeOf, thingsOf, TILE } from '../src/sim/pieces.ts';

const real = (...all: number[]) => new Uint32Array(Float32Array.from(all).buffer);

test('names lose their packs and things keep their numbers', () => {
  const text = new TextEncoder().encode('fi.base:house_4\nshop\n\nfi.cars:sedan\n\n0 prop.post\n16 fi.base:prop.swing\n'), padded = new Uint8Array(Math.ceil(text.length / 4) * 4).fill(10); padded.set(text);
  const { models, cars, things } = namesOf(new Uint32Array(padded.buffer));
  assert.deepEqual([models, cars, [...things]], [['house_4', 'shop'], ['sedan'], [[0, 'post'], [16, 'swing']]]);
});

test('a thing is read from its transform: place, turn, rise and stretch', () => {
  // Turned a quarter, twice as long, rising 0.5 along itself.
  const [t] = thingsOf(real(0, 0, 1, 10, 0.5, 1, 0, 20, -2, 0, 0, 30, 5, 2, 0, 0));
  assert.deepEqual([t!.number, t!.variant, t!.x, t!.y, t!.z, t!.rise, t!.stretch], [5, 2, 10, 20, 30, 0.5, 2]);
  assert.ok(Math.abs(t!.yaw - Math.PI / 2) < 1e-6);
});

test('a building keeps both halves of its handle, its look and its hours', () => {
  const w = new Uint32Array(11); new Float32Array(w.buffer).set([1, 2, 3, 0.5], 3); w[0] = 7; w[1] = 9; w[2] = 4; w[7] = 3; new Float32Array(w.buffer).set([12, 48], 8); w[10] = 5 << 1 | 1;
  assert.deepEqual(buildingsOf(w), [{ handle: [7, 9], model: 4, x: 1, y: 2, z: 3, yaw: 0.5, look: 3, worked: 12, takes: 48, deserted: true, form: 5 }]);
});

test('a graded square gives its heights, covers and both meshes', () => {
  const side = TILE * 2 + 1, half = (side * side + 1) / 2, at = 2 + half + TILE * TILE / 4, w = new Uint32Array(at + 2 + 18 + 3 + 2);
  new Float32Array(w.buffer).set([80, 0.5]); new Uint16Array(w.buffer, 8, side * side)[side] = 6; new Uint8Array(w.buffer, (2 + half) * 4)[TILE] = 2;
  w[at] = 3; w[at + 1] = 3; new Float32Array(w.buffer)[at + 2 + 6] = 11; w.set([0, 2, 1], at + 20);
  const { fine, taken, bare, dressed } = groundOf(w);
  assert.equal(fine.low + fine.steps[side]! * fine.step, 83); assert.equal(taken[TILE], 2);
  assert.deepEqual([bare.vertices[6], [...bare.index], dressed.index.length], [11, [0, 2, 1], 0]);
});

test('apple trees stand with the things, hedges as pieces a metre long, and nothing outside the square', () => {
  const pinned = 2 | (23 + 1) << 2, w = new Uint32Array(1 + 6 + 4); w[0] = 1; new Float32Array(w.buffer).set([5, 80, 6, 1, 1.5, pinned, 10, 20, 14, 20], 1);
  const { stands, garden } = plantsOf({ x: 0, z: 0, words: w });
  assert.deepEqual(garden.map(g => [g.number, g.x, g.z, g.stretch]), [[-3, 5, 6, -1.5]]);
  assert.ok([...stands.values()].reduce((n, s) => n + (s?.length ?? 0), 0) > 0);
  assert.ok([...plantsOf({ x: 0, z: 0, words: new Uint32Array() }).stands.values()].every(s => s === undefined));
});

test('pieces of a square are joined once they have stopped coming, and moved indices stay with their corners', () => {
  const blocks = new Blocks(new THREE.MeshBasicMaterial(), 3, [['position', 3, 0]], 100), corner = (x: number) => ({ vertices: new Float32Array([x, 0, 0, x + 1, 0, 0, x, 0, 1]), index: new Uint32Array([0, 2, 1]) });
  blocks.follow(0, 0); blocks.put('a', corner(10)); blocks.put('b', corner(20));
  assert.equal(blocks.step(0, 0), false); assert.equal(blocks.whole, false);
  let joined = 0; for (let k = 0; k < 20; k++) { blocks.follow(0, 0); if (blocks.step(0, 0)) joined++; }
  assert.equal(joined, 1); assert.equal(blocks.whole, true);
  const drawn = blocks.group.children.find(o => o.visible) as THREE.Mesh, at = (k: number) => drawn.geometry.getAttribute('position')!.getX(drawn.geometry.index!.getX(k));
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(at).sort((a, b) => a - b), [10, 10, 11, 20, 20, 21]);
  blocks.follow(5000, 0); assert.equal(drawn.visible, false); blocks.follow(0, 0); assert.equal(drawn.visible, true);
});

test('shaped land gives its samples, their heights and what they are', () => {
  const got = shapeOf(Uint32Array.from([3, 4, 2, 1, ...real(80.5, -2), 8, 14])); assert.deepEqual([got.i, got.j, got.wide, got.tall, [...got.heights], [...got.types]], [3, 4, 2, 1, [80.5, -2], [8, 14]]);
});

test('both heads of a building lamp survive without a freestanding prop', () => {
  const bytes = new TextEncoder().encode('mill\n\ncar\n\n1 gate\n\n90 0 6 1 26 1.4\n90 0 6 -1 26 1.4');
  const w = new Uint32Array(Math.ceil(bytes.length / 4)); new Uint8Array(w.buffer).fill(32).set(bytes);
  const { lamps, things } = namesOf(w);
  assert.equal(things.has(90), false);
  assert.deepEqual(lamps.get(90)?.map(h => h.z), [1, -1]);
});

test('a city without buildings still has a car and lamp catalogue', () => {
  const bytes = new TextEncoder().encode('\ncar\n\n1 gate\n\n-1 1 8 0 28 1');
  const w = new Uint32Array(Math.ceil(bytes.length / 4)); new Uint8Array(w.buffer).fill(32).set(bytes);
  const { models, cars, things, lamps } = namesOf(w);
  assert.deepEqual([models, cars, things.get(1), lamps.get(-1)?.length], [[], ['car'], 'gate', 1]);
});

test('a roadside piece separates poles from signs and can clear both', () => {
  const w = new Uint32Array(11);
  w[0] = 1; w.set(real(25, 4, 17, -1, 2, 20, 3, 5, 1, 30), 1);
  const { poles, signs } = roadsideOf(w);
  assert.deepEqual([...poles], [25, 4, 17, -1, 2]);
  assert.deepEqual([...signs], [20, 3, 5, 1, 30]);
  const empty = roadsideOf(new Uint32Array());
  assert.equal(empty.poles.length + empty.signs.length, 0);
});
