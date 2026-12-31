// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VERTEX, ZONE } from '../src/roads/corners.ts';
import { begin, lay, MOST, PIECE, SIDE, sow } from '../src/world/litter.ts';

/** A flat strip along z from `x0` to `x1`, `y` high; a road counts its metres across from x = `middle`. */
const strip = (x0: number, x1: number, y: number, zone: number, half = 0, middle = 0) => {
  const at = (x: number, z: number) => { const v = Array<number>(VERTEX).fill(0); v[0] = x; v[1] = y; v[2] = z; v[4] = 1; v[6] = x - middle; v[7] = z; v[9] = half; v[10] = zone; return v; };
  return { vertices: new Float32Array([at(x0, -8), at(x1, -8), at(x1, 48), at(x0, 48)].flat()), index: new Uint32Array([0, 2, 1, 0, 3, 2]) };
};
const pieces = new Float32Array(MOST * PIECE);
/** A street with its middle at x = 16, a kerb and a sidewalk on its right, and a yard at 24 to 32. */
const street = (open = () => true) => { begin(); for (const s of [strip(12.5, 19.5, 0, ZONE.asphalt, 3.5, 16), strip(19.5, 19.75, 0.12, ZONE.kerb), strip(19.75, 21.75, 0.12, ZONE.walk)]) lay(s, [0, 3], true, 0, 0); lay(strip(24, 32, 0.3, ZONE.asphalt), [0, 3], false, 0, 0); return sow(0, 0, open, pieces); };
const all = (n: number) => Array.from({ length: n }, (_, i) => pieces.slice(i * PIECE, (i + 1) * PIECE));

test('leaves gather by the kerbs, some lie on the sidewalk and the yard, none on grass', () => {
  const { leaves, all: n } = street(), lie = all(n), on = (from: number, to: number) => lie.slice(0, leaves).filter(p => p[0]! >= from && p[0]! < to).length;
  assert.ok(leaves > 300 && leaves < 1300, `${leaves}`); assert.ok(on(18.5, 19.5) + on(12.5, 13.5) > 4 * on(13.5, 18.5)); assert.ok(on(19.75, 21.75) > 80); assert.ok(on(24, 32) > 50);
  for (const p of lie) { assert.ok(p[0]! > 12.2 && (p[0]! < 22 || p[0]! > 23.7)); assert.ok(p[2]! >= 0 && p[2]! <= SIDE); const y = p[0]! < 19.4 ? 0 : p[0]! < 22 ? 0.12 : 0.3; if (Math.abs(p[0]! - 19.6) > 0.3) assert.ok(p[1]! - y > 0 && p[1]! - y < 0.03, `${p[0]} ${p[1]}`); }
});
test('a square looks the same every time', () => { const { all: n } = street(), was = pieces.slice(0, n * PIECE); begin(); sow(0, 0, () => true, pieces); assert.equal(street().all, n); assert.deepEqual(pieces.slice(0, n * PIECE), was); });
test('stones come after the leaves, and what is drawn farthest comes first', () => {
  const { leaves, all: n } = street(), lie = all(n); assert.ok(n > leaves); lie.forEach((p, i) => { assert.equal(p[3]! > 0, i < leaves); if (i && i !== leaves) assert.ok(p[7]! <= lie[i - 1]![7]!); });
});
test('nothing lies where the ground is overhead, or where there is no paving', () => { assert.equal(street(() => false).all, 0); begin(); assert.equal(sow(0, 0, () => true, pieces).all, 0); });
