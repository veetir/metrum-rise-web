// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CityWork } from '../src/drive/city_work.ts';
import type { FullBins } from '../src/drive/jobs.ts';
import { Swept } from '../src/drive/traces.ts';
import { flat } from './flat.ts';

const KINDS = ['katuharja', 'garbage_truck_18t', 'hatchback'];
/** One car each: its kind, whether its beacon is on, and where it is; all look along +z. */
const traffic = (cars: readonly [kind: number, on: boolean, x: number, z: number][]) => {
  const n = cars.length; return { ids: Uint16Array.from(cars, (_, i) => i), count: n, kind: Uint8Array.from(cars, c => c[0]), flags: Uint8Array.from(cars, c => (c[1] ? 8 : 0)), at: Float32Array.from(cars.flatMap(c => [c[2], 0, c[3]])), heading: new Float32Array(n), pitch: new Float32Array(n), speed: new Float32Array(n) };
};
const full = (): FullBins[] => [{ key: '7', kerb: [3, 0, 8], stop: [0, 0, 8], bins: [{ at: [5, 0, 6], yaw: 0, kind: 2, place: 0, sacks: 4, load: 4 }] }];
const settle = () => new Promise<void>(done => { setImmediate(done); });

test("each of the city's sweepers cleans its own way before its nose, and a car none", () => {
  const work = new CityWork(flat(), KINDS, async () => [], () => true), swept = new Swept(), cars = traffic([[0, true, 0, 0], [0, true, 20, 0], [2, false, 40, 0]]);
  for (let k = 0; k <= 10; k++) { for (const id of [0, 1, 2]) cars.at[id * 3 + 2] = k; work.sweep(0.2, cars, swept, 5); }
  for (const x of [0.475, 20.475]) for (const z of [2, 6, 11]) assert.ok(swept.clean(x, z, 6), `${x} ${z}`);
  assert.ok(!swept.clean(10, 6, 6)); assert.ok(!swept.clean(40.475, 6, 6));
});

test('streets are cleaner in a city that keeps sweepers', () => {
  const none = traffic([]), swept = new Swept(), dirt = (keeps: boolean) => { const w = new CityWork(flat(), KINDS, async () => [], () => keeps); w.collect(1, none, 0, 0, 0, true); for (let k = 0; k < 60; k++) w.sweep(1, none, swept, 1); return w.dirt; };
  assert.equal(dirt(false), 0.8); assert.equal(dirt(true), 0.55);
});

test("the city's truck at bins near the eye has a helper who empties each bin once; one far off or on its way has none", async () => {
  const at = async (on: boolean, eye: number) => { const w = new CityWork(flat(), KINDS, async () => full(), () => false), cars = traffic([[1, on, 0, 0]]); w.collect(1, cars, 0, 10, eye, true); await settle(); return { w, cars }; };
  assert.equal((await at(false, 20)).w.truck, -1); assert.equal((await at(true, 200)).w.truck, -1);
  const { w, cars } = await at(true, 20); assert.equal(w.truck, 0); let lifted = 0, was = '';
  for (let k = 0; k < 60 * 60; k++) { w.collect(1 / 60, cars, 0, 10, 20, true); if (w.helper.step === 'lift' && was !== 'lift') lifted++; was = w.helper.step; if (k % 30 === 0) await settle(); }
  assert.equal(lifted, 1); assert.equal(w.full.length, 0); assert.equal(was, 'in_cab');
  cars.flags[0] = 0; w.collect(1, cars, 0, 10, 20, true); assert.equal(w.truck, -1); assert.equal(w.helper.left.length, 0);
});
