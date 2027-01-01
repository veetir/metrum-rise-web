// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clothOf, opening } from '../src/life/umbrella.ts';

test('umbrellas open in a drizzle at different times and 72 percent carry one', () => {
  const colours = new Set<number>(); let count = 0;
  for (let i = 0; i < 65536; i++) {
    const look = i / 65536; assert.equal(opening(look, 0), 0);
    if (opening(look, 1)) { count++; colours.add(clothOf(look)); }
  }
  assert.ok(Math.abs(count / 65536 - 0.72) < 0.001); assert.equal(colours.size, 10);
  assert.ok(Math.abs(opening(0, 0.035) - 0.5) < 1e-6);
  assert.equal(opening(0.1 / 1512, 0.035), 0); assert.equal(opening(0.1 / 1512, 0.13), 1);
});
