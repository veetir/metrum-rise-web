// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { band, filled, SimBuilder } from '../src/play/simbuild.ts';
import { Newest } from '../src/sim/newest.ts';

const soon = () => new Promise(r => setTimeout(r));

test('one question is on its way at a time, and only the newest waits', async () => {
  const asked: number[] = [], told: number[] = [], answers: ((a: number) => void)[] = [];
  const newest = new Newest<number, number>(q => { asked.push(q); return new Promise(r => answers.push(r)); }, a => told.push(a));
  for (const q of [1, 2, 3]) newest.ask(q);
  assert.deepEqual(asked, [1]); answers[0]!(10); await soon();
  assert.deepEqual([asked, told], [[1, 3], [10]]);
  newest.forget(); answers[1]!(30); await soon(); assert.deepEqual(told, [10]);
  newest.ask(4); answers[2]!(40); await soon(); assert.deepEqual(told, [10, 40]);
});

test('a road is a band of its width, an outline is filled whole', () => {
  assert.deepEqual(band([[0, 0], [10, 0]], 3), [[[0, -3], [0, 3]], [[10, -3], [10, 3]]]);
  const area = (sides: (readonly [number, number])[][]) => { let sum = 0; for (let i = 1; i < sides.length; i++) for (const [a, b, c] of [[sides[i - 1]![0]!, sides[i - 1]![1]!, sides[i]![0]!], [sides[i - 1]![1]!, sides[i]![0]!, sides[i]![1]!]] as const) sum += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; return sum; };
  for (const n of [3, 4, 5, 6, 12]) { const round = Array.from({ length: n }, (_, i): [number, number] => [Math.cos(i / n * 2 * Math.PI), Math.sin(i / n * 2 * Math.PI)]); assert.ok(Math.abs(area(filled(round)) - n / 2 * Math.sin(2 * Math.PI / n)) < 1e-9, `${n} corners`); }
});

test('a click orders what is under the pointer, and a refusal is said until the pointer moves', async () => {
  const orders: unknown[][] = [], said: string[] = [], sounds: string[] = []; let strips = 0, drawn = 0, hover: ((a: unknown) => void) | undefined, answer: unknown;
  const sim = { count: 0, ask: () => new Promise(r => { hover = r; }), order: async (...q: unknown[]) => { orders.push(q); return answer; } };
  const tape = { begin: () => { strips = 0; }, strip: () => { strips++; }, end: () => { drawn = strips; }, say: (what: string) => { said.push(what); }, clear: () => { drawn = 0; } };
  const builder = new SimBuilder(sim as never, { seen: '', pick: (x: number, z: number) => ({ x, z }) } as never, tape as never); builder.deed = s => sounds.push(s);
  builder.removing = true; builder.begin(); builder.move([5, 6]); builder.update();
  hover!({ kind: 'building', points: [[0, 0], [1, 0], [1, 1], [0, 1]], width_m: 0, label: 'Shop', demolish_count: 2, lots: [[[0, 0], [2, 0], [2, 2]]] }); await soon();
  assert.equal(drawn, 2); assert.equal(said.at(-1), 'Shop  demolishes 2 buildings');
  // An answer that was on its way when the click came marks nothing.
  builder.change(); builder.update(); answer = { kind: 'building', deleted: true }; builder.press(); assert.deepEqual(orders, []); builder.release(); await soon();
  hover!({ kind: 'building', points: [[0, 0], [1, 0], [1, 1]], label: '', demolish_count: 0, lots: [] }); await soon();
  assert.deepEqual([orders, sounds, drawn], [[['bulldoze_at', 5, 6]], ['world.bulldoze'], 0]);
  answer = { done: false, why: 'Nothing to undo' }; await builder.undo(); assert.equal(said.at(-1), 'Nothing to undo');
  builder.update(); hover!(null); await soon(); assert.equal(said.at(-1), 'Nothing to undo');
  builder.move([7, 6]); builder.update(); hover!(null); await soon(); assert.equal(said.at(-1), '');
});

test('the line follows the hand before any answer, and a road goes on from where it was put', async () => {
  const orders: unknown[][] = [], told: unknown[][] = [], sounds: string[] = [], said: (string | undefined)[] = []; let strips: (readonly (readonly [number, number])[])[][] = [], shown = 0, red = false, near: ((a: unknown) => void) | undefined, answer: unknown;
  const sim = { count: 0, ask: (...q: unknown[]) => q[0] === 'road_at' ? new Promise(r => { near = r; }) : (told.push(q), Promise.resolve(null)), order: async (...q: unknown[]) => { orders.push(q); return answer; } };
  const tape = { begin: () => { strips = []; }, strip: (s: never) => { strips.push(s); }, end: (bad: boolean) => { shown = strips.length; red = bad; }, say: (what: string) => { said.push(what); }, clear: () => { shown = 0; } };
  const view = { seen: '', far: 100, pick: (x: number, z: number) => ({ x, z }), ray: (x: number, z: number) => [[x, 9, z], [0, -1, 0]] };
  const road = (more: object) => ({ built: false, placed: 0, editing: false, cursor: null, stroke: [], half: 5, lines: [], ends: [], dots: [], bad: false, say: '', lots: [], ...more }), end = () => { const last = strips[0]!.at(-1)!; return [(last[0]![0] + last[1]![0]) / 2, (last[0]![1] + last[1]![1]) / 2]; };
  const builder = new SimBuilder(sim as never, view as never, tape as never); builder.deed = s => sounds.push(s);
  builder.begin(); assert.deepEqual(told, [['road_draw', 'builtin:road_2l', 'straight', true, true, 0, 0, false, false]]);
  builder.move([0, 0]); builder.update(); near!(road({ cursor: [0, 0] })); await soon(); assert.equal(shown, 1);
  answer = road({ placed: 1, cursor: [0, 0], dots: [[0, 0]] }); builder.press(); await soon(); assert.deepEqual(orders, [['road_press', 0, 9, 0, 0, -1, 0, false, false]]);
  // Far from the last answer: a band from the start to the hand, in this very frame.
  builder.move([50, 0]); builder.update(); assert.equal(shown, 2); assert.deepEqual(end(), [50, 0]);
  near!(road({ placed: 1, cursor: [48, 0], stroke: [[0, 0], [48, 0]], bad: true, say: 'Road too short · 5 m' })); await soon();
  assert.deepEqual(end(), [48, 0]); assert.deepEqual([red, said.at(-1)], [true, 'Road too short, 5 m']);
  builder.move([90, 0]); builder.update(); assert.deepEqual([end(), red, said.at(-1)], [[90, 0], false, '']);
  answer = road({ built: true, cursor: [90, 0] }); builder.press(); await soon(); assert.deepEqual(sounds, ['world.road_place']); assert.equal(builder.cancel(), false);
  answer = road({ placed: 1, cursor: [90, 0] }); builder.press(); await soon(); assert.equal(builder.cancel(), true); assert.deepEqual([told.at(-1), shown], [['road_stop'], 0]);
});

test('an end is raised a step at a time, and what stands off the ground is shown where it is', async () => {
  const told: unknown[][] = []; let strips: (readonly (readonly (readonly number[])[])[])[] = [], answer: unknown;
  const sim = { count: 0, ask: (...q: unknown[]) => { told.push(q); return Promise.resolve(answer); }, order: () => assert.fail('raising an end builds nothing') };
  const tape = { begin: () => { strips = []; }, strip: (s: never) => { strips.push(s); }, end: () => {}, say: () => {}, clear: () => {} };
  const builder = new SimBuilder(sim as never, { seen: '', far: 100, yaw: 0, pick: (x: number, z: number) => ({ x, z }), ray: (x: number, z: number) => [[x, 9, z], [0, -1, 0]] } as never, tape as never);
  builder.lift(1); assert.deepEqual(told, []);
  builder.begin(); told.length = 0; builder.move([9, 0]);
  answer = { built: false, placed: 1, editing: false, cursor: [9, 0], stroke: [[0, 0, 2], [9, 0, 8]], half: 5, lines: [], ends: [[[9, 0, 1], [9, 0, 8]]], dots: [[0, 0]], bad: false, say: '', lots: [] };
  builder.lift(2); await soon(); assert.deepEqual(told, [['road_raise', 9, 9, 0, 0, -1, 0, false, false], ['road_raise', 9, 9, 0, 0, -1, 0, false, false]]);
  assert.deepEqual(strips[0]!.map(side => side.map(at => at[2])), [[2, 2], [4, 4], [6, 6], [8, 8]]);
  assert.ok(strips.some(s => s.length === 2 && s[0]!.every(at => at[2] === 1) && s[1]!.every(at => at[2] === 8)));
  builder.lift(-1); await soon(); assert.equal(told.at(-1)![0], 'road_lower');
});

test('a point of a road under way is dragged: held by the press, let go by the release, with no line drawn ahead of the answer', async () => {
  const orders: unknown[][] = [], asked: unknown[][] = []; let strips = 0, shown = 0;
  const road = { built: false, placed: 2, editing: true, cursor: [40, 0], stroke: [[0, 0], [40, 0]], half: 5, lines: [], ends: [], dots: [[0, 0], [40, 0]], bad: false, say: '', lots: [] };
  const sim = { count: 0, ask: async (...q: unknown[]) => { asked.push(q); return road; }, order: async (...q: unknown[]) => { orders.push(q); return road; } };
  const tape = { begin: () => { strips = 0; }, strip: () => { strips++; }, end: () => { shown = strips; }, say: () => {}, clear: () => { shown = 0; } };
  const builder = new SimBuilder(sim as never, { seen: '', far: 100, pick: (x: number, z: number) => ({ x, z }), ray: (x: number, z: number) => [[x, 9, z], [0, -1, 0]] } as never, tape as never);
  builder.move([40, 0]); builder.press(); builder.release(); await soon(); assert.deepEqual([orders, asked], [[], []]);
  builder.begin(); builder.press(); await soon(); assert.deepEqual(orders, [['road_press', 40, 9, 0, 0, -1, 0, false, false]]); assert.equal(shown, 3);
  builder.broken = true; builder.move([90, 30]); builder.update(); assert.equal(shown, 3); await soon(); assert.deepEqual(asked.at(-1), ['road_at', 90, 9, 30, 0, -1, 0, false, true]);
  builder.release(); await soon(); assert.deepEqual([orders.length, asked.at(-1)![0]], [1, 'road_release']);
});

test('fingers: a tap begins, a tap ends, the end can be moved, and only a word builds', async () => {
  Object.assign(globalThis, { innerWidth: 200, innerHeight: 200 });
  const orders: string[] = [], at: number[][] = []; let answer: object = {}, near: ((a: unknown) => void) | undefined; const road = (more: object) => ({ built: false, placed: 0, editing: false, cursor: null, stroke: [], half: 5, lines: [], ends: [], dots: [], bad: false, say: '', lots: [], ...more });
  const sim = { count: 0, ask: (what: string) => { if (what === 'road_at') return new Promise(r => { near = r; }); if (what === 'road_release') orders.push(what); return Promise.resolve(what === 'road_release' ? answer : null); }, order: async (what: string, ...ray: number[]) => { orders.push(what); at.push([ray[0]!, ray[2]!]); return answer; } };
  const tape = { begin() {}, strip() {}, end() {}, say() {}, clear() {} }, view = { seen: '', far: 100, high: () => 0, pick: (x: number, z: number) => ({ x: x * 100, z: z * 100 }), project: (x: number, z: number) => [x / 100, z / 100] };
  const b = new SimBuilder(sim as never, view as never, tape as never); b.touch = true; b.begin();
  const tap = async (x: number, z: number) => { b.move([x, z]); b.press(); b.release(); await soon(); }, seen = async (more: object) => { b.update(); near!(road(more)); await soon(); };
  // A refused start is no start.
  answer = road({ bad: true }); await tap(0.5, 0.5); assert.equal(b.waits, ''); orders.length = at.length = 0;
  answer = road({ placed: 1, cursor: [0, 0] }); await tap(0, 0); assert.deepEqual([orders, at], [['road_press', 'road_release'], [[0, 0]]]); assert.equal(b.waits, '');
  assert.equal(b.grips([0.5, 0]), false); await tap(0.5, 0); assert.equal(orders.length, 2, 'the second tap builds nothing');
  await seen({ placed: 1, cursor: [50, 0], stroke: [[0, 0], [50, 0]] }); assert.equal(b.waits, 'Build');
  // The end is taken hold of a little beside it, and does not jump.
  assert.equal(b.grips([0.6, 0]), true); assert.equal(b.grips([-0.6, 0]), false); b.move([0.6, 0]); b.press(); b.move([0.6, 0.3]); b.release(); await soon(); assert.equal(orders.length, 2);
  await seen({ placed: 1, cursor: [50, 30], stroke: [[0, 0], [50, 30]], bad: true }); assert.equal(b.waits, '', 'what cannot be built is not offered');
  b.change(); await seen({ placed: 1, cursor: [50, 30], stroke: [[0, 0], [50, 30]] }); answer = road({ built: true, placed: 1, cursor: [50, 30] }); b.build(); await soon(); await soon();
  assert.deepEqual([orders.slice(2), at.at(-1)!.map(Math.round)], [['road_press', 'road_release'], [50, 30]]); assert.equal(b.waits, ''); assert.equal(b.cancel(), false, 'nothing goes on from there');
});
