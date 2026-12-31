// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry, Group, Mesh, Scene } from 'three/webgpu';
import { drawAll } from '../src/render/first.ts';

test('a hidden vehicle draws once behind the loading page and stays hidden', async () => {
  const scene = new Scene(), group = new Group(), car = new Mesh(new BoxGeometry()), empty = new Mesh();
  car.visible = group.visible = empty.visible = false; car.layers.set(3); group.add(car, empty); scene.add(group);
  let frames = 0;
  await drawAll(scene, () => {
    if (group.visible && car.visible && car.layers.isEnabled(0)) frames++;
    assert.ok(!empty.visible || !empty.layers.isEnabled(0));
  }, () => Promise.resolve());
  assert.equal(frames, 1);
  assert.ok(!car.visible && !group.visible && car.frustumCulled && car.layers.mask === 8);
});
