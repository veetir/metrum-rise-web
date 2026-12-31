// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { City } from '../src/drive/city.ts';
import { Pose, Rear, AMBULANCE } from '../src/drive/crew.ts';
import { FootWay, within } from '../src/drive/foot_way.ts';
import { Bearers } from '../src/drive/bearers.ts';
import { Helper } from '../src/drive/helper.ts';
import type { Bin, FullBins } from '../src/drive/jobs.ts';
import { Medics } from '../src/drive/medics.ts';
import { towards } from '../src/drive/sums.ts';
import type { Spot } from '../src/drive/way.ts';
import { flat, parked } from './flat.ts';

const seek = (city: City, from: Spot, to: Spot, off: ConstructorParameters<typeof FootWay>[4] = []) => { const w = new FootWay(city, city.cars(0, 0, 99), from, [to], off, 15); while (!w.search(5)); return w.points; };
/** The least room that a way leaves to a wall. */
const room = (points: readonly Spot[], [ax, az, bx, bz]: number[]) => { let least = Infinity; for (let i = 1; i < points.length; i++) for (let k = 0; k <= 40; k++) { const x = points[i - 1]![0] + (points[i]![0] - points[i - 1]![0]) * k / 40, z = points[i - 1]![2] + (points[i]![2] - points[i - 1]![2]) * k / 40, t = Math.min(Math.max(((x - ax!) * (bx! - ax!) + (z - az!) * (bz! - az!)) / ((bx! - ax!) ** 2 + (bz! - az!) ** 2), 0), 1); least = Math.min(least, Math.hypot(x - ax! - (bx! - ax!) * t, z - az! - (bz! - az!) * t)); } return least; };

test('a way on foot is straight over open ground and goes round walls and standing cars, not moving ones', () => {
  assert.deepEqual(seek(flat(), [0, 0, 0], [0, 0, 12]), [[0, 0, 0], [0, 0, 12]]);
  const wall = [-5, 6, 4, 6], round = seek(flat({ walls: [wall] }), [0, 0, 0], [0, 0, 12]); assert.ok(round.length > 2 && round.length < 9); assert.ok(room(round, wall) > 0.25, `${room(round, wall)}`);
  assert.ok(seek(flat({ cars: [parked(0, 6)] }), [0, 0, 0], [0, 0, 12]).length > 2); assert.equal(seek(flat({ cars: [parked(0, 6, 2, 4, 3)] }), [0, 0, 0], [0, 0, 12]).length, 2);
});
test('there is no way out of a yard that is closed all round, nor by a very long way round', () => {
  assert.deepEqual(seek(flat({ walls: [[-3, -3, 3, -3], [3, -3, 3, 3], [3, 3, -3, 3], [-3, 3, -3, -3]] }), [0, 0, 0], [0, 0, 12]), []);
  assert.deepEqual(seek(flat({ walls: [[-90, 6, 90, 6]] }), [0, 0, 0], [0, 0, 12]), []);
});

/** An ambulance at a place with its medics, and a patient at another. */
function call(at: { x: number; z: number; heading?: number }, city = flat()) {
  const medics = new Medics(city), who = new Pose(), on = { y: 0, heading: 0, pitch: 0, ...at }; who.on = true; who.x = 0; who.z = 0; let open = 0, t = 0;
  const seen: string[] = [], path: number[][] = [];
  const run = (seconds: number, until?: string) => { for (let k = 0; k < seconds * 60 && medics.step !== until; k++) { open = towards(open, medics.wantsDoors ? 1 : 0, 1 / 48); medics.advance(1 / 60, open); t += 1 / 60; if (seen.at(-1) !== medics.step) seen.push(medics.step); if (medics.stretcher.on) path.push([medics.x, medics.z, ...medics.people.flatMap(p => [p.x, p.z])]); } return medics.step; };
  return { medics, who, on, run, seen, path, open: () => open, time: () => t };
}

test('the medics fetch whoever is ill: doors open, out, onto the stretcher, back in, doors shut', () => {
  const { medics, who, on, run, seen, path, open } = call({ x: 6, z: -9 }); medics.fetch(on, who); assert.equal(run(1, 'out'), 'out'); assert.ok(open() >= 0.95); assert.ok(!medics.holds); assert.equal(who.clip, '');
  run(20, 'lifting'); assert.ok(Math.hypot(medics.x - who.x, medics.z - who.z) > 1.9 && Math.hypot(medics.x - who.x, medics.z - who.z) < 2.6);
  run(20, 'back'); assert.ok(who.clip.startsWith('lie') && who.share === 1); assert.ok(Math.hypot(who.x - medics.x, who.z - medics.z) < 0.1); assert.ok(medics.stretcher.drawn > 0.99);
  run(30, 'aboard'); assert.deepEqual(seen, ['searching', 'opening', 'out', 'lifting', 'waiting', 'back', 'shutting', 'aboard'].slice(seen[0] === 'opening' ? 1 : 0)); assert.ok(open() < 0.03 && !who.on && !medics.stretcher.on && !medics.people[0].on);
  // Nobody walks through its sides: over its floor and straight behind it they are in line with the doorway.
  const rear = new Rear(AMBULANCE, on); for (const p of path) for (let i = 0; i < 6; i += 2) if (within(rear.keepOff, p[i]!, p[i + 1]!)) assert.ok(Math.abs(rear.right(p[i]!, p[i + 1]!) - 0.12) < 0.35, `${rear.right(p[i]!, p[i + 1]!)}`);
});
test('nobody sets off where something stands right behind it, or no way leads there', () => {
  const near = call({ x: 6, z: -9 }, flat({ cars: [parked(6, -4)] })); near.medics.fetch(near.on, near.who); near.run(2); assert.ok(near.medics.noWay && near.medics.noRoom && near.medics.step === 'away' && !near.medics.wantsDoors);
  const shut = call({ x: 6, z: -9 }, flat({ walls: [[-90, -1.5, 90, -1.5]] })); shut.medics.fetch(shut.on, shut.who); shut.run(5); assert.ok(shut.medics.noWay && !shut.medics.noRoom && shut.medics.step === 'away');
});
test('left behind they lay the patient down all the same, wait, and come when it is back', () => {
  const { medics, who, on, run } = call({ x: 6, z: -9 }); medics.fetch(on, who); run(9, 'out'); run(2); medics.leave(); assert.ok(!medics.wantsDoors && !medics.inDoorway);
  assert.equal(run(30, 'nothing'), 'waiting'); assert.ok(who.on && who.share === 1); const { x, z } = medics; medics.fetch({ ...on, x: -8, z: -14 }, who); assert.equal(run(40, 'aboard'), 'aboard'); assert.ok(Math.hypot(medics.x + 8 - 0.12, medics.z + 14 - 1.05) < 0.1, `${x} ${z}`);
});
test('left on the way back they stop where they are, with the patient', () => {
  const { medics, who, on, run } = call({ x: 6, z: -9 }); medics.fetch(on, who); run(40, 'back'); run(1); medics.leave(); const { x } = medics; run(3); assert.equal(medics.step, 'waiting'); assert.equal(medics.x, x); assert.ok(who.on);
});
test('at the hospital they bring the patient out and in by its door, which hides them', () => {
  const { medics, who, on, run } = call({ x: 0, z: 0 }); medics.bring(on, who, [[10, 0, 8], [10, 0, 16]]); assert.equal(run(2, 'in'), 'in'); assert.ok(who.on && who.clip === 'lie'); assert.ok(medics.inDoorway); run(4); assert.ok(!medics.inDoorway); run(20, 'away'); assert.ok(!who.on && !medics.people[1].on); assert.equal(who.clip, '');
});

/** A garbage truck with its nose to -z at the origin, and full bins: x, z, turn, kind. */
function round(at: [number, number, number, number][], city = flat()) {
  const bins: Bin[] = at.map(([x, z, yaw, kind], place) => ({ at: [x, 0, z], yaw, kind, place, sacks: 0, load: 3 })), full: FullBins[] = [{ key: '7', kerb: [0, 0, 5], stop: [0, 0, 0], bins }], told: string[] = [], emptied: number[] = [], on = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };
  const helper = new Helper(city, (_, bin) => { emptied.push(bin.place); full[0]!.bins = full[0]!.bins.filter(b => b !== bin); }, l => told.push(l)), steps: string[] = [], path: number[][] = []; let speed = 0, whole = false;
  const run = (seconds: number, until?: string) => { for (let k = 0; k < seconds * 60 && (helper.step !== until || !k); k++) { helper.advance(1 / 60, on, speed, full, whole); if (steps.at(-1) !== helper.step) steps.push(helper.step); if (helper.pose.on && !helper.pose.clip) path.push([helper.pose.x, helper.pose.z]); } return helper.step; };
  return { helper, run, steps, told, emptied, on, path, full, drive: (v: number) => { speed = v; }, fill: () => { whole = true; } };
}
test('the helper gets out, tips a bin into the truck, takes it back to its place and gets in again', () => {
  const { helper, run, steps, emptied, path } = round([[5, 6, 0, 2]]); assert.equal(run(6, 'to_bin'), 'to_bin'); run(9, 'grab'); assert.ok(helper.holds(helper.held[0]!.bin)); run(9, 'lift'); const [bin] = helper.held; run(1.1); assert.ok(bin!.y > 1 && Math.abs(bin!.tip) > 2 && bin!.lid > 0.4, `${bin!.y} ${bin!.tip} ${bin!.lid}`); assert.ok(Math.abs(bin!.x) < 0.01);
  run(9, 'to_place'); assert.deepEqual(emptied, [0]); assert.ok(Math.abs(helper.held[0]!.y) < 0.01); run(20, 'in_cab'); assert.deepEqual(steps, ['in_cab', 'getting_out', 'searching', 'to_bin', 'grab', 'to_lift', 'hang', 'lift', 'unhang', 'to_place', 'set_down', 'searching', 'to_cab', 'getting_in', 'in_cab'].slice(steps[0] === 'in_cab' ? 0 : 1));
  assert.deepEqual(helper.left.map(l => [l.x, l.z, l.yaw]), [[5, 6, 0]]); assert.ok(helper.pose.clip === 'climb' && helper.pose.share === 1 && Math.hypot(helper.pose.x - 1.2, helper.pose.z + 2.7) < 1.2); for (const [x, z] of path) assert.ok(!within({ x: 0, z: 0, heading: 0, rect: [-1.25, -4, 1.25, 4] }, x!, z!), `${x} ${z}`);
});
test('two small bins side by side go together, each on its own side of the lifter', () => {
  const { helper, run, emptied } = round([[5, 6, 0, 0], [5.9, 6, 0, 1]]); run(20, 'to_lift'); assert.equal(helper.held.length, 2); assert.ok(Math.abs(Math.hypot(helper.held[0]!.x - helper.held[1]!.x, helper.held[0]!.z - helper.held[1]!.z) - 0.9) < 0.02); run(20, 'to_place'); assert.deepEqual(emptied, [0, 1]);
});
test('they walk round the bins that stand, full or emptied', () => {
  // One straight between the truck's rear and another further off.
  const { run, path, emptied } = round([[0, 10, 0, 2], [0, 15, 0, 2]]); run(80); assert.deepEqual(emptied, [0, 1]); let near = Infinity; const from = path.findIndex(([, z]) => z! > 13); assert.ok(from > 0); for (const [x, z] of path.slice(from)) near = Math.min(near, Math.hypot(x!, z! - 10)); assert.ok(near > 0.68, `${near}`);
});
test('from a close row every bin is fetched, and nobody squeezes in between', () => {
  const { run, told, emptied } = round([[-6, 9, 0, 2], [-4.5, 9, 0, 2], [-3, 9, 0, 2], [-5.5, 11.6, Math.PI, 0], [-4.6, 11.6, Math.PI, 1]]); run(120); assert.deepEqual([[...emptied].sort(), told], [[0, 1, 2, 3, 4], []]);
});
test('bins that nobody gets to are left, and the player told once', () => {
  const { run, told, emptied, helper } = round([[0, 16, 0, 2]], flat({ walls: [[-4, 13, 4, 13], [4, 13, 4, 20], [4, 20, -4, 20], [-4, 20, -4, 13]] })); assert.equal(run(1, 'getting_out'), 'getting_out'); run(30, 'in_cab'); assert.equal(helper.step, 'in_cab'); run(5); assert.equal(helper.step, 'in_cab'); assert.deepEqual([told, emptied], [['The helper finds no way to the bins'], []]);
});
test('called back they finish the bin in hand and fetch no other; a full truck needs none', () => {
  const { helper, run, emptied, fill } = round([[5, 6, 0, 2], [8, 6, 0, 2]]); run(20, 'to_lift'); helper.callBack(); assert.ok(helper.out); assert.equal(run(30, 'in_cab'), 'in_cab'); assert.deepEqual(emptied, [0]);
  const early = round([[12, 6, 0, 2]]); early.run(6, 'to_bin'); early.helper.callBack(); assert.ok(!early.helper.held.length); assert.equal(early.run(12, 'in_cab'), 'in_cab'); assert.deepEqual(early.emptied, []); run(5); assert.equal(helper.step, 'in_cab');
  const other = round([[5, 6, 0, 2]]); other.fill(); other.run(5); assert.equal(other.helper.step, 'in_cab'); fill();
});
test('left behind they put the bin back, run after the truck, and are in it when it is far off', () => {
  const { helper, run, on, drive, emptied } = round([[5, 6, 0, 2]]); run(20, 'to_lift'); drive(9); on.z = -12; run(0.5); assert.equal(helper.step, 'left'); assert.ok(!helper.held.length && !helper.out && helper.pose.on); assert.deepEqual(emptied, []);
  drive(0); assert.equal(run(2, 'searching'), 'searching'); drive(9); run(0.1); on.z = -80; run(0.1); assert.equal(helper.step, 'in_cab'); assert.ok(helper.pose.clip === 'climb' && helper.pose.z < -80);
});

/** A hearse with its nose to -z at the origin, and a home's door to its right and behind it. */
function burial(city = flat()) {
  const on = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 }, crew = new Bearers(city), steps: string[] = []; let gate = 0; const seen: { step: string; far: number; bow: number }[] = [], doors = { side: 0, driver: 0, out: false };
  const run = (seconds: number, until?: string) => { for (let k = 0; k < seconds * 60 && crew.step !== until; k++) {
    crew.advance(1 / 60, on, gate); gate = Math.max(0, Math.min(1, gate + (crew.wantsGate ? 1 : -1) / 60)); if (steps.at(-1) !== crew.step) steps.push(crew.step); doors.side = Math.max(doors.side, crew.side); doors.driver = Math.max(doors.driver, crew.driver); doors.out ||= crew.driverOut;
    const [a, b] = crew.people; if (crew.step === 'carrying' || crew.step === 'carrying_in') { seen.push({ step: crew.step, far: Math.hypot(a.x - b.x, a.z - b.z), bow: b.bow }); for (const p of [a, b]) if (p.on) assert.ok(!within({ x: on.x, z: on.z, heading: 0, rect: [-0.9, -2.8, 0.9, 2.9] }, p.x, p.z), `${p.x} ${p.z}`); }
  } return crew.step; };
  return { crew, on, run, steps, seen, doors, gate: () => gate };
}
const HOME: Spot[] = [[8, 0, 8], [12, 0, 8]];
test('the bearers walk in, carry the coffin out between them and onto the deck, and get in again', () => {
  const { crew, on, run, steps, seen, doors, gate } = burial(); crew.fetch(on, HOME); run(20, 'inside'); assert.ok(crew.holds(gate()) && doors.out && doors.side === 1 && doors.driver === 1); assert.ok(crew.people.every(p => !p.on) && !crew.coffin.on);
  run(3, 'carrying'); run(3.5); assert.ok(crew.coffin.on && Math.abs(crew.coffin.y - 0.53) < 0.05); assert.ok(Math.abs(seen.at(-1)!.far - 2.91) < 0.05); run(30, 'seated'); assert.deepEqual(steps, ['searching', 'out', 'walking', 'inside', 'carrying', 'getting_in', 'seated'].slice(steps[0] === 'searching' ? 0 : 1));
  assert.ok(crew.aboard && !crew.driverOut && gate() <= 0.05); const { x, y, z } = crew.coffin; assert.ok(Math.abs(x) < 0.02 && Math.abs(y - 0.678) < 0.01 && Math.abs(z - 1.45) < 0.02); assert.ok(seen.some(s => s.bow > 0.25));
});
test('at the cemetery they take it out and in by the door, and the hearse may go once it is clear', () => {
  const { crew, on, run, gate } = burial(); crew.sit(true); crew.bring(on, HOME); run(20, 'carrying_in'); assert.ok(crew.holds(gate())); let freed = Infinity; for (let k = 0; k < 40 && crew.step !== 'gone'; k++) { run(0.5, 'gone'); if (!crew.holds(gate())) freed = Math.min(freed, Math.hypot(crew.coffin.x, crew.coffin.z - 1.45)); } assert.equal(crew.step, 'gone'); assert.ok(freed > 5 && freed < 9, `${freed}`); assert.ok(!crew.coffin.on && !crew.aboard);
});
test('without room behind the hearse, or without a way, they stay in it and say so', () => {
  const tight = burial(flat({ walls: [[-3, 5, 3, 5]] })); tight.crew.fetch(tight.on, HOME); tight.run(3, 'seated'); assert.ok(tight.crew.noWay && tight.crew.noRoom); assert.ok(!tight.crew.driverOut);
  const shut = burial(flat({ walls: [[6, 6, 14, 6], [14, 6, 14, 11], [14, 11, 6, 11], [6, 11, 6, 6]] })); shut.crew.fetch(shut.on, HOME); for (let k = 0; k < 99 && !shut.crew.noWay; k++) shut.run(0.1, 'seated'); assert.ok(shut.crew.noWay && !shut.crew.noRoom);
});
test('a crash throws the coffin out over the edge, it comes to rest before a wall, and they fetch it back', () => {
  const { crew, on, run, steps } = burial(flat({ walls: [[-9, 9, 9, 9]] })); crew.sit(true); crew.throwOut(14); let low = 9; for (let k = 0; k < 60 && !(k && crew.still); k++) { run(0.1); low = Math.min(low, crew.coffin.y); } assert.ok(crew.still && crew.loose && !crew.aboard); assert.equal(crew.player[0]!.z, crew.coffin.z); const { z, y } = crew.coffin; assert.ok(z > 3.5 && z < 9 - 0.3 && y === 0 && low === 0, `${z} ${y}`);
  on.z = -14; crew.fetchBack(on); run(40, 'seated'); assert.ok(steps.includes('lifting')); assert.ok(crew.aboard && !crew.loose && Math.abs(crew.coffin.z - (on.z + 1.45)) < 0.02);
});
