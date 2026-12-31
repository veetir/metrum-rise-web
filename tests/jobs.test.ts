// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Jobs, type Driven } from '../src/drive/jobs.ts';
import { placeName } from '../src/drive/names.ts';
import { Way, type Spot } from '../src/drive/way.ts';
import { flat } from './flat.ts';

const place = (id: number, zone: string, name: string, x: number) => ({ id, zone, place: name, way: [[x, 0, 5], [x, 0, 12]] as Spot[], stop: [x, 0, 2] as Spot });
const fare = { id: 7, walks: true, way: [[600, 0, 5], [600, 0, 12]] as Spot[], place: 'Small House 3 Left', home: '', stop: [100, 0, 2] as Spot, kerb: [100, 0, 5] as Spot, kind: 2, at: [100, 0, 6] as Spot };
/** A street along x with whatever a test puts on it, a car on it, and all that the player was told. */
function scene(answers: Record<string, (...rest: unknown[]) => unknown> = {}) {
  const asked: unknown[][] = [], told: string[] = [], car: Driven = { x: 0, y: 0, z: 2, heading: -Math.PI / 2, travel: -Math.PI / 2, pitch: 0, speed: 0, most: 50, size: { long: 4, wide: 2 } };
  const usual: typeof answers = { job_places: () => [], job_fares: () => [], job_route: (x, z, tx, tz) => ({ points: [[x, 0, z], [tx, 0, 2]], to_kerb_m: (tz as number) - 2 }), job_dead: () => ({ has_cemetery: true, dead: [] }), job_bins: () => [], job_station: () => null, job_hospital: () => null };
  const city = { ask: <T>(...q: readonly unknown[]) => { asked.push([...q]); return Promise.resolve(({ ...usual, ...answers })[q[0] as string]?.(...q.slice(1)) as T); } };
  const jobs = new Jobs(city, { say: l => told.push(l), paid: n => told.push(`+${n}`), failed: w => told.push(w), started: () => told.push('started'), offers: () => {} }, flat(), () => 0);
  const run = async (seconds: number) => { for (let t = 0; t < seconds; t += 0.1) { car.x += car.speed * 0.1; jobs.advance(0.1, car); await new Promise(setImmediate); } };
  const goTo = async (x: number, speed = 20) => { car.speed = Math.sign(x - car.x) * speed; while (Math.abs(x - car.x) > 2.6) await run(0.1); car.speed = 0; await run(1); };
  const gently = async (x: number) => { do { const left = Math.abs(x - car.x) - 1; car.speed = Math.min(Math.max(car.speed + (car.speed ** 2 / 8 < left ? 0.4 : -0.5), 0), 15); await run(0.05); } while (car.speed > 0); await run(1); };
  return { gently, jobs, car, asked, told, run, goTo, names: () => asked.map(q => q[0]) };
}

test('a way has even points and is followed along, also where it passes itself', () => {
  const way = new Way(); way.lay([[0, 0, 0], [90, 0, 0], [90, 0, 90]]); const { points: p, n } = way;
  assert.ok(Math.abs(way.length - 180) < 0.01); for (let i = 1; i < n; i++) assert.ok(Math.hypot(p[i * 3]! - p[i * 3 - 3]!, p[i * 3 + 2]! - p[i * 3 - 1]!) < 1.6);
  assert.deepEqual([p[0], p[2], p[n * 3 - 3], p[n * 3 - 1]], [0, 0, 90, 90]);
  for (let x = 0; x < 45; x += 5) way.follow(x, 0); assert.ok(way.follow(45, 3) < 3.2 && Math.abs(way.done - 45) < 1.6); way.clear(); assert.equal(way.follow(0, 0), Infinity);
});

test('names of places are plain', () => { assert.deepEqual([placeName('Small House 3 Left', ''), placeName('Small House 3', 'own'), placeName('', ''), placeName('Kiosk 2', '')], ['House', 'Home', 'Across town', 'Kiosk']); });

test('someone waves, rides, pays by how fast it went and walks home', async () => {
  const { jobs, asked, told, run, goTo } = scene({ job_fares: (_x, _z, reach) => reach === 150 ? [fare] : [] }); jobs.begin('sedan_compact');
  await run(50); assert.ok(!jobs.people[1].on); await run(12); const [, she] = jobs.people; assert.ok(she.on && she.wave === 1 && jobs.bay.on);
  assert.deepEqual(asked.filter(q => q[0] === 'job_riders').at(-1), ['job_riders', 7]);
  await goTo(100); await run(6); assert.equal(jobs.state, 'riding'); assert.ok(!she.on); assert.equal(jobs.card.place, 'House');
  await goTo(600, 25); assert.equal(jobs.earned, 15); assert.deepEqual(told, ['started', '+15']); assert.ok(she.on);
  await run(12); assert.ok(!she.on); assert.deepEqual(asked.filter(q => q[0] === 'job_riders').at(-1), ['job_riders']); assert.equal(jobs.state, 'looking'); assert.equal(jobs.card.title, '');
});

test('a passenger who was knocked about gets out and pays nothing', async () => {
  const { jobs, told, run, goTo } = scene({ job_fares: (_x, _z, reach) => reach === 150 ? [fare] : [] }); jobs.begin('sedan_compact'); await run(62); await goTo(100); await run(6);
  jobs.hit(3); jobs.hit(12); assert.equal(jobs.state, 'riding'); jobs.hit(12); assert.deepEqual([jobs.state, jobs.earned, told.at(-1)], ['looking', 0, 'Your passenger had enough']); assert.ok(jobs.people[1].on);
});

test('food is offered, fetched and brought, and a slow drive pays once', async () => {
  const { jobs, run, goTo } = scene({ job_places: () => [place(1, 'commercial', 'Kiosk 2', 100), place(2, 'residential', 'House', 700)] }); jobs.begin('sedan_compact'); await run(0.3);
  assert.deepEqual(jobs.offers.map(o => [o.kind, o.title, o.way, o.fare]), [['food', 'Kiosk', '780 m', 8]]); jobs.accept(jobs.offers[0]!); await goTo(100); assert.equal(jobs.state, 'riding'); await goTo(700, 9); assert.equal(jobs.earned, 8);
});

test('without the switch nobody waves or calls', async () => {
  const { jobs, run } = scene({ job_fares: () => [fare] }); jobs.wants = false; jobs.begin('sedan_compact'); await run(70); assert.ok(!jobs.people[1].on && !jobs.offers.length);
});

test('the switch turned off in the middle of a shift takes the calls and the one who waves away', async () => {
  const { jobs, run } = scene({ job_fares: () => [fare], job_places: () => [place(1, 'commercial', 'Kiosk 2', 100), place(2, 'residential', 'House', 700)] }); jobs.begin('sedan_compact'); await run(62); assert.ok(jobs.offers.length > 0 && jobs.people[1].on);
  jobs.wants = false; assert.equal(jobs.offers.length, 0); assert.ok(!jobs.people[1].on && !jobs.bay.on);
});

test('bins told of before one was emptied are not emptied twice', async () => {
  const tell = () => [{ key: '90', kerb: [100, 0, 5], stop: [100, 0, 2], bins: [{ at: [100, 0, 7], yaw: 0, kind: 0, place: 0, sacks: 0, load: 20 }] }], late: ((a: unknown) => void)[] = []; let first = true;
  const { jobs, names, run, goTo } = scene({ job_bins: () => { if (first) { first = false; return tell(); } return new Promise(r => { late.push(r); }); } }); jobs.begin('garbage_truck_18t'); await run(0.2); await goTo(100); await run(16);
  assert.ok(late.length > 0); assert.equal(names().filter(n => n === 'job_empty_bin').length, 1); late[0]!(tell()); await run(22); assert.equal(names().filter(n => n === 'job_empty_bin').length, 1);
});

test('the ill are worth less for every knock, and end in the yard of the hospital', async () => {
  const yard: Spot[] = [[900, 0, 2], [905, 0, 12], [905, 0, 14], [905, 0, 18]];
  const drive = async (knock: number) => {
    const { jobs, car, run, goTo } = scene({ job_places: () => [place(4, 'residential', 'House', 400)], job_hospital: () => ({ ...place(9, 'healthcare', 'Hospital', 900), yard }) });
    jobs.begin('ambulanssi_ela'); await run(0.3); assert.equal(jobs.offers.length, 1); jobs.accept(jobs.offers[0]!); assert.ok(jobs.people[0].ill); await goTo(400); await run(3); assert.ok(jobs.parts.rear === 1 && jobs.parts.empty); assert.equal(jobs.state, 'boarding'); await run(30); assert.equal(jobs.state, 'riding'); assert.ok(jobs.medics.step === 'aboard' && !jobs.people[0].on);
    jobs.hit(knock); if (knock) assert.ok(Math.abs(jobs.card.health - 0.72) < 1e-9); await goTo(903); car.z = 11; await run(0.5); assert.equal(jobs.state, 'looking'); await run(1.5); assert.equal(jobs.medics.step, 'in'); assert.ok(jobs.people[0].on && jobs.people[0].clip.startsWith('lie')); await run(40); assert.ok(!jobs.people[0].on && jobs.medics.step === 'away'); return jobs.earned;
  };
  const well = await drive(0), knocked = await drive(12); assert.ok(knocked > 0 && knocked < well, `${knocked} of ${well}`);
});

test('bins are emptied where the truck stands, and a full truck is paid at the station', async () => {
  const bins = [{ key: '90', kerb: [100, 0, 5], stop: [100, 0, 2], bins: [0, 1, 2].map(k => ({ at: [k === 2 ? 108 : 100, 0, 7], yaw: 0, kind: 0, place: k, sacks: 0, load: 20 })) }], emptied: unknown[][] = [];
  const { jobs, asked, told, run, goTo, car } = scene({ job_bins: () => bins.map(b => ({ ...b, bins: b.bins.filter(i => !emptied.some(e => e[1] === i.place)) })).filter(b => b.bins.length), job_empty_bin: (...e) => { emptied.push(e); return true; }, job_station: () => ({ ...place(3, 'waste', 'Waste station', 500), yard: [[500, 0, 2], [500, 0, 8], [500, 0, 14], [500, 0, 34], [500, 0, 26]] }) });
  jobs.begin('garbage_truck_18t'); await run(1); assert.ok(jobs.kerbs[0]!.on); assert.equal(asked[0]![1], true); await goTo(100); await run(3); assert.equal(jobs.holds, 'your partner'); await run(25); assert.equal(jobs.holds, ''); assert.deepEqual(emptied, [['90', 0], ['90', 1]]); assert.equal(jobs.card.load, 1);
  assert.equal(jobs.card.title, 'Truck full'); await goTo(500); car.z = 34; await run(1); assert.equal(jobs.earned, 0); car.z = 22; await run(1); assert.deepEqual([jobs.earned, jobs.card.load, told.at(-1)], [40, 0, '+40']);
});

test('the dead are carried to the cemetery; given up, they are given back', async () => {
  const dead = { home: place(5, 'residential', 'House', 200), cemetery: place(6, 'cemetery', 'Cemetery', 800), home_key: '55', cemetery_key: '66' };
  const { jobs, names, told, run, goTo, gently } = scene({ job_dead: () => ({ has_cemetery: true, dead: [dead] }), job_take_dead: () => true }); jobs.begin('hearse'); await run(0.3); jobs.accept(jobs.offers[0]!); await run(0.2); assert.equal(jobs.state, 'fetching');
  await goTo(200); assert.equal(jobs.state, 'boarding'); await run(5); assert.equal(jobs.holds, 'the bearers'); assert.ok(jobs.parts.away); await run(30); assert.equal(jobs.state, 'riding'); assert.equal(jobs.holds, ''); await gently(800); assert.equal(jobs.state, 'leaving'); await run(25); assert.ok(names().includes('job_bury_dead')); assert.ok(jobs.earned > 0); const paid = jobs.earned;
  jobs.accept(jobs.offers[0]!); await goTo(200); await run(35); await goTo(800); await run(25); assert.deepEqual([jobs.earned, told.at(-1)], [paid, 'Too rough a drive to be paid for']);
  await run(20); jobs.accept(jobs.offers[0]!); await goTo(200); await run(35); assert.equal(jobs.state, 'riding'); await gently(500); jobs.hit(12); assert.equal(told.at(-1), 'The coffin slid out'); await run(45); assert.ok(jobs.bearers.aboard); assert.ok(jobs.state === 'riding' && !jobs.holds); await gently(800); await run(25); assert.deepEqual([jobs.earned, told.at(-1)], [paid, 'Too rough a drive to be paid for']);
  await run(20); jobs.accept(jobs.offers[0]!); await run(0.2); jobs.end(); assert.ok(names().lastIndexOf('job_return_dead') > 0); assert.equal(jobs.state, 'off');
});

test('answers of an earlier shift count for nothing', async () => {
  const late: ((a: unknown) => void)[] = [], { jobs, run } = scene({ job_dead: () => new Promise(r => { late.push(r); }) }); jobs.begin('hearse'); await run(0.2); jobs.end(); jobs.begin('hearse'); await run(0.2); assert.equal(late.length, 2);
  late[0]!({ has_cemetery: true, dead: [{ home: place(5, 'residential', 'House', 200), cemetery: place(6, 'cemetery', 'Cemetery', 800), home_key: '5', cemetery_key: '6' }] }); await run(0.3); assert.equal(jobs.offers.length, 0);
});
