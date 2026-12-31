// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Block } from '../src/drive/block.ts';
import type { City, Near, Solid } from '../src/drive/city.ts';
import { FootEye } from '../src/drive/foot_eye.ts';
import { DOORS, Seat } from '../src/drive/seat.ts';
import { AFLOAT, JOG, stepSound, WALK, Walker } from '../src/drive/walker.ts';
import { NO_BINS } from './flat.ts';

/** Boxes from a low corner to a high one, as triangles. */
const boxes = (...all: number[][]) => new Block(new Float32Array(all.flatMap(([x0, y0, z0, x1, y1, z1]) => {
  const p = (i: number) => [i & 1 ? x1! : x0!, i & 2 ? y1! : y0!, i & 4 ? z1! : z0!]; return [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]].flatMap(([a, b, c, d]) => [a!, b!, c!, a!, c!, d!].flatMap(p));
})));
interface Made { top: (x: number, z: number) => number; water: number; walls: number[]; solids: Solid[]; block: Block; half: number; kind: string; trees: number }
const city = (m: Partial<Made> = {}) => ({
  half: m.half ?? 2000, height: m.top ?? (() => 0), ground: () => m.kind ?? 'road', trees: () => m.trees ?? 0, water: () => m.water ?? -Infinity, walls: () => new Float32Array(m.walls ?? []), solids: () => m.solids ?? [], bins: NO_BINS,
  clear: (...a: [number, number, number, number, number, number]) => m.block?.meet(...a, 1) ?? 1,
}) as unknown as City;
const start = (made?: Partial<Made>) => { const steps: number[] = [], w = new Walker(city(made), () => steps.push(w.phase)); w.stand(0, 0, 0, 0); return { w, steps }; };
const go = (w: Walker, seconds: number, x: number, z: number, pace = WALK, cars: Near[] = [], rate = 60) => { for (let i = 0; i < Math.round(seconds * rate); i++) w.advance(1 / rate, x, z, pace, cars); };

test('a line meets the first triangle on its way, and passes over a low wall', () => {
  const b = boxes([5, 0, -20, 6, 1, 20], [30, 0, -1, 31, 9, 1]); assert.ok(Math.abs(b.meet(0, 0.5, 0, 40, 0.5, 0, 1) - 5 / 40) < 1e-6); assert.ok(Math.abs(b.meet(0, 2, 0, 40, 2, 0, 1) - 0.75) < 1e-6); assert.equal(b.meet(0, 2, 8, 40, 2, 8, 1), 1); assert.ok(Math.abs(b.meet(5.5, 4, 7, 5.5, 0, 7, 1) - 0.75) < 1e-6);
});
test('they walk and jog at the game\'s pace and face where they go, at any frame rate', () => {
  for (const rate of [30, 144]) { const { w } = start(); go(w, 4, -1, 0, WALK, [], rate); assert.ok(Math.abs(w.speed - 1.8) < 0.01 && Math.abs(w.heading - Math.PI / 2) < 0.01 && Math.abs(w.x + 1.8 * (4 - 1 / 9)) < 0.05, `${w.x}`); }
  const { w } = start(); go(w, 3, 0, -1, JOG); assert.ok(Math.abs(w.speed - 5.2) < 0.01 && w.running > 0.99); go(w, 1, 0, 0); assert.equal(w.speed, 0); assert.ok(w.reach < 0.01);
});
test('two steps a stride, which covers the ground its legs do', () => { const { w, steps } = start(); go(w, 2, 0, -1); steps.length = 0; const z = w.z; go(w, 10, 0, -1); assert.ok(Math.abs(steps.length - (z - w.z) / 0.75) <= 1, `${steps.length} for ${z - w.z}`); });
test('walls stop them and they slide along', () => {
  const { w } = start({ walls: [-50, -3, 50, -3, 0] }); go(w, 4, 0, -1); assert.ok(w.z > -2.75 && w.z < -2.6, String(w.z)); go(w, 3, 0.7, -0.7); assert.ok(w.x > 2.5 && w.z > -2.75, `${w.x} ${w.z}`);
});
test('stairs are climbed, their sides are no wall, and a high ledge is none of them', () => {
  const stairs = [0, 1, 2, 3].map(i => [-1, 0, -9, 1, 0.18 * (i + 1), -2 - 0.3 * i]), { w } = start({ block: boxes(...stairs), walls: [-1, -2.6, 1, -2.6, 0] }); go(w, 3.5, 0, -1); assert.ok(Math.abs(w.y - 0.72) < 0.02 && w.z < -4, `${w.y} ${w.z}`);
  const ledge = start({ block: boxes([-5, 0, -9, 5, 0.5, -2]) }).w; go(ledge, 3, 0, -1); assert.ok(ledge.y < 0.01);
});
test('a door on top of the steps stops them, also where the wall under it is passed', () => {
  const { w } = start({ block: boxes([-1, 0, -9, 1, 0.25, -2], [-1, 0, -9, 1, 0.5, -2.4], [-1, 0, -9, 1, 0.68, -2.8], [-4, 0.68, -4.2, 4, 3, -4]), walls: [-4, -3.6, 4, -3.6, 0] }); go(w, 5, 0, -1); assert.ok(Math.abs(w.y - 0.68) < 0.02 && w.z > -3.75 && w.z < -3.5, `${w.y} ${w.z}`);
});
test('they fall off an edge, not at once', () => { const { w } = start({ top: (_, z) => (z > -2 ? 0 : -4) }); go(w, 1.35, 0, -1); const y = w.y; assert.ok(y < 0 && y > -2.5, String(y)); go(w, 1.5, 0, 0); assert.equal(w.y, -4); });
test('they wade slower, and swim where it is deep', () => {
  const shore = { top: (_: number, z: number) => Math.max(z * 0.2, -3), water: 0 }, { w } = start(shore); go(w, 2.5, 0, -1); assert.ok(w.afloat < 0.01 && w.speed < 1.75 && w.speed > 1.2, `${w.speed} ${w.z}`);
  go(w, 12, 0, -1); assert.ok(w.afloat > 0.99 && Math.abs(w.y + AFLOAT) < 0.02 && Math.abs(w.speed - 1.2) < 0.02 && w.lying > 0.95, `${w.y} ${w.speed}`); go(w, 3, 0, -1, JOG); assert.ok(Math.abs(w.speed - 2) < 0.02); go(w, 3, 0, 0); assert.ok(w.lying < 0.01 && w.stroke > 0);
});
test('nobody leaves the map', () => { const { w } = start({ half: 10 }); go(w, 20, 0, -1, JOG); assert.ok(w.z > -5.2, String(w.z)); });
test('each ground has its step', () => assert.deepEqual([{}, { kind: 'gravel' }, { kind: 'mesic_forest', trees: 3 }, { kind: 'mesic_forest' }, { kind: 'lawn' }, { water: 0.2 }].map(m => stepSound(city(m), 0, 0, 0).slice(14)), ['', '_gravel', '_forest', '_grass', '_grass', '_water']));

test('the eye comes nearer before a wall and goes back out', () => {
  const c = city({ block: boxes([-9, 0, 2, 9, 9, 2.2]) }), eye = new FootEye(c); eye.begin(0, 0); eye.follow(1 / 60, 0, 0, 0, 0, false); assert.ok(eye.z < 1.9 && eye.z > 1, String(eye.z)); assert.equal(eye.pitch, -0.22);
  const near = eye.z; eye.follow(1 / 60, 0, 0, -20, 0, false); assert.ok(eye.z + 20 < near + 0.3); for (let i = 0; i < 200; i++) eye.follow(1 / 60, 0, 0, -20, 0, false); assert.ok(Math.abs(eye.z + 20 - 4 * Math.cos(0.22)) < 0.02);
});
test('the eye comes round behind who walks on, a while after it was turned by hand', () => {
  const eye = new FootEye(city()); eye.begin(0, 0); eye.turn(1, 0); for (let i = 0; i < 66; i++) eye.follow(1 / 60, 0, 0, 0, 0, true); assert.equal(eye.yaw, 1); for (let i = 0; i < 360; i++) eye.follow(1 / 60, 0, 0, 0, 0, true); assert.ok(eye.yaw < 0.05 && eye.yaw > -0.01, String(eye.yaw));
});
test('looking up from the ground tilts the look and keeps the eye over it', () => { const eye = new FootEye(city()); eye.begin(0, 0); eye.turn(0, 0.9); eye.follow(1 / 60, 0, 0, 0, 0, false); assert.ok(eye.y > 0.3 && eye.pitch > 0.6 && eye.fov > 78, `${eye.y} ${eye.pitch} ${eye.fov}`); });

/** Walks someone to the door and in. */
function enter(x: number, z: number, heading = 0) {
  const stood = { x: 0, y: 0, z: 0, heading, wide: 1.8, long: 4.5 }, s = Math.sin(heading), c = Math.cos(heading), points = new Float32Array([-1, -1, 1, 1].flatMap((u, i) => { const v = i === 0 || i === 3 ? -2.25 : 2.25; return [u * 0.9 * c + v * s, -u * 0.9 * s + v * c]; }));
  const car = { id: -1, made: 'metal', x: 0, z: 0, y: 0, reach: 2.5, points, tall: 0, heading, vx: 0, vz: 0, long: 4.5, wide: 1.8, high: 1.5 } as Near, { w } = start(), seat = new Seat(); w.stand(x, 0, z, 0); seat.use(DOORS.car, stood); seat.come(x, z); let walked = 0;
  for (let i = 0; i < 60 * 15; i++) { if (!seat.holds) w.advance(1 / 60, seat.wayX, seat.wayZ, WALK, [car]); if (seat.phase === 'coming') walked = i / 60; if (seat.advance(1 / 60, w.x, w.y, w.z, w.heading)) return { seat, w, walked, time: i / 60 }; }
  throw new Error(`never got in from ${x}, ${z}: ${w.x} ${w.z} ${seat.phase}`);
}
test('from every side they walk round the car to its open door and into the seat', () => {
  for (const heading of [0, 2.2]) for (const [x, z] of [[-1.5, 1], [-1.4, -2.6], [2, 0], [1.6, 2.8], [0, -3.2], [0, 3]] as const) { const { seat, walked } = enter(x, z, heading); assert.ok(walked < 8 && seat.open < 0.3, `${x} ${z}: ${walked} s, ${seat.open}`); assert.ok(Math.abs(seat.at.x + 0.36) < 1e-6 && Math.abs(seat.at.z + 0.02) < 1e-6 && Math.abs(seat.at.turn) < 1e-6); }
});
test('the door opens before they get out and shuts behind them', () => {
  const seat = new Seat(); seat.use(DOORS.car, { x: 0, y: 0, z: 0, heading: 0, wide: 1.8, long: 4.5 }); const [x, z] = seat.beside(); assert.ok(x < -0.9); seat.leave(x, 0, z); seat.advance(0.1, x, 0, z, 0); assert.ok(seat.open > 0.2 && seat.share === 1);
  let out = false; for (let i = 0; i < 180 && !out; i++) out = seat.advance(1 / 60, x, 0, z, 0); assert.ok(out && seat.open > 0.99 && seat.share < 0.01); for (let i = 0; i < 60; i++) seat.advance(1 / 60, x, 0, z, 0); assert.equal(seat.open, 0);
});
