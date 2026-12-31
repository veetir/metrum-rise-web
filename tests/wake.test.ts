// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { response } from '../src/world/wake_filter.ts';

test('no wave of the wake can grow by itself', () => {
  for (let i = 0; i <= 64; i++) for (let j = 0; j <= 64; j++) assert.ok(response(i / 64 * Math.PI, j / 64 * Math.PI) > -0.002, `${i} ${j}`);
});
test('waves of two to five metres run at nearly their speed in deep water, whichever way they go', () => {
  for (const long of [2, 3, 5]) for (const turn of [0, 0.4, 0.785]) {
    // Cells are half a metre.
    const k = 2 * Math.PI / long, speed = Math.sqrt(response(k / 2 * Math.cos(turn), k / 2 * Math.sin(turn)) / k);
    assert.ok(speed > 0.8 && speed < 1.1, `${long} m at ${turn}: ${speed.toFixed(3)} of the real speed`);
  }
});
