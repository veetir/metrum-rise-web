// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import { barred, changed, from, standing, stepped, type Arm, type Lengths } from '../src/ui/cards/turns.ts';

const L: Lengths = [20, 300, 10, 60], bare: Arm = { edge: 4, end: true, bearing: 271, name: '2-Lane Road', left: false, right: false, long: null, no_left: null, no_right: 'Too wide' }, has: Arm = { ...bare, right: true, long: 80 };

test('a road is named by where it comes from', () => { assert.deepEqual([0, 44, 91, 181, 271, 337, 338, 359.9].map(from), ['north', 'north-east', 'east', 'south', 'west', 'north-west', 'north', 'north'].map(s => `From ${s}`)); });
test('a road without a pocket starts at the usual length', () => { assert.deepEqual([standing(bare, L).long, standing(has, L).long], [60, 80]); });
test('only what the simulation would do is a change', () => {
  assert.equal(changed(bare, { left: false, right: false, long: 90 }, L), false); assert.equal(changed(bare, { left: true, right: false, long: 60 }, L), true);
  assert.equal(changed(has, { left: false, right: true, long: 80 }, L), false); assert.equal(changed(has, { left: false, right: true, long: 90 }, L), true); assert.equal(changed(has, { left: false, right: false, long: 80 }, L), true);
});
test('lengths go by whole steps and stop at the ends', () => { assert.deepEqual([stepped(60, 1, L), stepped(60, -1, L), stepped(63.4, 1, L), stepped(63.4, -1, L), stepped(300, 1, L), stepped(20, -1, L)], [70, 50, 70, 60, undefined, undefined]); });
test('a pocket that is there can be taken away even where none could be made', () => { assert.deepEqual([barred(bare, 'left'), barred(bare, 'right'), barred(has, 'right')], [undefined, 'Too wide', undefined]); });
