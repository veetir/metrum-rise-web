// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lookOf, middle, SimRoad, type Told } from '../src/play/simroad.ts';
import { KINDS } from '../src/roads/kinds.ts';

const ROAD: Told = { edge: 7, type: 'builtin:road_2l', name: '2-Lane Road', lanes: [1, 1], width: 7, walk: 2, wide: 11, gravel: false, speed: 40, long: 100, line: [[0, 0], [0, -20], [0, -100]] };
function rig() {
  const asked: unknown[][] = [], orders: unknown[][] = [], sounds: string[] = [], told: unknown[] = []; let strips = 0, red = false; const answers: ((a: unknown) => void)[] = [];
  const sim = { ask: (...q: unknown[]) => { asked.push(q); return new Promise(r => { answers.push(r); }); }, order: async (...q: unknown[]) => { orders.push(q); return state.done; } }, state = { done: { done: true } as object };
  const tape = { begin: () => { strips = 0; }, strip: () => { strips++; }, end: (bad: boolean) => { red = bad; } };
  const road = new SimRoad(sim as never, tape as never, ROAD); road.told = r => told.push(r); road.deed = s => sounds.push(s);
  return { road, asked, orders, sounds, told, answers, state, get strips() { return strips; }, get red() { return red; } };
}

test('a road is one of the menu’s, or drawn from what it has', () => {
  assert.deepEqual(lookOf(ROAD), { kind: 'street', look: KINDS.street, wide: 11, long: 100, speed: 40 });
  const own = lookOf({ ...ROAD, type: null, name: '3-Lane Road', lanes: [2, 1], width: 10.5 }); assert.deepEqual([own.kind, own.look.name, own.look.half, own.look.lanes], [undefined, '3-Lane Road', 5.25, [2, 1]]);
});
test('halfway is measured along the road', () => { assert.deepEqual(middle(ROAD.line), [0, -50]); assert.deepEqual(middle([[0, 0], [10, 0], [10, 30]]), [10, 10]); });
test('a road that runs away from the eye is seen the way it was drawn', () => { const { road } = rig(); assert.deepEqual([road.against(0), road.against(Math.PI)], [false, true]); });

test('trying a kind marks what it takes, unless another was tried since', async () => {
  const r = rig(); assert.equal(r.strips, 1);
  const first = r.road.attempt('avenue'), second = r.road.attempt('country');
  r.answers[1]!({ done: false, cost: 5, gone: 1, lots: [[[0, 0], [1, 0], [1, 1]]] }); await second; assert.deepEqual([r.strips, r.red], [2, true]);
  r.answers[0]!({ done: false, cost: 5, gone: 0, lots: [] }); await first; assert.deepEqual([r.strips, r.red], [2, true]);
  r.road.forget(); assert.deepEqual([r.strips, r.red], [1, false]); assert.deepEqual(r.asked, [['edge_try', 7, 'builtin:road_4l'], ['edge_try', 7, 'builtin:country']]);
});
test('a change is ordered, heard, and the road told of anew', async () => {
  const r = rig(), done = r.road.accept('avenue'); await new Promise(f => setTimeout(f)); r.answers[0]!({ ...ROAD, type: 'builtin:road_4l', wide: 20 });
  assert.equal(await done, undefined); assert.deepEqual([r.orders, r.sounds, r.told.length, r.road.road.wide], [[['edge_change', 7, 'builtin:road_4l']], ['world.road_place'], 1, 20]);
  r.state.done = { done: false, why: 'Too steep' }; assert.equal(await r.road.accept('gravel'), 'Too steep'); assert.equal(r.sounds[1], 'ui.error');
});
test('a road that has gone, or whose number another has now, is no more', async () => {
  const again = async (now: unknown) => { const r = rig(), here = r.road.refresh(); r.answers[0]!(now); return [await here, r.told.length]; };
  assert.deepEqual(await again(null), [false, 0]); assert.deepEqual(await again(ROAD), [true, 0]); assert.deepEqual(await again({ ...ROAD, line: [[50, 0], [50, -100]] }), [false, 0]); assert.deepEqual(await again({ ...ROAD, speed: 60 }), [true, 1]); assert.deepEqual(await again({ ...ROAD, wide: 12 }), [true, 1]);
});
