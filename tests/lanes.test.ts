// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import { idOf, isOpen, middle, offered, under, type Lane, type Lanes } from '../src/play/lanes.ts';
import { rows, stranded, type Arm } from '../src/ui/cards/turns.ts';

const lane = (edge: number, comes: boolean, x: number, z: number, way: [number, number]): Lane => ({ edge, lane: comes ? 0 : -1, in: comes, at: [x, z, 5], way, stuck: false });
const west = lane(1, true, -8, 2, [1, 0]), back = lane(1, false, -8, -2, [-1, 0]), east = lane(2, false, 8, 2, [1, 0]), all: Lanes = { lanes: [west, back, east], turns: [{ from: [1, 0], to: [2, -1], line: [[-8, 2, 5], [8, 2, 5]] }] };
const flat = (at: readonly [number, number, number?]) => [at[0] * 10, at[1] * 10] as const;

test('arrows lie outside the junction, whichever way they point', () => { assert.deepEqual([middle(west), middle(back), middle(east)].map(p => p[0] < -8 || p[0] > 8), [true, true, true]); assert.equal(middle(west)[2], 5); });
test('a lane that goes out is offered only to a chosen one', () => { assert.deepEqual(offered(all, undefined), [west]); assert.deepEqual(offered(all, idOf(west)), [west, back, east]); });
test('the nearest lane within reach is meant', () => {
  const [x, z] = middle(west); assert.equal(under(all.lanes, flat, x * 10, z * 10 - 15, 30), west); assert.equal(under(all.lanes, flat, x * 10, z * 10 - 25, 30), back);
  assert.equal(under(all.lanes, flat, 0, 0, 30), undefined); assert.equal(under(all.lanes, () => undefined, x * 10, z * 10, 30), undefined); assert.equal(under(all.lanes, flat, NaN, NaN, 0), undefined);
});
test('a turn is open between two lanes, not two roads', () => { assert.equal(isOpen(all, [1, 0], [2, -1]), true); assert.equal(isOpen(all, [1, 0], [2, -2]), false); assert.equal(isOpen(all, [2, -1], [1, 0]), false); });
test('a road that only leaves the junction still has its crossing', () => {
  const arm: Arm = { edge: 1, end: true, bearing: 270, name: 'Street', left: false, right: false, long: null, no_left: null, no_right: null }, c = (edge: number, bearing: number) => ({ edge, bearing, name: 'One-way', on: true });
  const all = rows([arm], [c(1, 270), c(2, 90)]); assert.deepEqual(all.map(r => [r.bearing, Boolean(r.arm), r.crossing?.edge]), [[90, false, 2], [270, true, 1]]);
});
test('lanes without a turn are counted', () => { assert.deepEqual([0, 1, 3].map(stranded), [undefined, '1 lane has no turn', '3 lanes have no turn']); });
