// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CityCars } from '../src/drive/city_cars.ts';
import type { Player } from '../src/drive/city.ts';
import { Moves } from '../src/render/moves.ts';
import { flat, parked } from './flat.ts';

const dt = 1 / 60, driver = { x: 0, z: 0, size: { wide: 1.8 } };
function strike(lorry = false, arm = 1.5, rear = false) {
  const shape = parked(0, 0, lorry ? 2.5 : 1.8, lorry ? 12 : 4.5); shape.high = lorry ? 3.6 : 1.45;
  const hits = new CityCars(), m = new Moves(), voices: boolean[] = [], city = flat(), players: Player[] = [];
  m.there[1] = 1; m.heading[1] = Math.PI; hits.honk = (_x, _y, _z, heavy) => voices.push(heavy);
  const lost = hits.knock(shape, rear ? 0 : -shape.wide / 2, rear ? 2.25 : arm, rear ? 0 : -1, rear ? 1 : 0, 8, 1500);
  let lean = 0;
  const step = (n: number) => {
    for (let i = 0; i < n; i++) {
      hits.advance(dt, city, [shape], driver); hits.restore(m); m.heading[1] = Math.PI; hits.apply(m, dt);
      const h = hits.moving[1]!; lean = Math.max(lean, Math.hypot(h.roll, h.pitch));
      players.length = 0; hits.inTheWay(players);
    }
    return lean;
  };
  return { hits, lost, m, step, voices, players };
}

test('weight and point of impact set the slide, turn and lean', () => {
  const car = strike(), lorry = strike(true), centre = strike(false, 0), end = strike(false, 1.9), rear = strike(false, 0, true);
  for (const a of [car, lorry, centre, end, rear]) a.step(90);
  assert.ok(car.lost > 0.25 && car.lost < 0.45 && lorry.lost > 0.85);
  assert.ok(car.m.at[3]! > 0.6 && car.m.at[3]! < 3 && lorry.m.at[3]! < 0.15);
  assert.deepEqual(car.voices, [false]); assert.deepEqual(lorry.voices, [true]);
  for (const a of [centre, end, rear]) {
    const most = a.step(60), h = a.hits.moving[1]!;
    assert.ok(most > 0.015 && most <= 0.0751 && Math.hypot(h.roll, h.pitch) < 0.005);
  }
  assert.ok(centre.m.at[3]! > 0.8 && Math.abs(centre.hits.moving[1]!.heading) < 0.02);
  assert.ok(end.hits.moving[1]!.heading > 0.25 && end.m.at[3]! < centre.m.at[3]!);
  assert.ok(-rear.m.at[5]! > centre.m.at[3]!);
});

test('the driver honks once, waits for room and steers back by metres driven', () => {
  const { step, hits, players, voices, m } = strike();
  step(25); assert.equal(voices.length, 0); step(5); assert.deepEqual(voices, [false]);
  step(240); assert.ok(players.length >= 1); assert.equal(hits.moving[1]!.state, 'waiting');
  driver.x = 40; step(2); driver.x = 0; assert.equal(players.length, 0);
  const off = m.at[3]!; step(60); assert.equal(m.at[3], off);
  for (let i = 1; i <= 600; i++) {
    const x: number = m.at[3]!, z: number = m.at[5]!;
    hits.restore(m); m.at[5] = -8 * i * dt; m.heading[1] = Math.PI; hits.apply(m, dt);
    assert.ok(Math.hypot(m.at[3]! - x, m.at[5]! - z) < 12 * dt);
  }
  assert.equal(hits.active, false); assert.equal(m.at[3], 0); assert.deepEqual(voices, [false]);
});

test('a parked car stays displaced across lot updates until it leaves', () => {
  const hits = new CityCars(), city = flat(), lot = new Float32Array([0, 0, 0, Math.PI, 0, 1, 2]);
  const original = lot.slice(); hits.park(undefined, lot); hits.honk = () => assert.fail('parked');
  for (let i = 0; i < 5; i++) {
    const c = { ...parked(lot[0]!, 0, 1.8, 4.5), lot, row: 0, id: 4096 };
    hits.knock(c, c.x - 0.9, 0, -1, 0, 8, 1500);
    for (let n = 0; n < 180; n++) hits.advance(dt, city, [c]);
  }
  assert.ok(lot[0]! > 0.6 && lot[0]! <= 1.501); assert.equal(hits.active, false);
  const replaced = original.slice(); hits.park(lot, replaced); assert.equal(replaced[0], lot[0]);
  hits.park(replaced, undefined); hits.park(undefined, original); assert.equal(original[0], 0);
});

test('a slide stops at a wall or another car without passing on the knock', () => {
  for (const wall of [true, false]) {
    const city = flat({ walls: wall ? [[1.3, -6, 1.3, 6]] : [] }), second = { ...parked(2.2, 0, 1.8), id: 2 }, c = parked(0, 0, 1.8, 4.5);
    const hits = new CityCars(); hits.knock(c, -0.9, 0, -1, 0, 8, 1500);
    for (let i = 0; i < 120; i++) hits.advance(dt, city, wall ? [c] : [c, second]);
    const h = hits.moving[1]!; assert.ok(h.x >= 0.39 && h.x <= 0.41); assert.equal(hits.moving[2], undefined);
  }
});

test('leaving during the slide lets a driver settle and releases the lane', () => {
  const { step, hits, m, players } = strike();
  step(8); hits.leave(); players.length = 0; hits.inTheWay(players);
  assert.equal(players.length, 0);
  for (let i = 1; i <= 600; i++) {
    hits.restore(m); m.at[5] = -8 * i * dt; m.heading[1] = Math.PI; hits.apply(m, dt);
  }
  assert.equal(hits.active, false);
});
