// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DrivenCar, type Shape } from '../src/drive/car.ts';
import type { City, Ground, Near, Solid } from '../src/drive/city.ts';
import { NO_BINS } from './flat.ts';

const ESTATE: Shape = { long: 4.5, wide: 1.8, high: 1.45, wheels: [[-0.75, 0.32, 1.35, 1], [0.75, 0.32, 1.35, 1], [-0.75, 0.32, -1.35, 0], [0.75, 0.32, -1.35, 0]] };
const LORRY: Shape = { long: 9, wide: 2.5, high: 3.6, wheels: [[-1, 0.5, 3, 1], [1, 0.5, 3, 1], [-1, 0.5, -2.6, 0], [1, 0.5, -2.6, 0]] };
interface Made { top: (x: number, z: number) => number; kind: Ground; trees: number; water: number; walls: number[]; solids: Solid[] }
const city = (made: Partial<Made> = {}) => {
  const m: Made = { top: () => 0, kind: 'road', trees: 0, water: -Infinity, walls: [], solids: [], ...made };
  return { half: 2000, height: (x: number, z: number) => m.top(x, z), ground: () => m.kind, trees: () => m.trees, water: () => m.water, walls: () => new Float32Array(m.walls), solids: () => m.solids, bins: NO_BINS } as unknown as City;
};
const start = (made?: Partial<Made>, shape = ESTATE) => { const heard: string[] = [], car = new DrivenCar(city(made), what => heard.push(what)); car.fit(shape); car.place(0, 0, 0); return { car, heard }; };
const go = (car: DrivenCar, seconds: number, pedal: number, turn = 0, hand = false, rate = 60, cars: Near[] = [], each?: () => void) => { for (let i = 0; i < Math.round(seconds * rate); i++) { car.advance(1 / rate, pedal, turn, hand, cars); each?.(); } };

test('it goes ahead, near its top speed after a while and never past it', () => { const { car } = start(); go(car, 5, 1); assert.ok(car.z < -60 && Math.abs(car.x) < 0.01, `${car.x} ${car.z}`); assert.ok(car.speed > 25); go(car, 30, 1); assert.ok(car.speed > 45 && car.speed <= 50.01, String(car.speed)); });
test('the brake stops it, then backs it up', () => { const { car } = start(); go(car, 3, 1); const fast = car.speed; go(car, fast / 12, -1); assert.ok(Math.abs(car.speed) < 3, String(car.speed)); go(car, 6, -1); assert.ok(car.speed < -5 && car.speed >= -9, String(car.speed)); });
test('left turns left', () => { const { car } = start(); go(car, 2, 1); go(car, 1, 0.5, 1); assert.ok(car.heading > 0.4 && car.x < -1, `${car.heading} ${car.x}`); });
test('the handbrake throws it into a slide that it drives out of', () => { const { car } = start(); go(car, 4, 1); go(car, 0.7, 0.3, 1, true); assert.ok(Math.abs(car.slip) > 0.25 && car.slide > 0.5, `${car.slip} ${car.slide}`); go(car, 3, 0.4, 0); assert.ok(Math.abs(car.slip) < 0.1, String(car.slip)); });
test('a lorry is slower and needs more room', () => { const a = start().car, b = start({}, LORRY).car; go(a, 8, 1); go(b, 8, 1); assert.ok(b.speed < a.speed * 0.6 && b.speed < 25, `${a.speed} ${b.speed}`); });
test('each ground has its own speed', () => {
  const held = (kind: Ground, trees = 20) => { const { car } = start({ kind, trees }); car.speed = 20; go(car, 9, 1); return car.speed; };
  const road = held('road'), lawn = held('lawn'), meadow = held('meadow'), forest = held('mesic_forest');
  assert.ok(road > lawn + 5 && lawn > meadow + 5 && meadow > forest + 3 && forest > 2, `${road} ${lawn} ${meadow} ${forest}`);
  assert.ok(Math.abs(held('mesic_forest', 0) - meadow) < 1);
});
test('it flies off a hump when fast, and lands and settles', () => {
  const flown = [5, 28].map(speed => {
    const { car } = start({ top: (_, z) => (Math.abs(z + 50) < 12 ? 0.6 * (1 + Math.cos((z + 50) * Math.PI / 12)) : 0) }); let air = 0; car.speed = speed;
    car.place(0, -30, 0); car.speed = speed;
    go(car, 8, 0, 0, false, 60, [], () => { car.speed = Math.max(car.speed, speed); if (car.airborne) air += 1 / 60; });
    assert.ok(!car.airborne && Math.abs(car.body.y - car.y) < 0.01, `${car.airborne} ${car.body.y - car.y} ${car.speed}`); return air;
  });
  assert.ok(flown[0] === 0 && flown[1]! > 0.3 && flown[1]! < 1.5, flown.join());
});
test('a kerb does not throw it but is felt', () => { const { car, heard } = start({ top: (_, z) => (z < -50 && z > -80 ? 0.12 : 0) }); let air = 0; car.speed = 14; go(car, 8, 0.2, 0, false, 60, [], () => { if (car.airborne) air += 1 / 60; }); assert.ok(air < 0.15, String(air)); assert.ok(heard.includes('kerb') && heard.some(h => h.startsWith('body_')), heard.join()); });
test('a level road is silent and no bend tips it there', () => { const { car, heard } = start(); car.speed = 25; go(car, 8, 0, 0, false, 60, [], () => { car.speed = 25; }); assert.deepEqual(heard, []); assert.equal(car.frame.rub, 0); car.speed = 40; go(car, 3, 1, 1, false, 60, [], () => assert.equal(car.tip.angle, 0)); });
test('the floor drags over a ridge and strikes after a long flight', () => {
  const over = (speed: number, top: Made['top']) => { const { car, heard } = start({ top }); let rub = 0; car.place(0, -30, 0); car.speed = speed; go(car, 8, 0, 0, false, 60, [], () => { car.speed = Math.max(car.speed, speed); rub = Math.max(rub, car.frame.rub); }); return { rub, heard }; };
  assert.ok(over(4, (_, z) => 0.3 * Math.max(1 - Math.abs(z + 50) / 0.5, 0)).rub > 0.2);
  assert.ok(over(28, (_, z) => (Math.abs(z + 50) < 12 ? 0.6 * (1 + Math.cos((z + 50) * Math.PI / 12)) : 0)).heard.includes('body_bottom_out'));
});
test('sliding into a bank puts it on its side, and it comes back up', () => {
  for (const side of [1, -1]) {
    const { car } = start({ top: x => Math.min(Math.max(x * side - 1.5, 0), 1.2) }); let most = 0, down = 0;
    car.speed = 12; car.travel = -side * Math.PI / 2;
    go(car, 10, 0, 0, false, 60, [], () => { most = Math.max(most, car.tip.angle * side); if (car.tip.helpless) down += 1 / 60; });
    assert.ok(Math.abs(most - Math.PI / 2) < 0.01 && down > 1.5 && down < 6 && !car.tip.helpless, `${side}: ${most} ${down}`);
  }
});
test('a wall stops it at any speed, and a glancing one turns it along', () => {
  for (const speed of [5, 50]) { const { car } = start({ walls: [-20, -40, 20, -40, 0] }); car.speed = speed; go(car, 10, 0.5, 0, false, 30); assert.ok(car.z > -39 && car.z < -30, `${speed}: ${car.z}`); }
  const { car, heard } = start({ walls: [2.5, 100, 2.5, -200, 0] }); car.heading = car.travel = -0.2; car.speed = 15; go(car, 2, 0.3); assert.ok(car.x < 1.7 && car.z < -20 && heard.includes('scrape'), `${car.x} ${car.z}`);
});
test('trees stop it and hedges are heard as hedges', () => {
  const tree: Solid = { made: 'wood', x: 0, z: -20, reach: 0.22, y: 0, points: undefined, tall: 15 }, hedge: Solid = { made: 'hedge', x: 0, z: -20, reach: 5.1, y: 0, points: new Float32Array([-5, -20.45, 5, -20.45, 5, -19.55, -5, -19.55]), tall: 0 };
  for (const s of [tree, hedge]) { const { car, heard } = start({ solids: [s] }); go(car, 4, 1); assert.ok(car.z > -18, String(car.z)); assert.ok(heard.includes(s === hedge ? 'hedge' : 'hit_wood')); }
});
test('a standing car stops it, and traffic does not shove it when it waits', () => {
  const other = (z: number, vz: number): Near => ({ id: 1, made: 'metal', x: 0, z, reach: 2.5, y: 0, heading: 0, vx: 0, vz, long: 4.5, wide: 1.8, high: 1.45, tall: 0, points: new Float32Array([-0.9, z - 2.25, 0.9, z - 2.25, 0.9, z + 2.25, -0.9, z + 2.25]) });
  const a = start().car; go(a, 4, 1, 0, false, 60, [other(-22, 0)]); assert.ok(a.z > -18.5, String(a.z));
  const b = start().car, near = other(-4.3, 6); go(b, 1, 0, 0, false, 60, [near]); assert.ok(Math.hypot(b.x, b.z) < 0.1);
});
test('deep water and the edge of the map stop it', () => {
  const a = start({ top: (_, z) => Math.max(Math.min((z + 30) * 0.15, 0), -3), water: -0.3 }).car; go(a, 6, 1); assert.ok(a.z < -30 && a.z > -37, String(a.z));
  const b = start().car; b.place(0, -1980, 0); go(b, 5, 1); assert.ok(b.z >= -1996, String(b.z));
});
test('the screen rate hardly changes the drive', () => { const at = (rate: number) => { const { car } = start(); go(car, 3, 1, 0, false, rate); go(car, 2, 0.6, 0.5, false, rate); go(car, 1, 1, 1, true, rate); go(car, 1.5, 1, -0.5, false, rate); return car; }, a = at(20), b = at(144); assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.4, `${a.x},${a.z} ${b.x},${b.z}`); });
