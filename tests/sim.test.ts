// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FRAME, Pace } from '../src/sim/pace.ts';
import { Sim, type Port } from '../src/sim/sim.ts';
import { STATE_BYTES, State } from '../src/sim/state.ts';

test('a slow simulation falls behind its clock instead of rushing after it', () => {
  const pace = new Pace(0); let frames = 0;
  for (let now = 0; now <= 1000; now += 1) if (pace.due(now)) frames++;
  assert.ok(Math.abs(frames - 60) <= 1, `${frames} frames in a second`);
  // Three seconds in which nothing ran.
  let late = 0; while (pace.due(4000)) late++;
  assert.ok(late <= 8, `${late} frames at once`); assert.ok(pace.wait(4000) <= FRAME);
});

test('the page keeps the last two states, blends between them and gives every block back', () => {
  let now = 0, handed = 0, seen: unknown; const port: Port = { postMessage: (order, hand) => { handed += hand?.length ?? 0; if ('eye' in order) seen = [...order.eye]; }, onmessage: null }, sim = new Sim(port, () => now);
  const come = (x: number, at: number) => { now = at; const s = new State(); s.cars.count = 1; s.cars.place[0] = x; s.cars.id[0] = 7; port.onmessage!({ data: s.bytes.buffer } as MessageEvent); };
  come(1, 100); come(2, 130); come(3, 160); now = 175; sim.frame(4, 5, 6);
  assert.deepEqual([sim.cars.before.place[0], sim.cars.now.place[0], sim.cars.now.id[0], sim.share], [2, 3, 7, 0.5]);
  assert.equal(handed, 3); now = 900; sim.frame(4, 5, 6); assert.equal(sim.share, 1);
  come(4, 910); assert.deepEqual(seen, [4, 5, 6]);
});

test('no list of a state lies over another', () => {
  const s = new State(), lists = [s.cars, s.people].flatMap(m => [m.place, m.heading, m.speed, m.steer, m.id, m.kind, m.flags, m.paint!]);
  let end = 84; for (const l of lists) { assert.ok(l.byteOffset === end || l.byteOffset === end + 4, `${l.byteOffset} after ${end}`); end = l.byteOffset + l.byteLength; }
  assert.equal(end, STATE_BYTES);
});

test('after an order the city is whole only once the order is answered and its pieces have come', async () => {
  const port: Port = { postMessage: () => {}, onmessage: null }, sim = new Sim(port), come = (data: unknown) => port.onmessage!({ data } as MessageEvent);
  come({ whole: true }); assert.equal(sim.whole, true);
  const done = sim.order('undo_action'); come({ whole: true }); assert.equal(sim.whole, false);
  come({ answer: '1' }); assert.equal(await done, 1); assert.equal(sim.whole, false); come({ whole: true }); assert.equal(sim.whole, true);
});
test('a stopped worker releases outstanding questions and saves', async () => {
  const port: Port = { postMessage: () => {}, onmessage: null }, sim = new Sim(port);
  const city = sim.ask('buildings'), saved = sim.save('map', []);
  port.onmessage!({ data: 'Broken city' } as MessageEvent);
  await assert.rejects(city, /Broken city/);
  assert.equal(await saved, 'Broken city');
  await assert.rejects(sim.ask('buildings'), /Broken city/);
});
test('a city that is refused is told, and saves are checked in the order they were asked', async () => {
  const sent: unknown[] = [], port: Port = { postMessage: order => sent.push(order), onmessage: null }, sim = new Sim(port), come = (data: unknown) => port.onmessage!({ data } as MessageEvent);
  assert.equal(sim.refused, ''); come({ refused: 'too old' }); assert.equal(sim.refused, 'too old'); assert.equal(sim.failed, '');
  const first = sim.check('save/a'), second = sim.check(new ArrayBuffer(4)); assert.deepEqual(sent[0], { check: 'save/a' });
  come({ checked: 'too old' }); come({ checked: '' }); assert.deepEqual([await first, await second], ['too old', '']);
});
