// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import sounds from '../public/sounds/sounds.json' with { type: 'json' };
import { around, PLACES, rainAt, RainHeard, shelter } from '../src/audio/heard.ts';
import { add, type Stands } from '../src/world/plants.ts';

const tree = (x: number, z: number) => ({ x, z, yaw: 0, width: 1, height: 1, model: 3, tint: 1, byHand: true });

test('every sound named has its files', () => {
  for (const id of PLACES) assert.ok((sounds as Record<string, { loop: boolean }>)[id]?.loop, id);
  for (const [id, { count }] of Object.entries(sounds)) for (let i = 0; i < count; i++) assert.ok(existsSync(new URL(`../public/sounds/${id}.${i}.ogg`, import.meta.url)), `${id} ${i}`);
});

test('a place sounds like what is there', () => {
  const none: Stands = new Map(), dry = () => false, forest = add(none, Array.from({ length: 6400 }, (_, i) => tree((i % 80) * 4 - 158, Math.floor(i / 80) * 4 - 158)));
  const field = around(0, 0, 40, 30, 0, none, [], dry), wood = around(0, 0, 40, 30, 0, forest, [], dry), lake = around(0, 0, 40, 30, 0, none, [], () => true);
  assert.equal(field['ambience.open.near'], 1); assert.equal(field['ambience.trees.near'], 0); assert.equal(field['ambience.shore.near'], 0);
  assert.ok(wood['ambience.trees.near'] > 0.95 && wood['ambience.forest.birds'] > 0.95 && wood['ambience.open.near'] < 0.05);
  assert.equal(around(0, 0, 40, -10, 0, forest, [], dry)['ambience.forest.birds'], 0);
  assert.equal(lake['ambience.water.near'], 1); assert.equal(lake['ambience.shore.near'], 0);
  const shore = (off: number) => around(0, 0, 40, 30, 0, none, [], x => x > off)['ambience.shore.near'];
  assert.ok(shore(5) > shore(20) && shore(20) > 0 && shore(90) === 0);
  const town = (houses: number, off = 0) => around(0, 0, 40, 30, 0, none, Array.from({ length: houses }, () => ({ x: off, z: 0 })), dry);
  assert.equal(town(4)['ambience.city.near'], 0.5); assert.equal(town(4)['ambience.open.near'], 0.75); assert.equal(town(99)['ambience.city.near'], 1); assert.equal(town(99, 101)['ambience.city.near'], 0);
  for (const wet of [(x: number) => x > 5, () => true]) for (const [id, level] of Object.entries(around(0, 0, 2000, 30, 0, forest, [{ x: 0, z: 0 }], wet))) if (id !== 'woods') assert.equal(level, 0);
});

test('birds fall silent in the rain', () => {
  const forest = add(new Map(), Array.from({ length: 6400 }, (_, i) => tree((i % 80) * 4 - 158, Math.floor(i / 80) * 4 - 158))), dry = () => false;
  const birds = (rain: number) => around(0, 0, 40, 30, rain, forest, [], dry)['ambience.forest.birds'];
  assert.ok(birds(0) > 0.5 && birds(0.25) < birds(0) * 0.6); assert.equal(birds(0.6), 0);
});

test('rain drums on a roof, patters on leaves and is faint from high up', () => {
  const [far, ground, leaves, roof] = rainAt(shelter(2, false), 0); assert.ok(ground! > far! && !leaves && !roof);
  const wood = rainAt(shelter(2, false), 1); assert.ok(wood[2]! > wood[1]!);
  const car = rainAt(shelter(2, true), 0); assert.ok(car[3]! > 1 && car[1] === 0);
  for (const up of [-3, 300]) { const away = rainAt(shelter(up, true), 0.5); assert.ok(away[0]! < 0.2 && !away[1] && !away[2] && !away[3]); }
});

test('a shower is heard, dies away and then asks for nothing', () => {
  const held = new Map<string, number>(); let asked = 0, drops = 0;
  const heard = new RainHeard({ hold: (id, level) => { asked++; held.set(id, level); assert.ok((sounds as Record<string, { loop: boolean }>)[id]?.loop, id); }, play: id => { drops++; assert.ok(id in sounds, id); } });
  heard.hear(1 / 60, 0, 'open', 0, false); assert.equal(asked, 0);
  for (let i = 0; i < 600; i++) heard.hear(1 / 60, 1, 'open', 0, false);
  assert.ok(held.get('weather.rain.ground')! > 1 && drops > 15 && drops < 90, String(drops));
  for (let i = 0; i < 600; i++) heard.hear(1 / 60, 0, 'open', 0, false);
  for (const level of held.values()) assert.equal(level, 0);
  asked = 0; heard.hear(1 / 60, 0, 'open', 0, false); assert.equal(asked, 0);
});
