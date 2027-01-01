// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import { Pace } from '../src/render/pace.ts';

const run = (pace: Pace, took: number, seconds: number) => { let turns = 0; for (let t = 0; t < seconds; t += 1 / 30) if (pace.told(took, 1 / 30)) turns++; return turns; };

test('a card that is slow for long gets a smaller picture, and the full one once it has time again', () => {
  const pace = new Pace(); run(pace, 35, 5); assert.equal(pace.share, 0.8); run(pace, 17, 5); assert.equal(pace.share, 0.8); run(pace, 17, 80); assert.equal(pace.share, 1);
});
test('one slow frame, and a card in between, change nothing', () => { const pace = new Pace(); assert.equal(run(pace, 40, 0.1) + run(pace, 20, 60), 0); });
test('a phone slow even at the smaller picture shows every other one, and all of them once it has had time for long', () => {
  const pace = new Pace(); run(pace, 35, 0.9); assert.deepEqual([pace.share, pace.half], [0.8, false]); run(pace, 45, 1); assert.equal(pace.half, true);
  run(pace, 15, 20); assert.equal(pace.half, true); run(pace, 15, 15); assert.deepEqual([pace.share, pace.half], [0.8, false]);
});
