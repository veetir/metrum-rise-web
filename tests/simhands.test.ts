// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SimLand } from '../src/play/simland.ts';
import { SimPlanter } from '../src/play/simplanter.ts';
import { SimPlacer } from '../src/play/simplacer.ts';
import { SimZoner } from '../src/play/simzoner.ts';
import { between, plotsOf } from '../src/sim/plots.ts';
import { PAGES, stock } from '../src/ui/catalogue.ts';

const soon = () => new Promise(r => setTimeout(r));
Object.assign(globalThis, { innerWidth: 100, innerHeight: 100 });
const view = { seen: '', pick: (x: number, z: number) => ({ x, z }) };

test('plots and kerb lines are read as they are packed', () => {
  const f = (m: number) => new Uint32Array(new Float32Array([m]).buffer)[0]!;
  const read = plotsOf(Uint32Array.from([1, 0, 7, 3, f(1), f(2), f(3), f(4), f(5), f(6.5), 5, 0, 2, f(0), f(-1), f(8), f(9)]));
  assert.deepEqual(read, { parcels: [{ look: 0, use: 7, points: [[1, 2], [3, 4], [5, 6.5]] }], lines: [{ look: 5, use: 0, points: [[0, -1], [8, 9]] }] });
  assert.deepEqual(plotsOf(new Uint32Array(0)), { parcels: [], lines: [] });
});

test('a dash is the part of a line between two places, round its corners', () => {
  const line = [[0, 0], [10, 0], [10, 10]] as const;
  assert.deepEqual(between(line, 2, 6), [[2, 0], [6, 0]]);
  assert.deepEqual(between(line, 8, 13), [[8, 0], [10, 0], [10, 3]]);
  assert.deepEqual(between(line, 10, 20), [[10, 0], [10, 10]]);
});

test('a drag is written where it is let go, and its plots stay until the city has them', async () => {
  const asked: unknown[][] = [], tried: unknown[] = [], sounds: string[] = [], said: (string | undefined)[] = []; let settled = false, answer: unknown = { written: true, click: false, reason: null, say: '', parcels: 4 };
  const would = { drag: true, good: true, say: '4 lots', lines: [], cut: 3, chunks: [[0, 1, [0]]] };
  const sim = { count: 0, ask: (...q: unknown[]) => { asked.push(q); return Promise.resolve(q[0] === 'zone_stop' ? null : would); }, order: (...q: unknown[]) => { asked.push(q); return Promise.resolve(answer); } };
  const zoned = { attempt: (chunks: unknown) => { tried.push(chunks); }, hold: () => {}, show: () => {} }, tape = { say: (what: string) => { said.push(what); } };
  const hand = new SimZoner(sim as never, view as never, tape as never, zoned as never, () => settled); hand.deed = s => sounds.push(s);
  hand.take('industrial'); hand.move([5, 6]); hand.press(); await soon();
  assert.deepEqual(asked, [['zone_press', false, 7, 5, 6, 0]]); assert.deepEqual(tried, [would.chunks]);
  hand.move([9, 6]); hand.update(); await soon(); assert.deepEqual(asked.at(-1), ['zone_at', false, 7, 9, 6, 3]);
  hand.release(); await soon(); assert.deepEqual([asked.at(-1), sounds, tried.at(-1)], [['zone_release', 9, 6], ['world.zone_paint'], would.chunks]);
  const before = asked.length; hand.update(); assert.equal(asked.length, before); settled = true; hand.update(); await soon();
  assert.equal(tried.at(-2), null); assert.deepEqual(asked.at(-1), ['zone_at', false, 7, 9, 6, 0]);
  // A refusal is said, and nothing of it stays.
  answer = { written: false, click: true, reason: 'x', say: 'No road here', parcels: 0 }; hand.press(); await soon(); hand.release(); await soon();
  assert.deepEqual([said.at(-1), sounds.at(-1), tried.at(-1)], ['No road here', 'ui.error', null]);
  hand.press(); assert.equal(hand.cancel(), true); assert.equal(hand.cancel(), false); assert.deepEqual(asked.at(-1), ['zone_stop']);
});

test('a building is shown where the city would put it, and a click orders it there', async () => {
  const orders: unknown[][] = [], shown: unknown[] = [], said: string[] = [], sounds: string[] = []; let red = false, would: object = { good: true, why: null, price: 12500, x: 3, y: 80, z: 4, yaw: 1, takes: 1, lots: [], notes: ['no workers'] }, answer: object = { placed: true, why: null };
  const sim = { count: 0, ask: () => Promise.resolve(would), order: (...q: unknown[]) => { orders.push(q); return Promise.resolve(answer); } };
  const tape = { far: 100, begin: () => {}, strip: () => {}, end: (bad: boolean) => { red = bad; }, say: (what: string) => { said.push(what); }, clear: () => {} };
  const hand = new SimPlacer(sim as never, view as never, tape as never); hand.show = b => shown.push(b && [b.type, b.x, b.z, b.level]); hand.deed = s => sounds.push(s);
  hand.type = 'building.parking.small_lot'; hand.move([5, 6]); hand.update(); await soon();
  assert.deepEqual([shown.at(-1), said.at(-1), red], [['small_lot', 3, 4, 80], '$12,500\nDemolishes 1 building\nNo workers', false]);
  hand.click(); await soon(); assert.deepEqual([orders, sounds, shown.at(-1)], [[['building_place', 'building.parking.small_lot', 5, 6]], ['world.building_place'], undefined]);
  // Nothing is said of a second one until the pointer leaves the first.
  const words = said.length; hand.update(); await soon(); assert.equal(said.length, words);
  would = { good: false, why: 'no nearby road', price: 1 }; hand.move([9, 6]); hand.update(); await soon(); assert.deepEqual([said.at(-1), red, shown.at(-1)], ['No nearby road', true, undefined]);
  answer = { placed: false, why: 'no nearby road' }; hand.click(); await soon(); assert.deepEqual([said.at(-1), sounds.at(-1)], ['No nearby road', 'ui.error']);
});

test('the menu lists what the simulation can place, by class in the game’s order', () => {
  const one = (id: string, kind: string) => ({ id, name: id, class: kind, wide: 2, deep: 3, price: 15000, icon: null, pictured: false });
  stock([one('building.parking.small_lot', 'parking'), one('building.service.church_1', 'cemetery'), one('building.power.power_plant_1', 'power'), one('building.power.unknown', 'power')]);
  assert.deepEqual(PAGES.buildings.lists.map(l => [l.id, l.groups[0]!.items.length]), [['all', 3], ['power', 1], ['parking', 1], ['cemetery', 1]]);
  assert.deepEqual([PAGES.buildings.lists[1]!.groups[0]!.items[0]!.size, PAGES.buildings.lists[1]!.groups[0]!.items[0]!.price], ['20 × 30 m', '$15,000']);
});

/** A simulation that answers by the name of what it is asked, and keeps what it was ordered. */
const answers = (by: Record<string, unknown>) => { const orders: unknown[][] = [], put = (keep: boolean) => (...q: unknown[]) => { if (keep) orders.push(q); return Promise.resolve(by[q[0] as string]); }; return { count: 0, orders, ask: put(false), order: put(true) }; };

test('a stroke gives the seconds of the hand, one piece of work at a time', async () => {
  const met = { level: 80, moved: 1.5, seen: 4 }, sim = answers({ land_at: { ...met, moved: 0, kept: { at: [-1, 2], side: 2, samples: '1203' } }, land_work: met, land_release: { changed: true, why: null } });
  const hand = new SimLand(sim as never, { header: { samples: 4 } } as never); hand.aim(1, 2, 30, false); await soon(); assert.equal(hand.yard(), 80);
  // The window goes over the edge of the map, and what is out there is left out.
  assert.deepEqual([...hand.kept()], [0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0]);
  hand.press({ shape: 'flatten', radius: 30, strength: 1, x: 1, z: 2, level: 80 }, true); hand.work(1, 2, 0.1); hand.work(2, 2, 0.1); hand.work(3, 2, 0.2); await soon();
  assert.deepEqual(sim.orders.slice(0, 2), [['land_press', 1, 2, 30, 2, 1, true], ['land_work', 1, 2, 30, 0.1, 4]]); assert.equal(hand.moved(), 1.5);
  assert.equal(await hand.release(), undefined); const { 3: spent } = sim.orders.at(-2)!.slice(1); assert.ok(Math.abs(Number(spent) - 0.3) < 1e-9); assert.deepEqual(sim.orders.at(-1), ['land_release']);
  assert.equal(await hand.release(), undefined); assert.equal(sim.orders.length, 4);
});

test('a plant is shown where it would stand and set by a click, or says why it cannot', async () => {
  Object.assign(globalThis, { innerWidth: 100, innerHeight: 100 });
  const by: Record<string, unknown> = { plant_at: { plant: [5, 0, 6, 0, 1, 1 | 3 << 2], why: null }, plant_set: true, plant_sow: 3, plant_clear: 0, hedge_end: [4, 6], hedge_at: [[5, 0, 6, 0, 1, 2 | 13 << 2]], hedge_lay: 1, type_paint: { changed: 0, why: 3 } }, sim = answers(by);
  let shown = 0; const said: string[] = [], sounds: string[] = [], tape = { say: (what: string) => { said.push(what); }, clear: () => {} }, mark = { show: () => {}, hide: () => {} };
  const hand = new SimPlanter(sim as never, { half: 1000 } as never, view as never, mark as never, tape as never, { style: {} } as never); hand.show = plants => { shown = plants.length; }; hand.deed = s => sounds.push(s);
  hand.take({ preset: 'pine' }); hand.widen(-20); assert.ok(hand.ones); hand.move([5, 6]); hand.step(0.1); await soon(); assert.equal(shown, 1);
  hand.press(); await soon(); assert.deepEqual([sim.orders, sounds, shown], [[['plant_set', 5, 6, 4, 1]], ['world.tree_plant'], 0]);
  by.plant_at = { why: 7 }; hand.move([6, 6]); hand.step(0.1); await soon(); hand.step(0.1); assert.deepEqual([shown, said.at(-1)], [0, 'Too close to another plant']);
  // A brush touches again once it has gone half its width; one press is one step back.
  hand.widen(20); hand.press(); hand.step(0.01); await soon(); hand.move([400, 6]); hand.step(0.01); await soon(); hand.release(); const [a, b] = sim.orders.slice(1); assert.deepEqual([a![0], b![0], a![5]], ['plant_sow', 'plant_sow', b![5]]);
  hand.take({ line: 'hedge' } as never); hand.step(0.1); await soon(); hand.press(); hand.move([9, 6]); hand.step(0.1); await soon(); assert.equal(shown, 1); hand.release(); await soon(); assert.deepEqual(sim.orders.at(-1)!.slice(0, 6), ['hedge_lay', 4, 6, 9, 6, 17]); assert.notEqual(sim.orders.at(-1)![6], a![5]);
  hand.take({ paint: { type: 8 } } as never); hand.press(); hand.step(0.1); await soon(); hand.step(0.1); assert.equal(said.at(-1), 'Water stays water'); hand.release(); assert.deepEqual(sim.orders.at(-1), ['type_rest']);
});
