// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DrivenCar } from '../src/drive/car.ts';
import type { Bin, FullBins } from '../src/drive/jobs.ts';
import { Helper } from '../src/drive/helper.ts';
import { Walker } from '../src/drive/walker.ts';
import { YardBins, type Fall } from '../src/drive/yard_bins.ts';
import { flat } from './flat.ts';

interface One { at: [number, number, number]; kind: number; place?: number; yaw?: number; sacks?: number; fall?: Fall | null; litter?: number[] }
const settle = () => new Promise<void>(done => { setImmediate(done); });
/** Bins that a simulation would tell of, all of the building '7', and what it is asked. */
async function yard(all: One[]) {
  const asked: unknown[][] = []; let wait: Promise<void> | undefined;
  const bins = new YardBins(async <T>(...q: readonly unknown[]): Promise<T> => {
    asked.push([...q]); const [what, a, b, , d] = q as [string, never, never, never, never];
    if (what === 'get_garbage_bins') { const told = { whole: true, bins: all.map((o, place) => ({ key: '7', place, sacks: 0, yaw: 0, fall: null, litter: [], tips: [4, 4, 8, null][o.kind]!, ...o })).filter(o => Math.floor(o.at[0] / 64) * 64 === a && Math.floor(o.at[2] / 64) * 64 === b) }; await wait; return told as T; }
    if (what === 'push_garbage_bin') { const o = all[b]!; return (o.fall = [o.at[0], 0, o.at[2] + 1.7 * Math.sign(d), d < 0 ? Math.PI : 0]) as T; }
    return true as T;
  });
  const run = async (seconds: number, above = 2) => { for (let t = 0; t < seconds; t += 1 / 60) { bins.step(1 / 60, 0, 2, 0, above); await settle(); } };
  await run(0.8); return { bins, asked, run, hold: (until: Promise<void> | undefined) => { wait = until; } };
}
const drive = async (bins: YardBins, speed: number, run: (s: number) => Promise<void>, from = 20) => {
  const heard: string[] = [], car = new DrivenCar(flat({ bins }), what => { if (what !== 'scrape') heard.push(what); }); car.place(0, from, 0); car.speed = speed;
  for (let k = 0; k < 90; k++) { car.advance(1 / 60, 0.2, 0, false, []); await run(1 / 120); } return { car, heard };
};

test('bins are asked for near the eye and not from far above; what changed is drawn anew, what did not is left', async () => {
  const none = await yard([]); none.asked.length = 0; await none.run(1, 300); assert.deepEqual(none.asked, []);
  const all: One[] = [{ at: [5, 0, 5], kind: 0 }, { at: [200, 0, 5], kind: 2 }, { at: [900, 0, 5], kind: 2 }], { bins, run, asked } = await yard(all); assert.deepEqual([...bins.all()].map(b => b.x).sort(), [200, 5]);
  assert.deepEqual(asked.find(q => q[0] === 'get_garbage_bins')!.slice(3), [64]);
  const { round } = bins; await run(4); assert.equal(bins.round, round); all[0]!.sacks = 2; await run(8); assert.ok(bins.round > round); assert.equal(bins.find('7', 0)!.sacks, 2);
  all.shift(); bins.changed([0, 0, 10, 10]); await run(0.6); assert.ok(!bins.at(5, 5).length);
});

test('a slow car stops at a bin, a fast one knocks it over once and drives on a little slower; it lies there and is solid', async () => {
  const slow = await yard([{ at: [0, 0, 5], kind: 0 }]), held = await drive(slow.bins, 3, slow.run, 9); assert.ok(held.car.z > 5 + 0.34 + held.car.size.long / 2 - 0.1, `${held.car.z}`); assert.ok(!slow.asked.some(q => q[0] === 'push_garbage_bin')); assert.ok(held.heard.includes('hit_metal'));
  const fast = await yard([{ at: [0, 0, 5], kind: 0 }]), gone = await drive(fast.bins, 14, fast.run), bin = fast.bins.find('7', 0)!; assert.ok(gone.car.z < 2, `${gone.car.z}`); assert.deepEqual(gone.heard.filter(h => h !== 'bank'), ['bin']); assert.ok(gone.car.speed > 10);
  const [, , , vx, vz] = fast.asked.find(q => q[0] === 'push_garbage_bin') as [string, string, number, number, number]; assert.ok(Math.abs(vx) < 0.5 && vz < -10, `${vx} ${vz}`);
  await fast.run(1); assert.deepEqual(bin.fall, [0, 0, 3.3, Math.PI]); assert.equal(fast.bins.moving.length, 0); assert.ok(Math.abs(bin.pose.tip - Math.PI / 2) < 1e-6 && bin.pose.lid > 1); assert.ok(fast.bins.at(0, 3.3).includes(bin)); assert.equal(bin.struck, false);
  const large = await yard([{ at: [0, 0, 5], kind: 2 }]); assert.ok((await drive(large.bins, 5.5, large.run, 10)).heard.includes('hit_metal')); assert.ok(!large.asked.some(q => q[0] === 'push_garbage_bin'));
  const shed = await yard([{ at: [0, 0, 5], kind: 3 }]); await drive(shed.bins, 20, shed.run); assert.ok(!shed.asked.some(q => q[0] === 'push_garbage_bin'));
});

test('walking into a bin moves nothing', async () => {
  const { bins, asked } = await yard([{ at: [0, 0, 5], kind: 0 }]), w = new Walker(flat({ bins }), () => {}); w.stand(0, 0, 8, 0); for (let k = 0; k < 120; k++) w.advance(1 / 60, 0, -1, 5, []);
  assert.ok(w.z > 5.34 && w.z < 6, `${w.z}`); assert.ok(!asked.some(q => q[0] === 'push_garbage_bin')); assert.equal(bins.find('7', 0)!.fall, undefined);
});

test('an answer from before a knock does not set the bin up again', async () => {
  const { bins, run, hold } = await yard([{ at: [0, 0, 5], kind: 0 }]); let go = () => {}; hold(new Promise(r => { go = r; })); bins.changed([0, 0, 9, 9]); await run(0.3);
  const bin = bins.find('7', 0)!; assert.ok(bins.push(bin, 0, -9, 0, 1)); assert.ok(!bins.push(bin, 0, -3, 0, 1)); await settle(); assert.ok(bin.motion); const told = bin.fall; go(); hold(undefined); await settle(); await settle(); assert.equal(bin.fall, told); assert.ok(told);
});

test('a fallen bin turns over its bottom edge and never dips under the ground', async () => {
  const { bins } = await yard([{ at: [0, 0, 5], kind: 0 }]), bin = bins.find('7', 0)!; bins.push(bin, 0, 9, 0, -1); await settle(); let frames = 0;
  for (; bin.motion; frames++) { bins.step(1 / 60, 0, 2, 0, 2); const { y, tip } = bin.pose; for (const z of [-0.3, 0.3]) assert.ok(y - z * Math.sin(tip) > -0.001, `${y} ${tip}`); } assert.ok(frames > 25 && frames < 34, `${frames}`);
});

/** A garbage truck with its nose to -z at the origin, and bins that the yard has too. */
async function round(all: One[], shed: Fall | null = null) {
  const { bins, asked, run: turn } = await yard(all), full: FullBins[] = [{ key: '7', kerb: [0, 0, 5], stop: [0, 0, 0], shed, bins: all.flatMap((o, place): Bin[] => (o.kind === 3 ? [] : [{ at: o.at, yaw: o.yaw ?? 0, kind: o.kind, place, sacks: o.sacks ?? 0, load: 3, fall: o.fall ?? null }])) }], emptied: number[] = [];
  const helper = new Helper(flat({ bins }), (_, bin) => { emptied.push(bin.place); full[0]!.bins = full[0]!.bins.filter(b => b.place !== bin.place); }, () => {}), on = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 }, seen: [step: string, x: number, z: number, open: number, tip: number][] = [];
  const run = async (seconds: number, until?: string) => { for (let k = 0; k < seconds * 60 && (helper.step !== until || !k); k++) { helper.advance(1 / 60, on, 0, full, false); seen.push([helper.step, helper.pose.x, helper.pose.z, helper.hut?.open ?? 0, helper.held[0]?.tip ?? 0]); if (k % 6 === 0) await turn(0.09); } return helper.step; };
  return { bins, asked, helper, run, emptied, seen };
}
test("a helper takes the very bin that stood there, and its sacks and litter go with its load", async () => {
  const { bins, asked, helper, run, emptied } = await round([{ at: [5, 0, 6], kind: 2, sacks: 2, litter: [1, 0, 1, 0, 14] }]), bin = bins.find('7', 0)!; await run(20, 'to_lift'); assert.ok(bin.held && helper.held[0]!.sack && !bins.at(5, 6).length); assert.deepEqual(asked.filter(q => q[0] === 'hold_garbage_bin'), [['hold_garbage_bin', '7', 0, true]]);
  await run(20, 'unhang'); assert.deepEqual(emptied, [0]); assert.ok(!helper.held[0]!.sack && !bin.sacks && !bin.litter.length); await run(20, 'in_cab'); assert.ok(!bin.held && bins.at(5, 6).includes(bin)); assert.equal([...bins.all()].length, 1); assert.deepEqual(asked.filter(q => q[0] === 'hold_garbage_bin').at(-1), ['hold_garbage_bin', '7', 0, false]);
});
test('one that lies is stood up first, three seconds longer, and put back to where it belongs', async () => {
  const { bins, run, seen, helper } = await round([{ at: [5, 0, 6], kind: 0, fall: [6, 0, 7.5, 0.6] }]), bin = bins.find('7', 0)!; assert.deepEqual(bin.fall, [6, 0, 7.5, 0.6]); await run(20, 'grab'); await run(2); assert.ok(helper.held[0]!.tip > 0.3); await run(20, 'to_lift');
  const grab = seen.filter(s => s[0] === 'grab').length / 60; assert.ok(grab > 3.35 && grab < 3.8, `${grab}`); await run(40, 'in_cab'); assert.equal(bin.fall, undefined); assert.deepEqual([bin.x, bin.z], [5, 6]);
});
test('from a shed two trips are walked through its door, which is shut again, and the rest counts with the second', async () => {
  const at: Fall = [9, 0, 8, -Math.PI / 2], { bins, run, emptied, seen, helper } = await round([{ at: [9, 0, 8], yaw: -Math.PI / 2, kind: 3 }, ...[7, 8, 9].map((z): One => ({ at: [9, 0, z - 0.2], yaw: -Math.PI / 2, kind: 2 }))], at), shed = bins.find('7', 0)!;
  assert.ok(bins.find('7', 2)!.shed === shed); await run(20, 'grab'); assert.ok(shed.held && helper.hut!.open > 0.9); await run(120, 'in_cab'); assert.deepEqual([...emptied].sort(), [1, 2, 3]); assert.equal(seen.filter((s, i) => s[0] === 'lift' && seen[i - 1]![0] !== 'lift').length, 2); assert.ok(!shed.held && !helper.hut);
  // Nobody walks through its walls: into it only by the door, which looks to -x.
  for (const [step, x, z, open] of seen) if (step !== 'in_cab' && Math.abs(x - 9) < 2.6 && Math.abs(z - 8) < 1.8) assert.ok(Math.abs(z - 8) < 1.3, `${step} ${x} ${z} ${open}`);
});
test('they walk round the bins that stand, full or emptied', async () => {
  // One straight between the truck's rear and another further off.
  const { run, seen, emptied } = await round([{ at: [0, 0, 10], kind: 2 }, { at: [0, 0, 15], kind: 2 }]); await run(80); assert.deepEqual(emptied, [0, 1]); let near = Infinity; const from = seen.findIndex(s => s[2] > 13); assert.ok(from > 0);
  for (const [step, x, z] of seen.slice(from)) if (step !== 'in_cab') near = Math.min(near, Math.hypot(x, z - 10)); assert.ok(near > 0.68, `${near}`);
});
