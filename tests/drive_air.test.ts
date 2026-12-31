// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AirEars } from '../src/drive/air_ears.ts';
import { AirEye } from '../src/drive/air_eye.ts';
import { Block } from '../src/drive/block.ts';
import type { City, Solid } from '../src/drive/city.ts';
import { AHEAD, CEILING, Helicopter, IDLE, OVER_WATER, TREE_REACH, type Command } from '../src/drive/helicopter.ts';
import { DOORS, Seat } from '../src/drive/seat.ts';
import { NO_BINS } from './flat.ts';

const boxes = (...all: number[][]) => new Block(new Float32Array(all.flatMap(([x0, y0, z0, x1, y1, z1]) => {
  const p = (i: number) => [i & 1 ? x1! : x0!, i & 2 ? y1! : y0!, i & 4 ? z1! : z0!]; return [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]].flatMap(([a, b, c, d]) => [a!, b!, c!, a!, c!, d!].flatMap(p));
})));
interface Made { top: (x: number, z: number) => number; water: number; block: Block; tree: Solid }
const city = (m: Partial<Made> = {}) => ({
  half: 500, height: (x: number, z: number, below: number) => { const y = m.top?.(x, z) ?? 0; return y <= below ? y : -Infinity; }, ground: () => 'meadow', trees: () => 0, water: () => m.water ?? -Infinity, walls: () => new Float32Array(0), solids: () => [], bins: NO_BINS,
  crowns: (x: number, z: number, reach: number) => (m.tree && Math.hypot(m.tree.x - x, m.tree.z - z) < reach ? [m.tree] : []), clear: (...a: [number, number, number, number, number, number]) => m.block?.meet(...a, 1) ?? 1,
}) as unknown as City;
const make = (m?: Partial<Made>) => { const told: [string, number][] = [], c = city(m), h = new Helicopter(c, (what, by) => told.push([what, by])); return { h, told, c }; };
const ask = (ahead = 0, turn = 0, aside = 0, climb = 0): Command => ({ ahead, turn, aside, climb });
const fly = (h: Helicopter, seconds: number, c: Command, rate = 60) => { for (let i = 0; i < Math.round(seconds * rate); i++) h.advance(1 / rate, c); };
const up = (h: Helicopter, x = 0, z = 0) => { h.stand(x, 0, z, 0, true); fly(h, 4, ask(0, 0, 0, 1)); fly(h, 2, ask()); };
const DOWN = ask(0, 0, 0, -1), near = (a: number, b: number, by: number) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);

test('cold it runs up first, idling it is off at once, and on the ground the sticks do nothing', () => {
  const { h } = make(); let t = 0; h.stand(0, 0, 0, 0); while (h.onGround && t < 10) { h.advance(1 / 60, ask(1, 1, 0, 1)); t += 1 / 60; } assert.ok(t > 0.8 && t < 3 && Math.abs(h.heading) < 0.01, `${t}`);
  h.stand(0, 0, 0, 0, true); t = 0; while (h.onGround && t < 10) { h.advance(1 / 60, ask(0, 0, 0, 1)); t += 1 / 60; } assert.ok(t < 0.5, `${t}`);
});
test('let go it hovers', () => { const { h } = make(); up(h); const { x, y, z } = h; fly(h, 6, ask()); assert.ok(y > 20 && Math.hypot(h.x - x, h.y - y, h.z - z) < 0.5, `${y} ${h.x} ${h.z}`); });
test('it cruises level at its speed with the nose down, and stops by itself', () => {
  const { h } = make(); up(h, 0, 480); let nose = 0; for (let i = 0; i < 540; i++) { h.advance(1 / 60, ask(1)); nose = Math.min(nose, h.pitch); }
  assert.ok(-h.vz > AHEAD * 0.93 && Math.abs(h.vy) < 0.2, `${h.vz} ${h.vy}`); assert.ok(nose < -0.5 && nose > -0.85, `${nose}`); fly(h, 9, ask()); assert.ok(Math.abs(h.vz) < 1.5, `${h.vz}`);
});
test('half a stick is gentle, and pulled back at speed it swoops up', () => {
  const { h } = make(); up(h); let nose = 0; for (let i = 0; i < 240; i++) { h.advance(1 / 60, ask(0.5)); nose = Math.min(nose, h.pitch); } assert.ok(nose > -0.55, `${nose}`);
  up(h, 0, 400); fly(h, 6, ask(1)); const { y } = h; fly(h, 2, ask(-1)); assert.ok(h.y - y > 6 && h.pitch > 0.3, `${h.y - y} ${h.pitch}`);
});
test('it turns on the spot, leans into a bend that it flies round nose first, and slides aside, at any frame rate', () => {
  for (const rate of [30, 144]) {
    const { h } = make(); up(h); fly(h, 1, ask(0, 1), rate); assert.ok(h.heading > 0.9 && Math.hypot(h.x, h.z) < 1, `${h.heading}`);
    up(h, 0, 300); fly(h, 6, ask(1), rate); fly(h, 2, ask(1, 1), rate); const slip = Math.atan2(h.vx, h.vz) - Math.atan2(-Math.sin(h.heading), -Math.cos(h.heading)); assert.ok(h.bank < -0.3 && h.speed > 25, `${h.bank} ${h.speed}`); assert.ok(Math.abs(Math.atan2(Math.sin(slip), Math.cos(slip))) < 0.35, `${slip}`);
    up(h); fly(h, 3, ask(0, 0, 1), rate); assert.ok(h.vx > 9 && h.bank > 0, `${h.vx}`);
  }
});
test('it lands softly from any height with the button held, and its rotor idles', () => {
  for (const drop of [20, 34, 150]) { const { h, told } = make(); up(h); h.y = drop; let t = 0; while (!h.onGround && t < 60) { h.advance(1 / 60, DOWN); t += 1 / 60; } assert.ok(told.length === 1 && told[0]![0] === 'land' && told[0]![1] < 0.9 && t < drop / 13 + 3, `${told} ${t}`); near(h.y, 0, 0.02); fly(h, 5, ask()); near(h.rotor, IDLE, 0.01); assert.ok(h.onGround); }
});
test('it stands on a gentle slope, a roof and a thin deck, and nowhere steep, uneven or wet', () => {
  const land = (m: Partial<Made>, x = 0, z = 0, y = 25) => { const { h } = make(m); up(h, x, z); h.x = x; h.z = z; h.y = y; fly(h, 15, DOWN); return h; };
  const slope = land({ top: x => x * 0.12 }); assert.ok(slope.onGround); near(slope.bank, -0.12, 0.02);
  const steep = land({ top: x => x * 0.5 }); assert.ok(!steep.onGround && steep.over < 1); assert.equal(steep.noLanding, 'Too steep to land');
  for (const [u, v] of [[1, 0], [0, 1], [0.7, 0.7]] as const) { const h = land({ top: (x, z) => -0.4 * Math.abs(x * u + z * v) }); assert.ok(!h.onGround && h.over < 1); assert.equal(h.noLanding, 'Too uneven to land'); }
  const roof = land({ block: boxes([6, 0, -70, 26, 12, -50]) }, 16, -60, 30); assert.ok(roof.onGround && roof.onRoof); near(roof.y, 12, 0.02); fly(roof, 3, ask(0, 0, 0, 1)); assert.ok(roof.y > 20);
  const pad = land({ block: boxes([103, 0, 103, 121, 0.1, 121]) }, 112, 112, 30); assert.ok(pad.onGround && !pad.onRoof); near(pad.y, 0.1, 0.02);
  const wet = land({ water: 2 }); assert.ok(!wet.onGround); near(wet.y, 2 + OVER_WATER, 0.1); assert.equal(wet.noLanding, "Can't land on water");
  const crown = land({ tree: { made: 'wood', x: 0, z: 0, y: 0, reach: 0.3, points: undefined, tall: 15 } }, 1, 0); assert.ok(!crown.onGround && crown.y > 13.5, `${crown.y}`); assert.equal(crown.noLanding, "Can't land on trees");
});
test('a wall stops it before the rotor is in it, a tree is cut, and a hill lifts it over', () => {
  const { h, told } = make({ block: boxes([6, 0, -70, 26, 12, -50]) }); h.stand(16, 0, 60, 0, true); fly(h, 0.9, ask(0, 0, 0, 1)); fly(h, 1, ask()); assert.ok(h.y < 8, `${h.y}`); let nearest = Infinity; for (let i = 0; i < 600; i++) { h.advance(1 / 60, ask(1)); nearest = Math.min(nearest, h.z + 50); }
  assert.ok(told.some(t => t[0] === 'bump') && !told.some(t => t[0] === 'cut') && nearest > 5.1, `${nearest}`);
  const tree = make({ tree: { made: 'wood', x: 0, z: 0, y: 0, reach: 0.3, points: undefined, tall: 15 } }); up(tree.h, 0, 40); tree.h.y = 6; tree.h.z = TREE_REACH + 0.5; tree.h.vz = -8; tree.told.length = 0; fly(tree.h, 0.4, ask(0.2)); assert.equal(tree.told[0]?.[0], 'cut'); assert.ok(tree.told[0]![1] > 6 && tree.h.z > 2.5, `${tree.told} ${tree.h.z}`);
  const top = (_x: number, z: number) => Math.min(Math.max((-z - 100) * 0.6, 0), 60), hill = make({ top }).h; up(hill, -200); let least = Infinity; for (let i = 0; i < 600; i++) { hill.advance(1 / 60, ask(1)); least = Math.min(least, hill.y - top(0, hill.z)); } assert.ok(least > -0.05 && hill.y > 59 && hill.z < -250, `${least} ${hill.y}`);
});
test('the ceiling and the edge of the map are soft', () => { const { h } = make(); up(h, 200, -350); fly(h, 70, ask(0, 0, 0, 1)); assert.ok(h.y > 280 && h.y < CEILING + 1 && Math.abs(h.vy) < 0.5, `${h.y}`); fly(h, 20, ask(1)); assert.ok(h.z > -495.1 && h.z < -470 && Math.abs(h.vz) < 2, `${h.z}`); });
test('it has room on open ground, none in a wall, and rises out of one', () => {
  const { h } = make({ block: boxes([6, 0, -70, 26, 12, -50]) }); assert.ok(h.fits(100, 0, 100)); assert.ok(!h.fits(4, 0, -60)); h.stand(4, 0, -60, 0, true); h.findRoom(); assert.ok(!h.onGround && h.y > 8, `${h.y}`);
});
test('its wind blows low over the ground with the rotor up, and the eye behind it widens with speed', () => {
  const { h, c } = make(); h.stand(0, 0, 0, 0); assert.equal(h.blows, 0); fly(h, 3, ask(0, 0, 0, 1)); assert.ok(h.over < 34 && h.blows > 0.6, `${h.blows}`); fly(h, 4, ask(0, 0, 0, 1)); assert.equal(h.blows, 0);
  const eye = new AirEye(c); eye.begin(h); near(eye.fov, 60, 0.1); near(Math.hypot(eye.x - h.x, eye.y - h.y - 2.6, eye.z - h.z), 17, 0.1); assert.ok(eye.z > h.z); for (let i = 0; i < 480; i++) { h.advance(1 / 60, ask(1)); eye.follow(1 / 60, h); } assert.ok(eye.fov > 73, `${eye.fov}`);
});

test('under the rotor the city falls quiet, and a branch is not heard cut twice at once', () => {
  const heard: string[] = [], levels = new Map<string, number>(), ears = new AirEars({ hold: (id, level) => { levels.set(id, level); }, play: id => { heard.push(id); }, prepare: () => {} }, city());
  const h = new Helicopter(city(), () => {}); h.stand(0, 0, 0, 0, true); for (let i = 0; i < 120; i++) { h.advance(1 / 60, { ahead: 0, turn: 0, aside: 0, climb: h.over < 2 ? 1 : 0 }); ears.follow(1 / 60, h, 17); }
  assert.ok(ears.hush < 0.1, `${ears.hush}`); const near = levels.get('world.drive.heli_rotor')!; for (let i = 0; i < 120; i++) ears.follow(1 / 60, h, 170); assert.ok(Math.abs(levels.get('world.drive.heli_rotor')! / near - 10 ** (-16 / 20)) < 0.02, 'ten times as far is 16 dB less');
  ears.cut(8); ears.cut(8); ears.follow(1, h, 17); ears.cut(2); assert.deepEqual(heard, ['world.drive.cut_2', 'world.drive.cut_0']);
  ears.end(); assert.equal(ears.hush, 1); assert.equal(levels.get('world.drive.heli_rotor'), 0);
});
test('the pilot gets in on the right-hand side, round the nose or the tail', () => {
  const seat = new Seat(), on = { x: 0, y: 0, z: 0, heading: 0, wide: 2.2, long: 4.4 }; seat.use(DOORS.helicopter, on); let x = -2, z = 0, done = false; seat.come(x, z);
  for (let t = 0; t < 14 && !done; t += 1 / 60) { if (seat.phase === 'coming') { x += seat.wayX * 1.8 / 60; z += seat.wayZ * 1.8 / 60; assert.ok(Math.abs(x) > 1.1 || Math.abs(z) > 2.2, `through the cabin at ${x} ${z}`); } done = seat.advance(1 / 60, x, 0, z, 0); }
  assert.ok(done); assert.ok(x > 1.1, `${x}`); assert.ok(Math.abs(seat.at.x - 0.38) < 0.01 && Math.abs(seat.at.z + 1.55) < 0.01);
});
