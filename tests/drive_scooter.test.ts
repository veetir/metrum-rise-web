// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { City, Near } from '../src/drive/city.ts';
import { EScooter, TOP, type Asked } from '../src/drive/e_scooter.ts';
import { TUMBLE } from '../src/drive/scooter_fall.ts';
import { Tools } from '../src/drive/tools.ts';
import { NO_BINS } from './flat.ts';

interface Made { top: (x: number, z: number) => number; water: (x: number, z: number) => number; walls: number[]; half: number; kind: string; trees: number }
const start = (m: Partial<Made> = {}) => {
  const city = { half: m.half ?? 2000, height: m.top ?? (() => 0), ground: () => m.kind ?? 'road', trees: () => m.trees ?? 0, water: m.water ?? (() => -Infinity), walls: () => new Float32Array(m.walls ?? []), solids: () => [], bins: NO_BINS, clear: () => 1 } as unknown as City;
  const heard: [string, number][] = [], s = new EScooter(city, (what, by) => heard.push([what, by])); s.begin(0, 0, 0, 0); return { s, heard };
};
const go = (s: EScooter, seconds: number, a: Partial<Asked> = {}, rate = 60, cars: Near[] = []) => { const asked = { pedal: 0, turn: 0, lean: 0, hand: false, boost: false, hop: false, ...a }; for (let i = 0; i < Math.round(seconds * rate); i++) s.advance(1 / rate, asked, cars); };
const near = (a: number, b: number, by: number) => assert.ok(Math.abs(a - b) <= by, `${a}, not ${b}`);
/** Ground that rises so high some metres ahead. */
const kerb = (high: number, at = 14) => (_: number, z: number) => (z < -at ? high : 0);

test('25 km/h and no more, 42 boosted, at any frame rate', () => {
  const at: number[] = []; for (const rate of [30, 144]) { const { s } = start(); go(s, 12, { pedal: 1 }, rate); near(s.speed, TOP, 0.12); at.push(s.z); } near(at[0]!, at[1]!, 0.5);
  const { s } = start(); go(s, 15, { pedal: 1, boost: true }); near(s.speed, 42 / 3.6, 0.2); go(s, 6, { pedal: 1 }); near(s.speed, TOP, 0.12);
});
test('soft ground slows it, a forest\'s soil less without its trees', () => {
  const pace = (kind: string, trees = 0) => { const { s } = start({ kind, trees }); go(s, 12, { pedal: 1 }); return s.speed; };
  near(pace('lawn'), 4, 0.1); near(pace('beach'), 2, 0.1); near(pace('mesic_forest', 9), 1.6, 0.1); near(pace('mesic_forest', 0), 2.8, 0.1);
});
test('it brakes to a stand and is then pushed back at a walk', () => { const { s } = start(); go(s, 8, { pedal: 1 }); go(s, 1.4, { pedal: -1 }); assert.ok(s.speed <= 0); go(s, 3, { pedal: -1 }); near(s.speed, -0.9, 0.01); });
test('it leans into its bends, which are wider the faster it goes', () => {
  const bend = (boost: boolean) => { const { s } = start(); go(s, 10, { pedal: 1, boost }); const { heading } = s; go(s, 1, { pedal: 1, boost, turn: 1 }); assert.ok(s.lean > 0.3 && s.bars > 0); return Math.atan2(Math.sin(s.heading - heading), Math.cos(s.heading - heading)); };
  const slow = bend(false), fast = bend(true); assert.ok(slow > 0.4 && fast < slow * 0.8, `${slow} ${fast}`);
});
test('a tap hops 15 cm and a full crouch 55, and in the air nothing drives it', () => {
  const high = (held: number) => { const { s, heard } = start(); go(s, 5, { pedal: 1 }); go(s, held, { pedal: 1, hop: true }); assert.ok(held < 0.5 || s.bent > 0.18); let top = 0; const { speed } = s; for (let i = 0; i < 80; i++) { go(s, 1 / 120, { pedal: -1 }, 120); if (s.airborne) assert.equal(s.speed, speed); top = Math.max(top, s.y); if (!s.airborne) break; } assert.ok(!s.airborne && heard.length === 1); return top; };
  near(high(1 / 60), 0.156, 0.03); near(high(1.1), 0.55, 0.03);
});
test('the rear wheel locked in a bend swings out and grips again', () => {
  const { s } = start(); go(s, 8, { pedal: 1 }); const rolled = s.rearRolled; go(s, 0.6, { hand: true, turn: 1 }); assert.ok(s.slide > 0.6 && s.speed < TOP - 1.5, `${s.slide} ${s.speed}`); assert.equal(s.rearRolled, rolled); go(s, 1.2); near(s.slide, 0, 0.01);
});
test('a low kerb is felt, a pavement throws the rider at full pace but not at a walk, and a hop clears it', () => {
  const low = start({ top: kerb(0.06, 4) }); go(low.s, 5, { pedal: 0.35 }); assert.ok(!low.s.down && low.s.z < -6 && low.heard.some(([what]) => what === 'kerb')); near(low.s.y, 0.06, 0.002);
  const fast = start({ top: kerb(0.12) }); go(fast.s, 3.6, { pedal: 1 }); assert.ok(fast.s.down && fast.heard.at(-1)![0] === 'fell');
  const slow = start({ top: kerb(0.12, 4) }); go(slow.s, 9, { pedal: 0.35 }); assert.ok(!slow.s.down && slow.s.z < -6, `${slow.s.z}`); near(slow.s.y, 0.12, 0.002);
  const hop = start({ top: kerb(0.12) }); while (hop.s.z > -12.6) go(hop.s, 1 / 60, { pedal: 1, hop: true }); go(hop.s, 1.5, { pedal: 1 }); assert.ok(!hop.s.down && hop.s.z < -16); near(hop.s.y, 0.12, 0.002);
});
test('met askew a pavement throws them at half that pace', () => {
  const run = (heading: number) => { const { s, heard } = start({ top: kerb(0.12, 6) }); s.begin(0, 0, 0, heading); go(s, 8, { pedal: 0.5 }); return heard.some(([what]) => what === 'fell'); }; assert.ok(!run(0)); assert.ok(run(1.1));
});
test('it stops at a high kerb, at deep water and at the edge of the map', () => {
  const high = start({ top: kerb(0.4, 3) }); go(high.s, 6, { pedal: 0.3 }); assert.ok(!high.s.down && high.s.z > -3 && high.s.y < 0.01);
  const wet = start({ water: (_, z) => (z < -5 ? 0.5 : -Infinity) }); go(wet.s, 6, { pedal: 1 }); assert.ok(wet.s.z > -5.1 && wet.s.z < -3, `${wet.s.z}`);
  const edge = start({ half: 20 }); go(edge.s, 6, { pedal: 1 }); assert.ok(edge.s.z > -15.1 && edge.s.z < -13, `${edge.s.z}`);
});
test('thrown at a wall they lie, get up, walk back and ride on, and nothing they ask counts until then', () => {
  const { s, heard } = start({ walls: [-9, -20, 9, -20, 0] }); go(s, 5, { pedal: 1 }); assert.ok(s.down && s.fall.lying > 0.99); assert.equal(heard.filter(([what]) => what === 'fell').length, 1);
  const { z } = s; assert.ok(z > -20 && s.fall.z > -20, `${s.fall.z}`); let seconds = 0; while (s.down && seconds < 9) { const was = s.fall.z; go(s, 1 / 60, { pedal: -1, hop: true }); assert.ok(Math.abs(s.fall.z - was) < 0.09, 'no leaps'); seconds += 1 / 60; } assert.ok(seconds > TUMBLE - 2.5 && seconds < 5); near(s.z, z, 1); near(s.fall.lying, 0, 0.001); go(s, 1, { pedal: -1 }); assert.ok(s.speed < 0);
});
test('off a ledge it falls and lands with bent knees', () => { const { s } = start({ top: (_, z) => (z < -10 ? -1 : 0) }); let bent = 0, flew = false; for (let i = 0; i < 300; i++) { go(s, 1 / 60, { pedal: 1 }); flew ||= s.airborne; bent = Math.max(bent, s.bent); } assert.ok(flew && bent > 0.05 && !s.airborne); near(s.y, -1, 0.001); });
test('left on its stand it leans there, folded springs at rest', () => { const { s } = start(); go(s, 4, { pedal: 1, turn: 0.4 }); s.park(); assert.ok(!s.ridden && s.speed === 0 && s.roll === -0.09 && s.dips.every(d => d === 0)); });

test('brushes come down, turn and sweep only on the ground, and lift again', () => {
  const t = new Tools(), run = (n: number) => { for (let i = 0; i < n * 60; i++) t.advance(1 / 60); }; t.fit(true, false); run(1); assert.deepEqual([t.sweeping, t.turning, t.angle, t.lift], [false, 0, 0, 0.2]);
  t.toggle(); run(0.1); assert.ok(!t.sweeping && t.turning > 0.2); run(1); assert.ok(t.sweeping && t.turning === 1 && t.angle > 0); t.toggle(); run(0.3); assert.ok(!t.sweeping); run(2); const at: readonly number[] = [t.turning]; assert.deepEqual(at, [0]); assert.ok(t.lift > 0.19);
});
test('beacons flash left and right in turn, and only when on', () => {
  const t = new Tools(); t.fit(false, true); assert.equal(t.flash(0), 0); t.toggle(); let left = 0, right = 0, both = 0, starts = 0, was = 0;
  for (let i = 0; i < 1000; i++) { t.advance(0.002); const l = t.flash(0), r = t.flash(1); left = Math.max(left, l); right = Math.max(right, r); both = Math.max(both, Math.min(l, r)); if (l > 0.5 && was <= 0.5) starts++; was = l; }
  assert.ok(left > 0.99 && right > 0.99 && both < 0.01); assert.equal(starts, 3); t.fit(true, false); assert.equal(t.flash(0), 0);
});
