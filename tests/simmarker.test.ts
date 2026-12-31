// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SimMarker } from '../src/play/simmarker.ts';

const soon = () => new Promise(r => setTimeout(r));
function rig() {
  const asked: unknown[][] = [], orders: unknown[][] = [], sounds: string[] = [], said: string[] = []; let strips = 0, shown = 0, red = false, sized = 0;
  const answer = (more: object = {}) => ({ done: false, bad: false, say: 'Roundabout 36 m', lines: [[[0, 0], [1, 0]]], half: 0.4, lots: [], size: { diameter: 36, min: 25, max: 39, lanes: 1 }, removing: false, ...more });
  const state = { hover: answer(), click: answer({ done: true }) as object };
  const sim = { count: 0, ask: async (...q: unknown[]) => { asked.push(q); return state.hover; }, order: async (...q: unknown[]) => { orders.push(q); return state.click; } };
  const tape = { far: 100, begin: () => { strips = 0; }, strip: () => { strips++; }, end: (bad: boolean) => { shown = strips; red = bad; }, say: (what: string) => { said.push(what); }, clear: () => { shown = 0; } };
  const marker = new SimMarker(sim as never, { seen: '', far: 100, pick: (x: number, z: number) => ({ x, y: 7, z }) } as never, tape as never); marker.deed = s => sounds.push(s); marker.sized = () => { sized++; };
  return { marker, asked, orders, sounds, said, state, answer, get shown() { return shown; }, get red() { return red; }, get sized() { return sized; } };
}

test('a tool that is not in hand asks and orders nothing', async () => {
  const r = rig(); r.marker.move([1, 2]); r.marker.update(); await r.marker.click(); assert.deepEqual([r.asked, r.orders, r.marker.on], [[], [], false]);
});

test('a ring is asked for at the pointer, built by a click, and then left alone until the pointer moves', async () => {
  const r = rig(); r.marker.take('roundabout'); r.marker.move([1, 2]); r.marker.update(); await soon();
  assert.deepEqual(r.asked, [['mark_at', 'roundabout', 1, 7, 2, 1, 0, 0, 0]]); assert.deepEqual([r.shown, r.said.at(-1), r.marker.size.max], [1, 'Roundabout 36 m', 39]);
  r.marker.update(); await soon(); assert.equal(r.asked.length, 1);
  await r.marker.click(); assert.deepEqual([r.orders, r.sounds, r.shown], [[['mark_click', 'roundabout', 1, 7, 2, 1, 0, 0, 0]], ['world.road_place'], 0]);
  r.marker.move([1, 2]); r.marker.update(); await soon(); assert.equal(r.asked.length, 1);
  r.marker.move([3, 2]); r.marker.update(); await soon(); assert.equal(r.asked.length, 2);
});

test('a refusal is red and heard, and keeps being said', async () => {
  const r = rig(); r.marker.take('roundabout'); r.marker.move([1, 2]); r.state.click = r.answer({ bad: true, say: 'No room' });
  await r.marker.click(); assert.deepEqual([r.sounds, r.red, r.said.at(-1), r.shown], [['ui.error'], true, 'No room', 1]);
  r.marker.update(); await soon(); assert.equal(r.asked.length, 1);
});

test('a diameter is chosen within what fits, for its own kind of ring', async () => {
  const r = rig(); r.marker.road = 'avenue'; r.marker.take('roundabout'); r.marker.move([1, 2]); r.marker.update(); await soon(); assert.equal(r.sized, 1);
  r.marker.widen(1); r.marker.widen(1); assert.deepEqual([r.marker.size.diameter, r.sized], [39, 3]); r.marker.update(); await soon();
  assert.deepEqual(r.asked.at(-1), ['mark_at', 'roundabout', 1, 7, 2, 2, 0, 39, 0]);
  r.state.hover = r.answer({ size: { diameter: 18, min: 15, max: 30, lanes: 0 } }); r.marker.change(); r.marker.update(); await soon();
  r.marker.widen(-2); r.marker.update(); await soon(); assert.deepEqual(r.asked.at(-1)!.slice(-3), [15, 39, 0]);
});

test('a crossing sounds of its own, shows what comes next, and has no diameter', async () => {
  const r = rig(); r.marker.take('zebra'); r.marker.move([1, 2]); r.state.click = r.answer({ done: true, say: 'Remove crossing', size: null });
  r.marker.widen(1); assert.equal(r.marker.size.diameter, 36); await r.marker.click(); assert.deepEqual([r.sounds, r.said.at(-1), r.shown], [['world.road_snap'], 'Remove crossing', 1]);
  r.marker.take(undefined); assert.deepEqual([r.shown, r.marker.on], [0, false]);
});
