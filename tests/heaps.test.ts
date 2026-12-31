// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heaps, HEAPS_PX as N } from '../src/render/heaps.ts';

test('clouds leave most of the sky open and come again without a seam', () => {
  const top = heaps(), at = (x: number, z: number) => top[(z & (N - 1)) * N + (x & (N - 1))]!;
  let covered = 0, seam = 0, inside = 0;
  for (const v of top) if (v > 0.15) covered++;
  for (let i = 0; i < N; i++) { seam += Math.abs(at(N - 1, i) - at(N, i)) + Math.abs(at(i, N - 1) - at(i, N)); inside += Math.abs(at(N / 2 - 1, i) - at(N / 2, i)) + Math.abs(at(i, N / 2 - 1) - at(i, N / 2)); }
  assert.ok(covered / top.length > 0.1 && covered / top.length < 0.45, `${covered / top.length} of the sky is covered`);
  assert.ok(seam < inside * 3 + 1, `the seam jumps ${seam}, the middle ${inside}`);
});
