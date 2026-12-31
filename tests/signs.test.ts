// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { Signs, SIZE } from '../src/ui/signs.ts';

const HOUSE = '25,9,0';
/** Two streets of four and three houses 25 m apart, 100 m from each other, and a lone house. */
function town() {
  const signs = new Signs(), rows: number[] = [], camera = new THREE.PerspectiveCamera(75, 1.6, 0.1, 20000), view = new THREE.Matrix4();
  for (let i = 0; i < 4; i++) rows.push(25 * i, 8, 0, 3, 11, 0); for (let i = 0; i < 3; i++) rows.push(25 * i, 8, 100, 5, 12, 0); rows.push(900, 8, 0, 2, 13, 0); signs.set(rows);
  const look = (height: number, seconds = 0.6) => {
    camera.up.set(0, 0, -1); camera.position.set(40, height, 50.01); camera.lookAt(40, 0, 50); camera.updateMatrixWorld(); signs.look(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements, 1600, 1000);
    for (let i = 0; i < Math.round(seconds / 0.05); i++) { if (i % 4 === 0) signs.group(); signs.step(0.05); }
  };
  return { signs, look, counts: () => [...signs.all.values()].filter(s => s.stays).map(s => s.count).sort((a, b) => a - b) };
}

test('near, each building has its own sign, and a click finds it', () => {
  const { signs, look, counts } = town(); look(150); assert.deepEqual(counts(), [1, 1, 1, 1, 1, 1, 1]); assert.ok([...signs.all.values()].every(s => s.alpha === 1));
  const s = signs.all.get(HOUSE)!; assert.equal(signs.under(s.sx, s.sy - SIZE / 2), s); assert.equal(signs.under(s.sx + 60, s.sy + 60), undefined);
});

test('further off, one for each street with its number, and from far one for both', () => {
  const { signs, look, counts } = town(); look(900); assert.deepEqual(counts(), [1, 3, 4]); const { x, y, z } = signs.all.get(11)!; assert.deepEqual([x, y, z], [37.5, 9, 0]);
  look(5000); assert.ok(['1,7', '8'].includes(counts().join()), counts().join());
});

test('back and forth over the edge where a street splits up, it changes once', () => {
  const { look, counts } = town(); let least = 0, most = Infinity; look(140);
  for (let h = 150; h < 900; h += 10) { look(h, 0.25); if (counts().at(-1)! > 1) { most = h; break; } }
  for (let h = most; h > 100; h -= 10) { look(h, 0.25); if (counts().at(-1) === 1) { least = h; break; } }
  assert.ok(least < most - 20, `apart at ${least} m, together at ${most} m`);
});

test('emptied bins take their signs away, not at once', () => {
  const { signs, look } = town(); look(150); signs.set([]); look(150, 0.1); assert.equal(signs.all.size, 7); look(150, 2); assert.equal(signs.all.size, 0); assert.equal(signs.seen.length, 0);
});
