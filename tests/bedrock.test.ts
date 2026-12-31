// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bedrock, type Land } from '../src/world/bedrock.ts';
import type { Rect } from '../src/world/terrain.ts';
import { BARE, COVERED } from '../src/world/types.ts';

const n = 129, cell = 4, half = 256, lake = 80, at = (x: number, z: number) => Math.round((z + half) / cell) * n + Math.round((x + half) / cell);
/** A lake with one round island of a type, 4 m high, or a plain when it has no shore. */
function land(type: number, plain = false): Land {
  const natural = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) natural[j * n + i] = plain ? 90 : Math.max(84 - Math.hypot(i * cell - half, j * cell - half) * 0.12, 74);
  return { header: { size: 512, cell, samples: n, lake }, half, natural, height: natural.slice(), water: new Float32Array(n * n).fill(-Infinity), biome: new Uint8Array(n * n).fill(type) };
}
function stroke(l: Land, x: number, z: number, r: number, change: (v: number) => number): Rect {
  const to = (v: number) => Math.round((v + half) / cell), rect: Rect = [to(x - r), to(z - r), to(x + r), to(z + r)];
  for (let j = rect[1]; j <= rect[3]; j++) for (let i = rect[0]; i <= rect[2]; i++) if (Math.hypot(i * cell - half - x, j * cell - half - z) <= r) l.biome[j * n + i] = change(l.biome[j * n + i]!);
  return rect;
}
const area = (r: Bedrock, x: number, z: number, reach: number) => { let m = 0; for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) if (r.over(x + i, z + j) > 0) m++; return m; };
const same = (a: Bedrock, b: Bedrock) => { assert.deepEqual(a.bare, b.bare); assert.deepEqual(a.rise, b.rise); assert.deepEqual(a.shows, b.shows); };

test('an islet has rock on its shore, a beach and a meadow have none', () => {
  assert.ok(area(new Bedrock(land(3)), 0, 0, 60) > 400); assert.equal(area(new Bedrock(land(8, true)), 0, 0, 200), 0);
  for (const change of [() => 14, (v: number) => v | COVERED]) {
    const l = land(3); stroke(l, 0, 0, 60, change); assert.equal(area(new Bedrock(l), 0, 0, 48), 0);
    // A strip of it along one side only.
    const part = land(3); stroke(part, 36, 0, 14, change); const rock = new Bedrock(part); assert.equal(area(rock, 36, 0, 6), 0); assert.ok(area(rock, -30, 0, 14) > 30);
  }
});
test('one sample of beach on a rocky shore is not rock', () => {
  const l = land(3), rock = new Bedrock(l), k = rock.bare.findIndex((v, i) => v > 150 && l.natural[i]! > lake + 0.1); assert.ok(k > 0); l.biome[k] = 14;
  rock.retyped([k % n, Math.floor(k / n), k % n, Math.floor(k / n)]); assert.equal(rock.bare[k], 0); same(rock, new Bedrock(l));
});
test('Expose rock raises rock inside the stroke and nowhere else, and Cover rock takes it away', () => {
  const l = land(8, true), rock = new Bedrock(l); rock.retyped(stroke(l, 20, 30, 24, v => v | BARE));
  assert.ok(area(rock, 20, 30, 20) > 700); assert.equal(area(rock, 20, 30, 40), area(rock, 20, 30, 30), 'none beyond the edge');
  let top = 0; for (let x = 0; x < 40; x++) top = Math.max(top, rock.over(x, 30)); assert.ok(top > 0.5 && top < 3.5, `${top}`);
  same(rock, new Bedrock(l));
  rock.retyped(stroke(l, 20, 30, 24, v => v & 15 | COVERED)); assert.equal(area(rock, 20, 30, 40), 0); same(rock, new Bedrock(l));
});
test('a new shape of the land gives the rock that a fresh start would', () => {
  const l = land(3), rock = new Bedrock(l), rect: Rect = [70, 60, 78, 66];
  for (let j = rect[1]; j <= rect[3]; j++) for (let i = rect[0]; i <= rect[2]; i++) l.natural[j * n + i] = l.height[j * n + i] = 86;
  const before = new Map(rock.rise); rock.reshaped(rect); assert.notDeepEqual(rock.rise, before); same(rock, new Bedrock(l));
});
test('rock gives way under a road and comes back after it', () => {
  const l = land(8, true); stroke(l, 0, 0, 30, v => v | BARE); const rock = new Bedrock(l), before = new Map(rock.rise), on = (i: number, j: number) => Math.abs(j - half) < 4 && i >= 0;
  rock.settle([[-40, -4, 40, 4]], on); for (let x = -25; x < 25; x++) assert.equal(rock.over(x, 0), 0); assert.ok(area(rock, 0, 18, 8) > 50, 'beside the road it stays');
  rock.settle([[-40, -4, 40, 4]], () => false); assert.deepEqual(rock.rise, before);
});
test('rock keeps its height where the ground is cut down for a road', () => {
  const l = land(8, true); stroke(l, 0, 0, 30, v => v | BARE); const rock = new Bedrock(l), was = rock.over(0, 0), k = at(0, 0), i = k % n, j = Math.floor(k / n);
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) l.height[k + b * n + a] = 88;
  rock.graded([i - 1, j - 1, i + 1, j + 1]); assert.ok(Math.abs(rock.over(0, 0) - Math.max(was, 0) - 2) < 0.5, `${was} ${rock.over(0, 0)}`);
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) l.height[k + b * n + a] = 90;
  rock.graded([i - 1, j - 1, i + 1, j + 1]); assert.ok(Math.abs(rock.over(0, 0) - was) < 0.002);
});
