// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { waterBy } from '../src/play/berth.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'), detailed = Object.keys(JSON.parse(read('made/closeups.json')) as object);
test('only vehicles with a model for near may be driven, and each has its files and a name', () => {
  assert.match(read('src/main.ts'), /const models = \[[^\]]*\]\.filter\(isDetailed\)/);
  const names = read('src/drive/drive.ts').match(/const NAMES[^{]*\{([^}]*)\}/)![1]!;
  assert.deepEqual([...names.matchAll(/(\w+): '/g)].map(m => m[1]).sort(), detailed.sort());
  for (const name of detailed) for (const file of ['.bin', '_albedo.webp', '_orm.webp', '_lamps.webp']) assert.ok(existsSync(new URL(`../public/cars/close/${name}${file}`, import.meta.url)), name + file);
});
test('a jet ski goes to the nearest deep water, facing out over it', () => {
  // A lake east of 100.
  const lake = (x: number) => (x - 100) * 0.2, at = waterBy(lake, 0, 50, 1)!;
  assert.ok(at.x > 136 && at.x < 160 && Math.abs(at.z - 50) < 60, JSON.stringify(at)); assert.ok(-Math.sin(at.heading) > 0.9);
  assert.deepEqual(waterBy(lake, 200, 50, 1), { x: 200, z: 50, heading: 1 });
});
test('a narrow river takes it where there is no open water', () => {
  const at = waterBy(x => Math.abs(x - 60) < 8 ? 2 : 0, 0, 0, 0)!; assert.ok(Math.abs(at.x - 60) < 6, JSON.stringify(at));
});
test('a puddle or shallow water does not float it', () => {
  assert.equal(waterBy((x, z) => Math.hypot(x, z) < 2 ? 5 : 0, 0, 0, 0), undefined); assert.equal(waterBy(() => 0.5, 0, 0, 0), undefined);
});
