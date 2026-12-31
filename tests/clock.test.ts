// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Clock, SPEEDS } from '../src/life/clock.ts';

test('a day at 1x is 1440 seconds, and a new city waits at half past seven', () => {
  const c = new Clock(); assert.equal(c.text, 'Day 1 07:30'); assert.equal(c.pace, 'Paused'); assert.equal(c.step(10), 0); assert.equal(c.text, 'Day 1 07:30');
  c.toggle(); assert.equal(c.pace, '1x'); for (let i = 0; i < 1440 * 4; i++) c.step(0.25); assert.equal(c.text, 'Day 2 07:30');
  c.hour = 0.25; assert.equal(c.text, 'Day 2 00:15', 'the same day'); c.hour = 23.99; assert.equal(c.text, 'Day 2 23:59');
});
test('the speeds are the game\'s, one step at a time, and pausing goes back to 1x', () => {
  const c = new Clock(), seen = [c.speed]; for (let i = 0; i < 9; i++) { c.change(1); seen.push(c.speed); }
  assert.deepEqual([...new Set(seen)], [...SPEEDS]); assert.equal(c.step(0.5), 16); c.change(-1); assert.equal(c.pace, '16x');
  c.toggle(); assert.equal(c.speed, 0); c.change(-1); assert.equal(c.speed, 0); c.toggle(); assert.equal(c.speed, 1);
});
