// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import sounds from '../public/sounds/sounds.json' with { type: 'json' };
import { deedsAt, Engines, heardAt, Houses, HUMS, Steps, useOf } from '../src/audio/town_sounds.ts';
import { MODELS } from '../src/buildings/site.ts';
import { Moves } from '../src/render/moves.ts';

const ear = (x = 0, y = 2, z = 0) => ({ x, y, z, right: [1, 0, 0] as const, far: 35, high: y, over: y });
const player = () => { const voices: [string, number, number, number][] = [], played: [string, number, number][] = [], held: Record<string, number> = {}; return { voices, played, held, play: (id: string, level = 1, side = 0) => { played.push([id, level, side]); }, hold: (id: string, level: number) => { held[id] = level; }, voice: (slot: number, id: string, level: number, pitch: number, side: number) => { voices[slot] = [id, level, pitch, side]; } }; };
const moves = (...all: [id: number, x: number, speed: number, kind?: number][]) => { const m = new Moves(); for (const [id, x, speed, kind = 0] of all) { m.ids[m.count++] = id; m.at[id * 3] = x; m.speed[id] = speed; m.kind[id] = kind; m.there[id] = 1; } return m; };
const run = (e: Engines, m: Moves, pace = 1, at = ear()) => { for (let i = 0; i < 60; i++) e.step(0.05, at, m, pace); };

test('the nearest eight engines are heard, each by its own voice, faster ones higher and louder', () => {
  const p = player(), e = new Engines(p, [false, true]), m = moves(...Array.from({ length: 12 }, (_, i): [number, number, number, number] => [i + 20, (i + 1) * 5, 11, i === 0 ? 1 : 0])); run(e, m);
  assert.deepEqual(e.voices.map(v => v.id).sort((a, b) => a - b), [20, 21, 22, 23, 24, 25, 26, 27]);
  const slot = e.voices.findIndex(v => v.id === 20); assert.equal(p.voices[slot]![0], 'world.truck'); assert.ok(Math.abs(p.voices[slot]![2] - 1.15) < 0.01 && p.voices[slot]![3] > 0.5);
  m.at[60] = 7; run(e, m); assert.equal(e.voices[slot]!.id, 20, 'a voice stays with its car');
  assert.ok(p.voices[slot]![1] > p.voices[e.voices.findIndex(v => v.id === 27)]![1]);
});
test('engines stop when the clock stands, from high up and with their car', () => {
  const p = player(), e = new Engines(p, []), m = moves([3, 10, 10]); run(e, m); assert.ok(p.voices.some(v => v[1] > 0.5));
  run(e, m, 0); assert.ok(p.voices.every(v => v[1] === 0)); run(e, m); run(e, m, 1, { ...ear(), far: 900 }); assert.ok(p.voices.every(v => v[1] === 0));
  run(e, m); m.count = 0; e.step(0.05, ear(), m, 1); assert.ok(p.voices.some(v => v[1] > 0.3), 'it fades'); run(e, m); assert.ok(p.voices.every(v => v[1] === 0));
});
test('each foot is heard once, on what it steps on, and only close by', () => {
  const p = player(), s = new Steps(p, x => (x > 0 ? 'hard' : 'soft')), m = moves([1, 5, 1.4], [2, -8, 1.4], [3, 50, 1.4]); let phase = 0; const people = { moves: m, phase: () => phase % 1 };
  for (; phase < 2.99; phase += 0.02) s.step(ear(), people, true); assert.equal(p.played.filter(v => v[0] === 'hard').length, 5); assert.equal(p.played.filter(v => v[0] === 'soft').length, 5); assert.ok(p.played[0]![2] * p.played[1]![2] < 0);
  p.played.length = 0; for (; phase < 5; phase += 0.02) s.step(ear(0, 50), people, true); for (; phase < 7; phase += 0.02) s.step(ear(), people, false); assert.equal(p.played.length, 0);
});
const stood = (type: number, x: number, more = {}) => ({ model: type, x, y: 0, z: 0, yaw: 0, takes: 0, deserted: false, ...more }), models = ['house_1', 'kiosk_1', 'sawmill_1', 'church_1'];
test('homes, shops and industry hum by their walls', () => {
  const p = player(), h = new Houses(p), at = (type: number, off: number, more = {}) => { h.take([stood(type, 0, more)], models); h.hum(ear(MODELS[models[type]!]!.wide / 2 + off), 1); return HUMS.map(id => p.held[id]!); };
  assert.deepEqual(at(0, 3), [1, 0, 0]); assert.deepEqual(at(1, 3), [0, 1, 0]); assert.deepEqual(at(2, 3), [0, 0, 1]); assert.deepEqual(at(3, 3), [0, 0, 0]);
  const some = at(0, 21)[0]!; assert.ok(some > 0.4 && some < 0.6); assert.equal(at(0, 40)[0], 0); assert.equal(at(0, 3, { deserted: true })[0], 0); assert.equal(at(0, 3, { takes: 9 })[0], 0);
  assert.equal(useOf('house_3_left_level_2'), 0); assert.equal(useOf('power_plant_1'), 2); assert.equal(useOf('sairaala_ela'), -1); assert.equal(useOf('school_town_1'), -1);
});
test('homes are heard by the hour, from close by and with rests between', () => {
  assert.deepEqual(deedsAt(3), []); assert.ok(!deedsAt(21).includes('mower') && deedsAt(21).includes('dog')); assert.equal(deedsAt(12).length, 6);
  for (const d of deedsAt(12)) assert.ok(`world.home.${d}` in sounds, d);
  const hear = (hour: number, e = ear(30), runs = true) => { const p = player(), h = new Houses(p); h.take(Array.from({ length: 6 }, (_, i) => stood(0, i)), models); for (let i = 0; i < 6000; i++) h.live(0.1, e, hour, runs); return p.played; };
  const day = hear(12); assert.ok(day.length > 600 / 21 && day.length < 600 / 7); for (let i = 1; i < day.length; i++) assert.notEqual(day[i]![0], day[i - 1]![0]);
  assert.equal(hear(3).length, 0); assert.equal(hear(12, ear(200)).length, 0); assert.equal(hear(12, ear(0, 90)).length, 0); assert.equal(hear(12, ear(), false).length, 0);
});
test('what is far off is quieter, and never louder than it is by itself', () => { assert.ok(heardAt(1, 12, 800) > 0.99 && heardAt(1, 12, 800) <= 1); assert.ok(Math.abs(heardAt(24, 12, 1e9) - 0.5) < 1e-6); assert.equal(heardAt(900, 12, 800), 0); });
