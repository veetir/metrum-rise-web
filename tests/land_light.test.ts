// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { edgesOf, MOST } from '../src/render/land_light.ts';

test('every outline closes on itself, and the box holds them all', () => {
  const { edges, box } = edgesOf([[[0, 0], [10, 0], [10, 5]], [[20, -3], [30, -3], [30, 8]]]);
  assert.deepEqual(edges, [[0, 0, 10, 0], [10, 0, 10, 5], [10, 5, 0, 0], [20, -3, 30, -3], [30, -3, 30, 8], [30, 8, 20, -3]]); assert.deepEqual(box, [0, -3, 30, 8]);
});
test('a field with more corners than there is room for skips some and still closes', () => {
  const round = Array.from({ length: 500 }, (_, i): [number, number] => [Math.cos(i / 80), Math.sin(i / 80)]), { edges } = edgesOf([round, round]);
  assert.ok(edges.length > MOST / 2 && edges.length <= MOST); assert.deepEqual(edges[0]!.slice(0, 2), round[0]); assert.deepEqual(edges[edges.length / 2 - 1]!.slice(2), round[0]);
});
test('no land, no light', () => { assert.equal(edgesOf([]).edges.length, 0); });
