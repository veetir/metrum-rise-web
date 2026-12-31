// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { crane, craneRests, crew, cutAt, dig, digger, isRoofed, lift, liftsAt, machines, plansOf, S, SHAPES, solids, still, vehicles, type Place, type Put } from '../src/play/sites.ts';

const read = (type: string) => { const { buffer, byteOffset, byteLength } = readFileSync(new URL(`../public/sites/${type}.bin`, import.meta.url)); return plansOf(buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer); };
const flat: Place = { x: 0, y: 0, z: 0, yaw: 0, key: 5, ground: () => 0 };
interface Drawn { shape: string; x: number; y: number; z: number; turn: number; high: number }
const drawn = (draw: (put: Put) => void): Drawn[] => { const all: Drawn[] = []; draw((shape, x, y, z, turn, _wide, high) => { all.push({ shape: SHAPES[shape]!, x, y, z, turn, high }); }); return all; };

test('a house has a plan for each form of its plot, all of the same building', () => {
  const plans = read('house_1_level_2'); assert.equal(plans.length, 17); assert.deepEqual(plans[0]!.lot.slice(2), [20, 30]);
  assert.notDeepEqual(plans[1]!.lot, plans[0]!.lot); assert.notDeepEqual(plans[1]!.lot, plans[2]!.lot); assert.equal(plans[1], plans[3]); for (const plan of plans) assert.equal(plan.boxes, plans[0]!.boxes);
});
test('all that stands about is on the plot', () => {
  for (const type of ['house_1_level_2', 'grocery_store_1', 'apartment_6']) for (const { lot: [x, z, w, d], things, fence } of read(type)) for (const { at } of [...things, ...fence.map(at => ({ at }))]) assert.ok(Math.abs(at[0]! - x!) <= w! / 2 && Math.abs(at[2]! - z!) <= d! / 2, `${type}: ${at}`);
});
test('the walls go up, then the roof is on, and the scaffold comes down', () => {
  const plan = read('apartment_6')[0]!, lifts = [0.1, 0.13, 0.4, 0.72, 0.85, 0.9].map(p => liftsAt(plan, p));
  assert.equal(cutAt(plan.top, 0.12), 0); assert.ok(Math.abs(cutAt(plan.top, 0.42) - plan.top / 2) < 1e-6); assert.equal(cutAt(plan.top, 0.9), plan.top); assert.ok(!isRoofed(0.71) && isRoofed(0.72));
  assert.equal(lifts[0], 0); assert.ok(lifts[1]! > 0 && lifts[1]! < lifts[2]! && lifts[2]! < lifts[3]!); assert.equal(lifts[3], plan.lifts.length); assert.ok(lifts[4]! < lifts[3]!); assert.equal(lifts[5], 0);
});
test('the scaffold is never far above the walls', () => {
  const plan = read('apartment_6')[0]!;
  for (let p = 0.13; p < 0.6; p += 0.01) { const top = Math.max(...drawn(put => still(put, plan, flat, p, 0)).filter(d => d.shape === 'box').map(d => d.y + d.high / 2)), cut = cutAt(plan.top, p); assert.ok(top < cut + 5 && top > cut, `${p}: ${top} over ${cut}`); }
});
test('what stands on a plot follows its ground and its turn, the building stays level', () => {
  const plan = read('house_1_level_2')[1]!, slope: Place = { x: 100, y: 10, z: 50, yaw: Math.PI / 2, key: 5, ground: x => 10 + (x - 100) * 0.1 }, level = drawn(put => still(put, plan, flat, 0.3, 0)), sloped = drawn(put => still(put, plan, slope, 0.3, 0));
  assert.equal(level.length, sloped.length);
  level.forEach((a, i) => { const b = sloped[i]!; assert.ok(Math.abs(b.x - 100 - a.z) < 1e-6 && Math.abs(b.z - 50 + a.x) < 1e-6 && Math.abs(b.turn - a.turn - Math.PI / 2) < 1e-6); assert.ok(Math.abs(b.y - a.y - 10 - (a.shape === 'box' || a.shape === 'net' ? 0 : a.z * 0.1)) < 1e-6, a.shape); });
});
test('the digger reaches the ground and its rams meet', () => {
  let lowest = Infinity;
  for (let i = 0; i < 140; i++) {
    dig(i * 0.1); const j = digger.joints, a = j[19]!, teeth = j[17]! + -0.5 * Math.cos(a) - 1.1 * Math.sin(a); lowest = Math.min(lowest, teeth); assert.ok(teeth > -1.6, `${i}: ${teeth}`);
    for (let n = 5; n < 13; n += 2) { const [y, z, down, y1, z1, back] = [j[n * 4 + 1]!, j[n * 4 + 2]!, j[n * 4 + 3]!, j[n * 4 + 5]!, j[n * 4 + 6]!, j[n * 4 + 7]!], far = Math.hypot(y1 - y, z1 - z); assert.ok((-Math.sin(down) * (y1 - y) + Math.cos(down) * (z1 - z)) / far > 0.999, `${i}: ram ${n}`); assert.ok(Math.cos(down - back) < -0.999, `${i}: rod ${n}`); }
  }
  assert.ok(lowest < 0.2);
});
test('the crane carries its load over the walls and rests with nothing on the hook', () => {
  for (let t = 0; t < 46; t += 0.1) { const q = t / 46; lift(t, 30, 18, 0, false); if (q > 0.2 && q < 0.8) assert.ok(crane.foot + 0.9 - crane.rope > 18 + 3, `${t}: hook at ${crane.foot + 0.9 - crane.rope}`); if (craneRests(t)) assert.ok(!crane.loaded); }
});
test('people work by day and the gate has one by night too', () => {
  const plan = read('apartment_6')[0]!, who = (p: number, night: boolean, time = 3) => { const ids: number[] = []; crew(() => {}, n => { ids.push(n); }, plan, flat, p, night, time); return ids; };
  assert.deepEqual(who(0.01, false), []); assert.deepEqual(who(0.5, true), [0]); assert.ok(who(0.5, false).includes(3)); assert.deepEqual(who(0.96, false), []);
});
test('the one on the scaffold stays on the deck', () => {
  const plan = read('apartment_6')[0]!, [x0, z0, x1, z1] = plan.lifts[liftsAt(plan, 0.5) - 2]!.lane as [number, number, number, number], long = Math.hypot(x1 - x0, z1 - z0); let least = 9, most = -9;
  for (let t = 0; t < 400; t += 0.5) crew(() => {}, (n, x, y, z) => { if (n !== 3) return; const along = ((x - x0) * (x1 - x0) + (z - z0) * (z1 - z0)) / long; least = Math.min(least, along); most = Math.max(most, along); assert.ok(Math.abs((x - x0) * (z1 - z0) - (z - z0) * (x1 - x0)) / long < 1e-6); assert.equal(y, (liftsAt(plan, 0.5) - 1) * 2); }, plan, flat, 0.5, false, t);
  assert.ok(least > -1e-6 && least < 0.5 && most > long - 0.5 && most < long + 1e-6);
});
test('nobody drives through what is there, and it is gone when the site is', () => {
  const plan = read('house_1_level_2').find(q => q.things.some(t => t.is.startsWith('hut')))!, at = (p: number, x: number, z: number) => solids(plan, p).some(([a, b, w, d]) => Math.abs(x - a!) < w! && Math.abs(z - b!) < d!), hut = plan.things.find(t => t.is.startsWith('hut'))!;
  assert.ok(at(0.3, hut.at[0]!, hut.at[2]!)); assert.ok(!at(0.99, hut.at[0]!, hut.at[2]!)); assert.ok(at(0.99, plan.middle[0]!, plan.middle[1]!)); assert.ok(solids(plan, 0.3).length > solids(plan, 0.99).length);
});
test('cars go home for the night and the machines are only there while they are used', () => {
  const plan = read('rowhouse_1_level_2')[1]!; assert.ok(vehicles(plan, 0.4, false).some(v => !v.van)); assert.ok(vehicles(plan, 0.4, true).every(v => v.van)); assert.equal(vehicles(plan, 0.99, false).length, 0);
  const tall = read('apartment_6')[0]!, parts = (p: number) => drawn(put => machines(put, tall, flat, p, 0, 3, 3)).map(d => d.shape); assert.ok(!parts(0.05).includes('crane_top')); assert.ok(parts(0.5).includes('crane_top')); assert.deepEqual(parts(0.9), []); assert.ok(S.crane_top > 0);
});
