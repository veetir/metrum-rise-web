// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { nearby } from '../src/render/stands.ts';
import { squareAt, squaresIn } from '../src/world/plants.ts';

test('moving and jumping across stand boundaries keep exactly the nearby squares, including edits', () => {
  const active = new Set<number>(), source = new Map([[0, new Uint16Array()]]);
  const view = nearby(64, (list, area) => {
    for (const k of squaresIn(area)) { if (list.size) active.add(k); else active.delete(k); }
    return true;
  }, () => {});
  view.settle(source, [-9216, -9216, 9216, 9216], () => 0, () => false);
  for (const x of [0, -32, 0, 64, 7680, -8960, 544, 576, 544]) {
    view.follow(new Vector3(x, 100, -x));
    assert.deepEqual(active, new Set(squaresIn([x - 64, -x - 64, x + 63, -x + 63])));
  }
  assert.equal(view.settle(new Map(), [546, -532, 555, -530], () => 0, () => false), true);
  assert.ok(!active.has(squareAt(548, -531)));
});
