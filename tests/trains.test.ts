// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import makes from '../made/makes.json' with { type: 'json' };
import { Trains, type Pulled } from '../src/render/trains.ts';

const of = (name: string) => makes.makes.find(m => m.name === name)! as Pulled & { towed?: string[] }, lorry = of('timber_truck'), behind = lorry.towed!.map(of), near = (a: number, b: number, by = 0.01) => assert.ok(Math.abs(a - b) < by, `${a} for ${b}`);
const pose = (t: Trains, id: number, k: number) => [...t.poses.subarray((id * 2 + k) * 5, (id * 2 + k) * 5 + 5)] as [number, number, number, number, number];

test('a lorry that just came has its dolly and trailer straight behind, on the same slope', () => {
  const t = new Trains(); t.pull(3, 10, 5, 20, 0, 0, 0, lorry, behind);
  const [x, y, z, h] = pose(t, 3, 0); near(x, 10); near(y, 5); near(z, 20 - 4.6 - 3.6); near(h, 0); near(pose(t, 3, 1)[2], 20 - 4.6 - 3.6 - 8.7);
  t.pull(4, 0, 0, 0, Math.PI / 2, 0.1, 0, lorry, behind); const [a, b, , side, tip] = pose(t, 4, 1); near(side, Math.PI / 2); near(tip, 0.1); near(a, -16.9 * Math.cos(0.1)); near(b, -16.9 * Math.sin(0.1));
});
test('in a circle they cut the corner as far as trailers do, and after a jump stand straight again', () => {
  const t = new Trains(), R = 30; let at = 0;
  for (let i = 0; i < 4000; i++) { at = i * 0.005; t.pull(0, R * Math.sin(at), 0, R * Math.cos(at), at + Math.PI / 2, 0, i, lorry, behind); }
  const hitch = Math.hypot(R, 4.6), first = Math.sqrt(hitch ** 2 - 3.6 ** 2), [x, , z] = pose(t, 0, 0), [u, , w] = pose(t, 0, 1);
  near(Math.hypot(x, z), first, 0.05); near(Math.hypot(u, w), Math.sqrt(first ** 2 - 8.7 ** 2), 0.1);
  t.pull(0, 500, 0, 0, 0, 0, 5000, lorry, behind); near(pose(t, 0, 1)[0], 500); near(pose(t, 0, 1)[2], -16.9);
});
