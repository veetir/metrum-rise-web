// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { puddle } from '../src/world/puddles.ts';

const even = (v: number) => new Uint8Array(16).fill(v * 255), street = { x: 0, z: 0, dx: 0, dz: 1, wide: 7, kerbed: true };

test('water stands in hollows and along kerbs, and only once they have filled', () => {
  const at = (noise: number, x: number, pools: number, kerbed = true) => puddle(even(noise), 2, x, 0, pools, { ...street, kerbed });
  assert.equal(at(0.9, 0, 0), 0); assert.ok(at(0.9, 0, 1) > 0.95); assert.equal(at(0.5, 0, 1), 0);
  assert.ok(at(0.5, 3.45, 1) > 0.5); assert.equal(at(0.5, 3.45, 1, false), 0);
  assert.ok(at(0.75, 0, 0.6) < at(0.75, 0, 1)); assert.equal(at(0.9, 3.6, 1), 0);
});
