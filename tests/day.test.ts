// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { lightAt, sunAt, type Air } from '../src/world/day.ts';

const air = JSON.parse(readFileSync(new URL('../public/sky/air.json', import.meta.url), 'utf8')) as Air;

test('the sun rises in the north-east, stands south at noon and sets in the north-west', () => {
  const [, up, south] = sunAt(12), morning = sunAt(4), evening = sunAt(20);
  assert.ok(Math.abs(Math.asin(up) * 180 / Math.PI - 51.44) < 0.1); assert.ok(south > 0);
  assert.ok(morning[0] > 0 && morning[2] < 0); assert.ok(evening[0] < 0 && evening[2] < 0);
  assert.ok(sunAt(0)[1] < 0);
});

test('light changes smoothly through the whole day and across midnight', () => {
  const step = 1 / 60; let last = lightAt(24 - step, air);
  for (let h = 0; h < 24; h += step) {
    const now = lightAt(h, air);
    for (const k of ['key', 'fill', 'gain', 'twilight', 'cloudShade', 'cloudLit', 'sun', 'moon'] as const) for (const c of [0, 1, 2] as const) {
      const a = last[k][c], b = now[k][c];
      assert.ok(Number.isFinite(b) && (k === 'sun' || k === 'moon' || b >= 0), `${k} at ${h}`);
      assert.ok(Math.abs(a - b) < 0.02 + Math.max(Math.abs(a), Math.abs(b)) * 0.06, `${k} jumps at ${h}: ${a} to ${b}`);
    }
    last = now;
  }
});

test('the evening sun is redder and weaker than at noon', () => {
  const noon = lightAt(12, air), evening = lightAt(20.8, air);
  assert.ok(evening.key[2] / evening.key[0] < 0.5 * noon.key[2] / noon.key[0]); assert.ok(evening.key[1] < noon.key[1]);
  assert.equal(lightAt(0, air).key[0], 0);
});
