// SPDX-License-Identifier: GPL-3.0-or-later
/** Plants as a value: what stands in each square of the map. */

/** Metres of a square, and numbers of one plant: x, z, yaw, width, height, then model, tint and whether it was planted by hand. */
export const SQUARE = 32, NUMBERS = 6;
export type Stand = Uint16Array;
/** Squares with nothing in them are not there. A square that changes is a new array. */
export type Stands = ReadonlyMap<number, Stand>;
export interface Plant { x: number; z: number; yaw: number; width: number; height: number; model: number; tint: number; byHand: boolean }
export type Area = [number, number, number, number];

const numbered = (...names: string[]) => names.flatMap(name => [0, 1, 2].map(k => `${name}_${k}`));
/** The models by number: trees, which have pictures for the distance, then the low plants, rocks and dead wood of `public/low`. The maps hold the numbers. */
export const TREES = numbered('pine', 'spruce', 'birch', 'aspen', 'alder', 'rowan', 'snag');
export const LOW = ['lilac', 'spirea', 'rose', 'cotoneaster', 'mugo', 'juniper', 'peony', 'lupine', 'hydrangea', 'rhododendron', 'summer_flowers', ...numbered('hedge'), 'rock_0', 'rock_1', 'rock_2', 'rock_3', 'rock_4', 'rock_5', ...numbered('stump', 'trunk')];
const MODELS = [...TREES, ...LOW], from = (name: string) => MODELS.flatMap((m, i) => (m === name || m.startsWith(`${name}_`) ? [i] : []));
export const HEDGE = from('hedge');
/** Plants keep apart from their own sort only: flowers grow under trees. */
export type Sort = 'tree' | 'yard' | 'rock';
const ROCKS = from('rock')[0]!;
export const sortOf = (model: number): Sort => (model < TREES.length ? 'tree' : model < ROCKS ? 'yard' : 'rock');

const HALF = 32768, GRAIN = 65536 / SQUARE, TURN = 65536 / (Math.PI * 2), SIZE = 8192, ROW = 1 << 12;
const square = (v: number) => Math.floor(v / SQUARE);
/** Squares are counted from the middle of the map. */
export const squareAt = (x: number, z: number) => (square(z) + HALF) * 65536 + square(x) + HALF;
const column = (key: number) => key % 65536 - HALF, row = (key: number) => Math.floor(key / 65536) - HALF;
export const areaOf = (keys: Iterable<number>): Area | undefined => {
  let a: Area | undefined;
  for (const key of keys) { const x = column(key) * SQUARE, z = row(key) * SQUARE; a = a ? [Math.min(a[0], x), Math.min(a[1], z), Math.max(a[2], x + SQUARE), Math.max(a[3], z + SQUARE)] : [x, z, x + SQUARE, z + SQUARE]; }
  return a;
};
export function* squaresIn([x0, z0, x1, z1]: readonly [number, number, number, number]): Generator<number> {
  for (let b = square(z0); b <= square(z1); b++) for (let a = square(x0); a <= square(x1); a++) yield (b + HALF) * 65536 + a + HALF;
}

const limit = (v: number, most: number) => Math.min(Math.max(Math.round(v), 0), most);
function write(to: number[], p: Plant): void {
  to.push(limit((p.x - square(p.x) * SQUARE) * GRAIN, 65535), limit((p.z - square(p.z) * SQUARE) * GRAIN, 65535), Math.round(p.yaw * TURN) & 65535,
    limit(p.width * SIZE, 65535), limit(p.height * SIZE, 65535), p.model | limit((p.tint - 0.8) * 160, 63) << 6 | (p.byHand ? ROW : 0));
}
export function read(key: number, s: Stand, at: number): Plant {
  const last = s[at + 5]!;
  return { x: column(key) * SQUARE + s[at]! / GRAIN, z: row(key) * SQUARE + s[at + 1]! / GRAIN, yaw: s[at + 2]! / TURN, width: s[at + 3]! / SIZE, height: s[at + 4]! / SIZE, model: last & 63, tint: (last >> 6 & 63) / 160 + 0.8, byHand: last >= ROW };
}
export const count = (stands: Stands) => { let n = 0; for (const s of stands.values()) n += s.length / NUMBERS; return n; };

/** The same squares with more plants in some. */
export function add(stands: Stands, plants: readonly Plant[]): Stands {
  const fresh = new Map<number, number[]>(), next = new Map(stands);
  for (const p of plants) { const key = squareAt(p.x, p.z); let to = fresh.get(key); if (!to) fresh.set(key, to = [...stands.get(key) ?? []]); write(to, p); }
  for (const [key, list] of fresh) next.set(key, Uint16Array.from(list));
  return next;
}
/** Counts per square, then the low and high bytes of each field in square order. */
export function forest(raw: ArrayBuffer, size: number, plants: number): Stands {
  const side = size / SQUARE, squares = side * side;
  if (!Number.isInteger(side) || raw.byteLength !== 2 * (squares + plants * NUMBERS)) throw Error('Invalid plant data');
  const counts = new Uint16Array(raw, 0, squares), bytes = new Uint8Array(raw, squares * 2);
  const fields = new Uint16Array(plants * NUMBERS), stands = new Map<number, Stand>();
  for (let k = 0; k < NUMBERS; k++) {
    const low = k * 2 * plants, high = low + plants;
    for (let i = 0; i < plants; i++) fields[i * NUMBERS + k] = bytes[low + i]! + bytes[high + i]! * 256;
  }
  for (let k = NUMBERS - 1; k < fields.length; k += NUMBERS) if ((fields[k]! & 63) >= MODELS.length) throw Error('Unknown plant model');
  let at = 0;
  for (let k = 0; k < squares; k++) {
    const n = counts[k]! * NUMBERS;
    if (n) stands.set(squareAt(k % side * SQUARE - size / 2, Math.floor(k / side) * SQUARE - size / 2), fields.subarray(at, at + n));
    at += n;
  }
  if (at !== fields.length) throw Error('Incorrect plant count');
  return stands;
}

const PRESETS = ['pine', 'spruce', 'birch', 'aspen', 'grey_alder', 'rowan', 'dead_tree', 'mixed_forest', 'scattered_trees', 'young_forest', 'rock', 'stump', 'fallen_trunk',
  'lilac', 'spirea', 'rugosa_rose', 'cotoneaster', 'mountain_pine', 'juniper', 'peony', 'lupine', 'hydrangea', 'rhododendron', 'summer_flowers'] as const;
/** What the brush can plant, by the simulation's names. */
export type PresetId = (typeof PRESETS)[number];
/** From the lilac on they belong in gardens. */
export const inYards = (id: PresetId): boolean => PRESETS.indexOf(id) >= PRESETS.indexOf('lilac');
/** Minimum plant capacity, including the original stands. */
export const MOST = 100_000;
