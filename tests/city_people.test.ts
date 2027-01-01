// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CityPeople } from '../src/drive/city_people.ts';
import { Moves } from '../src/render/moves.ts';
import { flat } from './flat.ts';

const dt = 1 / 60, car = [2.3, 0.9] as const, scooter = [0.62, 0.3] as const, foot = [0.25, 0.25] as const;
const street = (dreams = false, kind = 0, city = flat()) => {
  const moves = new Moves(), voices: string[] = [];
  moves.count = 1; moves.kind[0] = kind; moves.there[0] = 1; moves.heading[0] = dreams ? Math.PI : 0; moves.steer[0] = dreams ? 0.00001 : 0.5;
  const people = new CityPeople(city, { moves, phase: () => 0.2, size: () => 1 }, id => voices.push(id));
  return { people, moves, voices };
};
const pass = (by: 'car' | 'scooter' | 'foot', speed: number, dreams = false, kind = 0) => {
  const { people, voices } = street(dreams, kind), half = by === 'car' ? car : by === 'scooter' ? scooter : foot;
  const at = { x: 0, y: 0, z: Math.max(6, speed * 2) + half[0], heading: 0 }, clips = new Set<number>();
  let struck = 0, off = 0, sway = 0;
  for (let i = 0; i < 720; i++) {
    people.advance(dt, by, at, 0, -speed, half[0], half[1]); at.z -= speed * dt; struck = Math.max(struck, people.struck);
    const p = people.met[0]; if (!p) continue;
    if (p.clip >= 0) clips.add(p.clip); off = Math.max(off, p.at.length()); sway = Math.max(sway, p.sway);
  }
  assert.equal(people.met[0], undefined);
  return { struck, off, clips, voices, sway };
};

test('a walker who sees the player steps aside and rejoins in step', () => {
  assert.ok(pass('foot', 1.5).off > 0.2); assert.ok(pass('scooter', 6).off > 0.4);
  const met = pass('car', 14); assert.ok(met.off > 0.8 && !met.struck && !met.clips.size);
});
test('a late gasp, stumble, fall or wobble, but never a fall before a car', () => {
  const fast = pass('scooter', 6, true); assert.ok(fast.struck > 5); assert.deepEqual([...fast.clips], [16, 158]);
  assert.deepEqual(fast.voices, ['world.startled_man']); assert.deepEqual([...pass('scooter', 2.5, true).clips], [0, 158]);
  assert.ok(pass('foot', 5.2, true).clips.has(16));
  const rider = pass('scooter', 6, true, 13); assert.ok(rider.sway > 0 && !rider.clips.size);
  for (const speed of [5, 14, 40]) { const met = pass('car', speed, true); assert.ok(met.clips.has(126) && !met.clips.has(16) && !met.clips.has(71)); }
});
test('a car left in the way gets a look and an arm, then a walk round its outline', () => {
  for (const heading of [0, 0.35, Math.PI / 2]) {
    const { moves, people } = street(), at = { x: 0, y: 0, z: 0, heading };
    let said = false, nearest = Infinity, still = 0;
    for (let i = 0; i < 1320; i++) {
      moves.at[2] = -6 + i * dt * 1.4; people.stand(at, ...car);
      const before = people.met[0]?.at.clone(); people.advance(dt, 'car', at, 0, 0, ...car);
      const p = people.met[0]; if (!p) continue;
      const { x, y: z } = p.at, s = Math.sin(heading), c = Math.cos(heading);
      nearest = Math.min(nearest, Math.hypot(Math.max(0, Math.abs(x * s + z * c) - car[0]), Math.max(0, Math.abs(x * c - z * s) - car[1])));
      said ||= p.clip === 158; if (before && p.at.distanceTo(before) < dt * 0.05) still += dt;
    }
    assert.ok(said && nearest > 0.25 && still > 0.3 && still < 4); assert.equal(people.met[0], undefined);
  }
});
test('a person is solid and a leap stops at a wall', () => {
  const { people } = street(true, 0, flat({ walls: [[0.55, -10, 0.55, 10]] })), at = { x: 0, y: 0, z: 0.9, heading: 0 };
  let far = 0;
  for (let i = 0; i < 50; i++) {
    people.advance(dt, 'scooter', at, 0, -6, ...scooter); at.z -= 6 * dt;
    assert.equal(people.solid[0]?.reach, 0.5); far = Math.max(far, people.solid[0]!.x);
  }
  assert.ok(far > 0.3 && far < 0.36);
});

test('each voice rests independently when several people jump', () => {
  const { moves, people, voices } = street(true), at = { x: 0, y: 0, z: 7, heading: 0 };
  moves.count = 4;
  for (let i = 0; i < 4; i++) {
    moves.ids[i] = i; moves.kind[i] = i; moves.there[i] = 1; moves.heading[i] = Math.PI; moves.steer[i] = (i + 1) * 0.000001;
  }
  for (let i = 0; i < 3; i++) {
    people.advance(dt, 'car', at, 0, -14, ...car);
    assert.deepEqual(voices, Array(i === 2 ? 2 : 1).fill(['world.startled_man', 'world.startled_woman']).flat());
    people.clear();
    const away = { ...at, x: 100 }; for (let tick = 0; tick < 100; tick++) people.advance(dt, 'car', away, 0, 0, ...car);
  }
});
