// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Dirt } from '../src/drive/dirt.ts';

const shelf = (text: string | null = null) => ({ text, getItem() { return this.text; }, setItem(_: string, v: string) { this.text = v; } });
const near = (a: number, b: number, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
/** Rolls on in steps of a tenth of a metre. */
const roll = (d: Dirt, ground: Parameters<Dirt['roll']>[1], metres: number, street?: number) => { for (let i = 0; i < metres * 10; i++) d.roll('car', ground, 0.1, street); return d.of('car'); };

test('soft ground soils fast and in its own colour, a road slowly and never past its most', () => {
  const road = roll(new Dirt(shelf()), 'road', 1000); near(road[0], 0.15 + 0.45 / 12, 1e-4); near(roll(new Dirt(shelf()), 'road', 1000, 1)[0], 0.15 + 0.9 / 12, 1e-4); near(roll(new Dirt(shelf()), 'road', 1000, 0)[0], 0.15 + 0.1125 / 12, 1e-4);
  const wood = roll(new Dirt(shelf()), 'spruce_mire', 20); near(wood[0], 1); near(wood[1], 0.095, 0.01); const sand = roll(new Dirt(shelf()), 'beach', 40); near(sand[0], 1); near(sand[1], 0.34, 0.03);
  const d = new Dirt(shelf()); near(roll(d, 'gravel', 9000)[0], 0.55); roll(d, 'road', 500); near(d.of('car')[0], 0.55); near(d.of('van')[0], 0.15);
});
test('a wash takes it off, and it is kept from one visit to the next', () => {
  const s = shelf(), d = new Dirt(s), was = [...roll(d, 'meadow', 20)]; d.keep(); assert.deepEqual(new Dirt(s).of('car'), was); d.wash('car', 1); assert.equal(d.of('car')[0], 0); d.keep(); assert.equal(new Dirt(s).of('car')[0], 0);
  assert.equal(new Dirt(shelf('broken')).of('car')[0], 0.15); assert.equal(new Dirt(shelf('{"car":[1]}')).of('car')[0], 0.15); assert.equal(new Dirt(shelf('{"car":["x",1,2,3]}')).of('car')[0], 0.15);
});
