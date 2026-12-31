// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import { cornersOf } from '../src/render/corners.ts';

test('a vehicle uploads each byte of a corner once, including the signed normal', () => {
  const row = new Uint8Array(48);
  new Float32Array(row.buffer, 24).set([1, 2, 3]);
  row.set([129, 127, 0, 0, 0, 0, 255, 255, 11, 12, 13, 14], 36);
  const a = cornersOf(row.buffer, 1, 1);
  assert.equal(Object.values(a).reduce((sum, part) => sum + part.array.byteLength, 0), 24);
  assert.deepEqual([...a.position!.array], [1, 2, 3]);
  assert.equal(a.normal!.getX(0), -1); assert.equal(a.uv!.getY(0), 1);
  assert.deepEqual([...a.ids!.array], [11, 12, 13, 14]);
});
