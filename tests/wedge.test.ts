// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { Wedge } from '../src/render/wedge.ts';

const camera = new THREE.PerspectiveCamera(50, 2, 0.5, 9000), wedge = new Wedge();
const look = (yaw: number, pitch: number) => { camera.position.set(300, 90, -500); camera.rotation.set(pitch, yaw, 0, 'YXZ'); camera.updateMatrixWorld(); camera.updateProjectionMatrix(); return wedge.of(camera); };
test('whatever the camera sees lies in the wedge, and so does the same mirrored in a lake', () => {
  const p = new THREE.Vector3(); let n = 0, seed = 5; const some = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (const pitch of [0, -0.3, -0.9, -1.5, 0.3]) for (let yaw = 0; yaw < 6.3; yaw += 0.7) {
    look(yaw, pitch);
    for (let k = 0; k < 400; k++) { p.set(some() * 2 - 1, some() * 2 - 1, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(20 + some() * 3000).add(camera.position); n++; assert.ok(wedge.meets(p.x, p.z, 0.01), `${yaw} ${pitch}`); }
  }
  assert.equal(n, 5 * 9 * 400);
});
test('a square behind or beside is left out, and one that reaches into the view is not', () => {
  look(0, -0.2); assert.equal(wedge.meets(300, -400, 50), false); assert.equal(wedge.meets(900, -600, 50), false); assert.equal(wedge.meets(300, -900, 50), true); assert.equal(wedge.meets(900, -600, 600), true); assert.equal(wedge.meets(300, -500, 1), true);
});
test('straight down it leaves out nothing', () => { look(1, -Math.PI / 2); assert.equal(wedge.meets(-4000, 4000, 1), true); });
