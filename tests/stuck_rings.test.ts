// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { InstancedBufferGeometry } from 'three/webgpu';
import { StuckRings } from '../src/render/stuck_rings.ts';

const seen = (rings: StuckRings) => { const g = rings.mesh.geometry as InstancedBufferGeometry, place = g.getAttribute('place'), look = g.getAttribute('look'); return rings.mesh.visible ? Array.from({ length: g.instanceCount }, (_, i) => [place.getX(i), place.getY(i), place.getZ(i), look.getX(i) > look.getZ(i) ? 'red' : 'blue']) : []; };

test('a red ring stands where traffic is stuck and a blue one where people are, until it is over', () => {
  const rings = new StuckRings(c => c); assert.deepEqual(seen(rings), []);
  rings.show([[1, 2, 3]], [[4, 5, 6], [7, 8, 9]]); assert.deepEqual(seen(rings), [[1, 2, 3, 'red'], [4, 5, 6, 'blue'], [7, 8, 9, 'blue']]);
  rings.show([], [[4, 5, 6]]); assert.deepEqual(seen(rings), [[4, 5, 6, 'blue']]); rings.show([], []); assert.deepEqual(seen(rings), []);
});
test('more places than there was room for all get theirs', () => { const rings = new StuckRings(c => c), many = Array.from({ length: 40 }, (_, i) => [i, 0, 0] as const); rings.show(many, []); assert.deepEqual(seen(rings).map(r => r[0]), many.map(p => p[0])); });
test('a ring is 14 m wide each way and a metre over the ground', () => { const at = new StuckRings(c => c).mesh.geometry.getAttribute('position'); assert.equal(at.count, 64); for (let i = 0; i < at.count; i++) { assert.ok(Math.abs(Math.hypot(at.getX(i), at.getZ(i)) - 14) < 1e-4); assert.equal(at.getY(i), 1); } });
