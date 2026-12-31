// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DrivenCar } from '../src/drive/car.ts';
import type { City } from '../src/drive/city.ts';
import { Eye } from '../src/drive/eye.ts';
import { PAD, Pads, type Raw } from '../src/drive/pads.ts';
import { NO_BINS } from './flat.ts';

const pad = (down: number[], axes: number[] = [], id = 'Vendor: 2563 Product: 0575', mapping = ''): Raw => ({ id, mapping, axes, buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: down.includes(i), value: down.includes(i) ? 1 : 0 })) });
const city = (top: (x: number, z: number) => number = () => 0) => ({ half: 2000, height: top, ground: () => 'road', trees: () => 0, water: () => -Infinity, walls: () => new Float32Array(0), solids: () => [], bins: NO_BINS, clear: () => 1 }) as unknown as City;
const behind = (top?: (x: number, z: number) => number) => { const c = city(top), car = new DrivenCar(c, () => {}), eye = new Eye(c); car.fit({ long: 4.5, wide: 1.8, high: 1.45, wheels: [[-0.75, 0.32, 1.35, 1], [0.75, 0.32, 1.35, 1], [-0.75, 0.32, -1.35, 0], [0.75, 0.32, -1.35, 0]] }); car.place(0, 0, 0); eye.begin(car); return { car, eye }; };

test('a plain pad has its buttons where they are on it, and one the page does not know is left alone', () => {
  const p = new Pads(); p.read([pad([])]);
  p.read([pad([1])]); assert.ok(p.pressed(PAD.bottom) && !p.held(PAD.left)); p.read([pad([1])]); assert.ok(p.held(PAD.bottom) && !p.pressed(PAD.bottom));
  p.read([pad([0])]); assert.ok(p.held(PAD.left)); p.read([pad([0], [], 'Unknown stick')]); assert.ok(!p.held(PAD.left)); p.read([pad([0], [], 'Known', 'standard')]); assert.ok(p.held(PAD.bottom));
});
test('the cross of a plain pad goes around by eighths and rests outside them', () => {
  const p = new Pads(), at = (v: number) => { p.read([pad([], [0, 0, 0, 0, 0, 0, 0, 0, 0, v])]); return [PAD.up, PAD.dpadRight, PAD.down, PAD.dpadLeft].map(b => (p.held(b) ? 1 : 0)).join(''); };
  assert.deepEqual([3.28, -1, -5 / 7, -3 / 7, 1 / 7, 5 / 7, 1].map(at), ['0000', '1000', '1100', '0100', '0010', '0001', '1001']);
});
test('sticks rest in the middle, and what is held as a drive begins waits to be let go', () => {
  const p = new Pads(); p.read([pad([1], [0.1, -0.1, 0, 1])]); assert.deepEqual([p.x, p.y, p.lookY, p.pressed(PAD.bottom)].map(Number), [0, 0, 1, 0]);
  p.read([pad([])]); p.begin(); p.read([pad([9])]); assert.ok(!p.pressed(PAD.start));
});
test('the view widens by the square of the speed, 60 to 90 degrees', () => {
  const { car, eye } = behind(), at = (speed: number) => { car.speed = speed; for (let i = 0; i < 600; i++) eye.follow(1 / 60, car); return eye.fov; };
  assert.ok(Math.abs(at(0) - 60) < 0.1 && Math.abs(at(22.5) - 67.5) < 0.1 && Math.abs(at(60) - 90) < 0.1);
});
test('the eye is behind the car, looks at it, and stays over the ground', () => {
  const { car, eye } = behind(); assert.ok(eye.z > 5 && Math.abs(eye.x) < 0.01 && eye.y > 1.5 && eye.pitch < 0);
  const hill = behind((_, z) => Math.max(z - 3, 0) * 0.8); assert.ok(hill.eye.y > Math.max(hill.eye.z - 3, 0) * 0.8 + 0.3 && hill.eye.pitch < eye.pitch); void car;
});
test('the stick turns the view and lets it swing back; the mouse leaves it there', () => {
  const { eye } = behind(), lean = (x: number) => { for (let i = 0; i < 240; i++) eye.lean(x, 0, 1 / 60); return eye.aside; };
  assert.ok(lean(1) < -1.8); assert.ok(Math.abs(lean(0)) < 0.02); eye.aside = 0; eye.turn(0.5, 0); assert.equal(lean(0), 0.5);
});

test('a wall behind the car brings the eye in at once, and it goes back out slowly', () => {
  let share = 1; const c = { ...city(), clear: () => share } as unknown as City, car = new DrivenCar(c, () => {}), eye = new Eye(c); car.fit({ long: 4.5, wide: 1.8, high: 1.45, wheels: [[-0.75, 0.32, 1.35, 1], [0.75, 0.32, 1.35, 1], [-0.75, 0.32, -1.35, 0], [0.75, 0.32, -1.35, 0]] }); car.place(0, 0, 0); eye.begin(car);
  const far = () => Math.hypot(eye.x - car.x, eye.z - car.z), whole = far(); share = 0.5; eye.follow(1 / 60, car); const near = far(); assert.ok(near < whole * 0.5 && near > whole * 0.35, `${near} of ${whole}`);
  share = 1; eye.follow(1 / 60, car); assert.ok(far() > near && far() < near + 0.5); for (let i = 0; i < 300; i++) eye.follow(1 / 60, car); assert.ok(Math.abs(far() - whole) < 0.05);
});
