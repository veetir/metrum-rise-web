// SPDX-License-Identifier: GPL-3.0-or-later
/** The pieces the simulation's city is drawn from, as the game's `headless/pieces.rs` packs them, read into the page's own terms. */
import { VERTEX } from '../roads/corners.ts';
import { add, HEDGE, LOW, squareAt, squaresIn, TREES, type Plant, type Stand } from '../world/plants.ts';
import { World, type Fine } from '../world/world.ts';

/** `Kind` there, by number. */
export const KINDS = ['land', 'names', 'buildings', 'roads', 'ground', 'yards', 'plants', 'things', 'parked', 'plots', 'shape', 'roadside', 'worked', 'felled', 'deposits', 'smoke'] as const;
export type Kind = typeof KINDS[number];
/** Words of four bytes; none when the piece is gone. */
export interface Piece { kind: Kind; x: number; z: number; words: Uint32Array }
export interface Mesh { vertices: Float32Array; index: Uint32Array }
/** Metres of a square of graded ground, of plants. */
export const TILE = 64, GROVE = 128;

const floats = (w: Uint32Array, from: number, count: number) => new Float32Array(w.buffer, w.byteOffset + from * 4, count);
const mesh = (w: Uint32Array, at: number, stride: number): Mesh => {
  const corners = w[at]! * stride;
  return { vertices: floats(w, at + 2, corners), index: w.subarray(at + 2 + corners, at + 2 + corners + w[at + 1]!) };
};
export const meshOf = (w: Uint32Array): Mesh => mesh(w, 0, VERTEX);

/** The land as a map without roads or trees. */
export function worldOf(w: Uint32Array): World {
  const n = w[6]!, cell = floats(w, 7, 1)[0]!, all = n * n, height = floats(w, 8, all).slice(), depth = floats(w, 8 + all, all);
  let low = Infinity, high = -Infinity; for (const h of height) { low = Math.min(low, h); high = Math.max(high, h); }
  // The water's surface, run on under the shore so that the ground cuts it.
  const water = Float32Array.from(height, (h, k) => (depth[k]! > 0 ? h + depth[k]! : -Infinity)), deep = [...water.keys()].filter(k => depth[k]! > 0.5).map(k => water[k]!).sort((a, b) => a - b);
  for (let ring = 0; ring < 3; ring++) {
    const before = water.slice();
    for (let k = 0; k < all; k++) {
      if (before[k]! > -Infinity) continue;
      const i = k % n, j = (k - i) / n; let sum = 0, count = 0;
      for (let b = Math.max(j - 1, 0); b <= Math.min(j + 1, n - 1); b++) for (let a = Math.max(i - 1, 0); a <= Math.min(i + 1, n - 1); a++) { const y = before[b * n + a]!; if (y > -Infinity) { sum += y; count++; } }
      if (count) water[k] = sum / count;
    }
  }
  // The jet ski waits on the deep water nearest to where the player looks.
  const [x, , z] = floats(w, 0, 6) as unknown as [number, number, number], half = (n - 1) * cell / 2, start = { x, z, heading: 0 }; let least = Infinity;
  for (let k = 0; k < all; k++) if (depth[k]! > 1.5) { const a = (k % n) * cell - half, b = Math.floor(k / n) * cell - half, far = Math.hypot(a - x, b - z); if (far < least) { least = far; start.x = a; start.z = b; } }
  return World.of({ start, size: (n - 1) * cell, cell, samples: n, low: low - 1, high: high + 1, lake: deep.length ? deep[deep.length >> 1]! : low - 50, trees: 0, roads: [], home: [...floats(w, 0, 6)] as [number, number, number, number, number, number] },
    height, water, Uint8Array.from(w.subarray(8 + 2 * all, 8 + 3 * all)));
}

/** Head relative to a pole or lot row. Mean light over one 16 m cell. */
export interface Head { x: number; y: number; z: number; range: number; mean: number }
export type Lamps = Map<number, Head[]>;
/** Count of poles, then poles and signs. World x, y, z, turn and model number. */
export function roadsideOf(w: Uint32Array): { poles: Float32Array; signs: Float32Array } {
  const start = w.length ? 1 : 0, count = (w[0] ?? 0) * 5, rest = w.length - start - count;
  if (rest < 0 || rest % 5) throw Error('Invalid roadside piece');
  return { poles: floats(w, start, count), signs: floats(w, start + count, rest) };
}

/** The names without their packs: of the building models by number, of the cars by look, and of the things by theirs. */
export function namesOf(w: Uint32Array): { models: string[]; cars: string[]; things: Map<number, string>; lamps: Lamps } {
  const own = (name: string) => name.split(/[.:]/).at(-1)!;
  // Each blank line ends one list, even when the list itself is empty.
  const text = new TextDecoder().decode(new Uint8Array(w.buffer, w.byteOffset, w.byteLength));
  const parts: string[][] = [[]];
  for (const line of text.trimEnd().split('\n')) if (line) parts.at(-1)!.push(line); else parts.push([]);
  const [models = [], cars = [], things = [], heads = []] = parts;
  const lamps: Lamps = new Map();
  for (const line of heads) {
    const [code, x, y, z, range, mean] = line.split(' ').map(Number) as [number, number, number, number, number, number];
    if (!(range > 0 && mean > 0)) throw new Error('Invalid lamp ' + line);
    const list = lamps.get(code) ?? []; list.push({ x, y, z, range, mean }); lamps.set(code, list);
  }
  return { lamps, models: models.map(own), cars: cars.map(own), things: new Map(things.map(line => { const [number, name] = line.split(' '); return [Number(number), own(name!)]; })) };
}

/** A fence's post or panel, a garden prop or a row of graves. `rise`: how much it goes up for each metre along its x; `stretch`: how much longer it is that way. */
export interface Thing { number: number; variant: number; x: number; y: number; z: number; yaw: number; rise: number; stretch: number }
export function thingsOf(w: Uint32Array): Thing[] {
  const f = floats(w, 0, w.length);
  return Array.from({ length: w.length / 16 }, (_, i) => { const k = i * 16, r = (n: number) => f[k + n]!; return { number: r(12), variant: r(13), x: r(3), y: r(7), z: r(11), yaw: Math.atan2(r(2), r(10)), rise: r(4), stretch: Math.hypot(r(0), r(8)) }; });
}

export interface Stood { /** The game's handle, both halves. */ handle: readonly [number, number]; model: number; x: number; y: number; z: number; yaw: number; look: number; /** Hours it has been built for, and those that takes, 0 when it is finished. */ worked: number; takes: number; deserted: boolean; /** Of its plot: 0 is the asset's own lot. */ form: number }
const STOOD = 11;
export function buildingsOf(w: Uint32Array): Stood[] {
  const f = floats(w, 0, w.length);
  return Array.from({ length: w.length / STOOD }, (_, i) => { const k = i * STOOD; return { handle: [w[k]!, w[k + 1]!], model: w[k + 2]!, x: f[k + 3]!, y: f[k + 4]!, z: f[k + 5]!, yaw: f[k + 6]!, look: w[k + 7]!, worked: f[k + 8]!, takes: f[k + 9]!, deserted: (w[k + 10]! & 1) > 0, form: w[k + 10]! >>> 1 }; });
}

/** A graded square: its exact heights, what lies on each square metre, the bare ground (place and normal) and what is laid on it. */
export function groundOf(w: Uint32Array): { fine: Fine; /** 0 wild, 1 taken, 2 lawn. */ taken: Uint8Array; bare: Mesh; dressed: Mesh } {
  const side = TILE * 2 + 1, half = (side * side + 1) / 2, [low, step] = floats(w, 0, 2) as unknown as [number, number], at = 2 + half + TILE * TILE / 4, bare = mesh(w, at, 6);
  return { fine: { low, step, steps: new Uint16Array(w.buffer, w.byteOffset + 8, side * side) }, taken: new Uint8Array(w.buffer, w.byteOffset + (2 + half) * 4, TILE * TILE), bare, dressed: mesh(w, at + 2 + w[at]! * 6 + w[at + 1]!, VERTEX) };
}

/** The game's garden plants by their number there. */
const YARD: Readonly<Record<number, number>> = { 6: 0, 7: 1, 8: 2, 9: 3, 10: 4, 11: 5, 15: 6, 16: 7, 18: 8, 19: 9, 20: 10 };
/** Garden plants, which stand with the things under numbers below nought. */
const GARDEN = ['punaherukka', 'punaherukka_nuori', 'omenapuu_vanha', 'omenapuu_kalteva', 'omenapuu_nuori'], GARDEN_FIRST = 21;
export const gardenName = (number: number): string | undefined => GARDEN[-1 - number];
const LOW_FIRST = TREES.length, ROCK = LOW_FIRST + LOW.indexOf('rock_0');
/** A number from 0 up to 1 that belongs to a place. */
const unit = (x: number, z: number, salt: number) => { const s = Math.sin(x * 12.9898 + z * 78.233 + salt * 37.719) * 43758.5453; return s - Math.floor(s); };

/** A plant of the game's as the page draws it; none when it has no such plant. */
export function plantOf(px: number, _y: number, pz: number, yaw: number, scale: number, packed: number): Plant[] {
  const kind = packed & 3, pin = (packed >> 2 & 127) - 1, pick = (n: number, salt: number) => Math.floor(unit(px, pz, salt) * n);
  if (scale <= 0) return [];
  let model: number, width = scale, height = scale;
  if (kind < 2) {
    const form = pin < 0 ? pick(12, 1) : pin, minor = form % 3 === 2;
    model = form >= 12 ? form : kind * 6 + (minor ? 3 : 0) + (minor ? Math.floor(form / 3) : Math.floor(form / 3) * 2 + form % 3) % 3; height = scale * (0.82 + unit(px, pz, 2) * 0.42);
  } else if (kind === 2) { if (pin >= HEDGES[0] && pin < HEDGES[1]) model = hedgeAt(px, pz); else if (YARD[pin] === undefined) return []; else model = LOW_FIRST + YARD[pin]; }
  else { const form = pin < 0 ? pick(6, 1) : pin; if (ROCK + form >= LOW_FIRST + LOW.length) return []; model = ROCK + form; if (form >= 9) width = height = 1; }
  return [{ x: px, z: pz, yaw, width, height, model, tint: (kind < 2 ? 0.82 : 0.88) + (kind < 2 ? 0.36 : 0.24) * unit(px, pz, 3), byHand: false }];
}
/** The game's numbers of hedge pieces, from and up to. */
const HEDGES = [12, 15] as const;
const hedgeAt = (x: number, z: number) => HEDGE[Math.floor(unit(x, z, 4) * HEDGE.length)]!;

/** The land of some samples after it was shaped or painted. */
export function shapeOf(w: Uint32Array): { i: number; j: number; wide: number; tall: number; heights: Float32Array; types: Uint32Array } {
  const [i, j, wide, tall] = w as unknown as [number, number, number, number], all = wide * tall; return { i, j, wide, tall, heights: floats(w, 4, all), types: w.subarray(4 + all, 4 + 2 * all) };
}

/** The plants of a square, by the page's smaller squares; those that are empty have nothing. */
export function plantsOf({ x, z, words: w }: Pick<Piece, 'x' | 'z' | 'words'>): { stands: Map<number, Stand | undefined>; garden: Thing[] } {
  const out = new Map<number, Stand | undefined>(), garden: Thing[] = [], x0 = x * GROVE, z0 = z * GROVE, plants: Plant[] = [];
  for (const key of squaresIn([x0, z0, x0 + GROVE - 0.01, z0 + GROVE - 0.01])) out.set(key, undefined);
  if (!w.length) return { stands: out, garden };
  const f = floats(w, 1, w.length - 1), many = w[0]! * 6;
  for (let k = 0; k < many; k += 6) {
    const [px, y, pz, yaw, scale, packed] = f.subarray(k, k + 6) as unknown as [number, number, number, number, number, number], pin = (packed >> 2 & 127) - 1;
    if (scale > 0 && (packed & 3) === 2 && GARDEN[pin - GARDEN_FIRST]) garden.push({ number: GARDEN_FIRST - 1 - pin, variant: 0, x: px, y, z: pz, yaw, rise: 0, stretch: -scale });
    plants.push(...plantOf(px, y, pz, yaw, scale, packed));
  }
  // Hedges come as their two ends, and stand here as pieces a metre long.
  for (let k = many; k < f.length; k += 4) {
    const dx = f[k + 2]! - f[k]!, dz = f[k + 3]! - f[k + 1]!, long = Math.hypot(dx, dz), count = Math.max(Math.round(long), 1);
    for (let i = 0; i < count; i++) { const t = (i + 0.5) / count, px = f[k]! + dx * t, pz = f[k + 1]! + dz * t; plants.push({ x: px, z: pz, yaw: Math.atan2(-dz, dx), width: 1, height: 1, model: hedgeAt(px, pz), tint: 0.88 + 0.24 * unit(px, pz, 3), byHand: false }); }
  }
  for (const [key, stand] of add(new Map(), plants.filter(p => out.has(squareAt(p.x, p.z))))) out.set(key, stand);
  return { stands: out, garden };
}
