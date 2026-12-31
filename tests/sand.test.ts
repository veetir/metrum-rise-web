// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SiteSand, type Mouth } from '../src/drive/sand.ts';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
/** A site whose gate looks along +x. */
const gate = (x: number, z: number, share: number): Mouth => ({ x, z, outX: 1, outZ: 0, share });

test('sand grows with the work, lies along the street before the gate, and is gone a day after', () => {
  let sites = [gate(10, 20, 0.35)]; const s = new SiteSand(() => sites); s.follow(1, 0, 0, 5); near(s.at(11, 20), 0.5); assert.equal(s.at(6, 20), 0); assert.equal(s.at(11, 43), 0); assert.equal(s.at(20, 20), 0); assert.ok(s.at(11, 30) > 0.2 && s.at(11, 30) < 0.5);
  assert.ok(!s.follow(0.1, 0, 0, 5)); sites = [gate(10, 20, 0.9)]; assert.ok(s.follow(1, 0, 0, 6)); near(s.at(11, 20), 1);
  sites = []; s.follow(1, 0, 0, 7); near(s.at(11, 20), 1); s.follow(1, 0, 0, 7.5); near(s.at(11, 20), 0.5); s.follow(1, 0, 0, 8.1); assert.equal(s.at(11, 20), 0); assert.equal(s.rows[3], 0);
});
test('the four nearest are shown, and one that is far off is not taken for finished', () => {
  const sites = [100, 20, 300, 60, 200].map(x => gate(x, 0, 1)), s = new SiteSand(() => sites); s.follow(1, 0, 0, 1); assert.deepEqual([0, 4, 8, 12].map(i => s.rows[i]), [20, 60, 100, 200]); near(s.rows[2]!, Math.PI / 2);
  s.follow(1, -350, 0, 1.2); s.follow(1, -350, 0, 3); s.follow(1, 0, 0, 3); near(s.at(101, 0), 1);
});
