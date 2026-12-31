// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DrivenCar } from '../src/drive/car.ts';
import type { City, Sign, Solid } from '../src/drive/city.ts';
import { EScooter } from '../src/drive/e_scooter.ts';
import { Helicopter } from '../src/drive/helicopter.ts';
import { Posts } from '../src/drive/posts.ts';
import { touch } from '../src/drive/touch.ts';
import { NO_BINS } from './flat.ts';

const SPEED_LIMIT = 4, MARKER = 30, CULVERT = 31;
/** A street with these rows of x, z and kind, and those that fell with the way they went. */
const street = (signs: number[][], poles: number[][] = []) => {
  const rows = (all: number[][]) => new Float32Array(all.flatMap(([x, z, kind]) => [x!, 0, z!, 0, kind!])), fell: number[][] = [], list: Solid[] = [];
  const posts = new Posts((_, x, z, dx, dz) => fell.push([x, z, dx, dz])), read = () => { list.length = 0; posts.within([-500, -500, 500, 500], s => list.push(s), s => list.splice(list.indexOf(s), 1)); };
  const lay = () => { const boxes = posts.put('a', { signs: rows(signs), poles: rows(poles) }); read(); return boxes; }; lay();
  const city = { half: 2000, height: (_x: number, _z: number, below: number) => (below >= 0 ? 0 : -Infinity), ground: () => 'road', trees: () => 0, water: () => -Infinity, walls: () => new Float32Array(0), solids: () => list, crowns: () => [], bins: NO_BINS, clear: () => 1 } as unknown as City;
  return { posts, city, fell, list, lay, read };
};
const drive = (city: City, seconds: number, speed: number) => {
  const heard: [string, number][] = [], car = new DrivenCar(city, (what, by) => heard.push([what, by])); car.fit({ long: 4.5, wide: 1.8, high: 1.45, wheels: [[-0.75, 0.32, 1.35, 1], [0.75, 0.32, 1.35, 1], [-0.75, 0.32, -1.35, 0], [0.75, 0.32, -1.35, 0]] });
  car.place(0, 0, 0); car.speed = speed; for (let i = 0; i < seconds * 60; i++) car.advance(1 / 60, 0.3, 0, false, []); return { car, heard: heard.map(h => h[0]) };
};

test('a car knocks a sign over the way it goes and drives on, a little slower', () => {
  const { city, fell, list } = street([[0.3, -12, SPEED_LIMIT]]), free = drive(street([]).city, 2, 14).car, { car, heard } = drive(city, 2, 14);
  assert.equal(fell.length, 1); assert.ok(fell[0]![3]! < -0.99, String(fell)); assert.equal(list.length, 0); assert.deepEqual(heard, ['sign']);
  assert.ok(Math.abs(car.x) < 0.01 && car.z < -20 && car.speed < free.speed - 0.2 && car.speed > free.speed - 1.5, `${car.z} ${car.speed} ${free.speed}`);
});
test('a lamp post stops it and stands', () => { const { city, list } = street([], [[0, -12, 1]]), { car, heard } = drive(city, 3, 14); assert.ok(car.z > -10, String(car.z)); assert.ok(heard.includes('hit_pole')); assert.equal(list.length, 1); });
test('a fallen sign is gone until its road is built anew, and a culvert is nothing to hit', () => {
  const { posts, fell, list, lay, read } = street([[5, 5, SPEED_LIMIT], [8, 5, MARKER], [9, 5, CULVERT]]); assert.equal(list.length, 2); assert.equal((list[1] as Sign).high, 1.05);
  (list[0] as Sign).fall(0, 3); read(); assert.equal(list.length, 1); assert.deepEqual(fell, [[5, 5, 0, 1]]);
  assert.deepEqual(lay().map(b => [...b]), [[5, 5, 9, 5], [5, 5, 9, 5]]); assert.equal(list.length, 2);
  const found: Solid[] = []; posts.within([7, 4, 10, 6], s => found.push(s), () => {}); assert.deepEqual(found.map(s => s.x), [8]);
});
test('people on foot go past a sign', () => { const { city } = street([[0, 0, SPEED_LIMIT]], [[3, 0, 1]]); assert.equal(touch(city, [], 0, 0, 0.3, 0), undefined); assert.ok(touch(city, [], 3.1, 0, 0.3, 0)); });
test('a sign throws the rider off at speed and only leans away when pushed', () => {
  for (const [pace, down] of [[5, true], [1.2, false]] as const) {
    const { city, fell } = street([[0.1, -1, SPEED_LIMIT]]), heard: string[] = [], s = new EScooter(city, what => heard.push(what)); s.begin(0, 0, 0, 0); s.speed = pace; let threw = false;
    for (let i = 0; i < 300 && !fell.length; i++) { s.advance(1 / 60, { pedal: 0.2, turn: 0, lean: 0, hand: false, boost: false, hop: false }, []); threw ||= s.down; }
    assert.equal(fell.length, 1); assert.equal(threw, down, String(pace)); assert.ok(heard.includes('sign')); assert.ok(fell[0]![3]! < 0); if (down) assert.ok(fell[0]![2]! > 0.8, String(fell));
  }
});
test('signs fall before the helicopter, but not those under it', () => {
  for (const [y, falls] of [[1, 1], [3.4, 0]] as const) { const { city, fell } = street([[0, -6, SPEED_LIMIT]]), h = new Helicopter(city, () => {}); h.stand(0, 0, 0, 0, true); h.onGround = false; for (let i = 0; i < 90; i++) { h.y = y; h.vz = -8; h.vy = 0; h.advance(1 / 60, { ahead: 0, turn: 0, aside: 0, climb: 0 }); } assert.equal(fell.length, falls, String(y)); }
});
