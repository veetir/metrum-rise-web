// SPDX-License-Identifier: GPL-3.0-or-later
/** Where leaves and grit lie: along the kerbs, against the backs of sidewalks and on the paving of yards. Every piece follows from its place alone, so it lies where it lay when one comes back. Knows of no drawing. */
import { VERTEX, ZONE } from '../roads/corners.ts';

/** Metres of a square; numbers of a piece: x, y, z and its size, below nought for a stone; its three turns, and how far off it is still drawn. */
export const SIDE = 32, PIECE = 8;
/** The most pieces in a square, and how far off the last leaves and stones are drawn, metres. */
export const MOST = 3000, LEAVES_TO = [45, 115] as const, STONES_TO = [16, 34] as const;
/** The game's numbers (street_litter.gd): how much lies about, leaves and stones along a metre of road and leaves along one of sidewalk, a yard's leaves a square metre. */
const AMOUNT = 0.6, LEAVES = 22, STONES = 12, WALKED = 11, YARD = 240 / 36;
/** How far from the kerb and from a sidewalk's back they lie, and the metres between two drifts and how long one is. */
const KERB = 0.42, BACK = 0.3, DRIFTS = 9, DRIFT = 0.8;
/** Metres over the ground. */
const LIFT = 0.012;
/** The ground is looked at in cells of this size, with some around the square. */
const CELL = 0.25, N = SIDE / CELL, RIM = 3, WIDE = N + RIM * 2;
const NONE = 0, ROAD = 1, HARD = 2, WALK = 3, PAVED = 4;

interface Ground { vertices: Float32Array; index: Uint32Array }
const what = new Uint8Array(WIDE * WIDE), face = new Int32Array(WIDE * WIDE), high = new Float32Array(WIDE * WIDE);
/** Of each triangle met: its height, the way across the road and along it, each at the square's corner and for a metre of x and z; and half the road's width. */
let faces = new Float32Array(10 * 1024), many = 0;

/** A number from 0 up to 1 that belongs to a cell. */
const dice = (i: number, j: number, salt: number): number => { let h = Math.imul(i, 1597334677) ^ Math.imul(j, 3812015801) ^ Math.imul(salt + 1, 2654435769); h = Math.imul(h ^ h >>> 16, 2246822519); h = Math.imul(h ^ h >>> 13, 3266489917); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
/** How densely something lies `d` metres from where it gathers, over one side of it. */
const heaped = (d: number, wide: number): number => 0.7979 / wide * Math.exp(-d * d / (2 * wide * wide));
/** From two of a cell's numbers, one that is mostly near nought. */
const bell = (a: number, b: number): number => Math.sqrt(-2 * Math.log(1 - a)) * Math.cos(6.2832 * b);

/** Begins with a square. */
export function begin(): void { what.fill(NONE); high.fill(-Infinity); many = 0; }

/** Lays these triangles of a surface on the square at `x0`, `z0`. */
export function lay({ vertices: v, index }: Ground, triangles: readonly number[], road: boolean, x0: number, z0: number): void {
  const from = -RIM * CELL;
  for (const k of triangles) {
    const a = index[k]! * VERTEX, zone = v[a + 10]!, half = v[a + 9]!, kind = zone === ZONE.asphalt ? !road ? PAVED : half > 1 && half < 100 ? ROAD : HARD : zone === ZONE.gravel ? half > 1 ? ROAD : HARD : zone === ZONE.concrete && !road ? PAVED : zone === ZONE.walk ? WALK : zone === ZONE.kerb ? HARD : NONE;
    if (kind === NONE || v[a + 4]! < 0.5) continue;
    const b = index[k + 1]! * VERTEX, c = index[k + 2]! * VERTEX, ax = v[a]! - x0, az = v[a + 2]! - z0, ux = v[b]! - x0 - ax, uz = v[b + 2]! - z0 - az, wx = v[c]! - x0 - ax, wz = v[c + 2]! - z0 - az, d = ux * wz - uz * wx; if (Math.abs(d) < 1e-6) continue;
    const low = (p: number, q: number, r: number) => Math.max(Math.ceil((Math.min(p, q, r) - from) / CELL - 0.5), 0), top = (p: number, q: number, r: number) => Math.min(Math.floor((Math.max(p, q, r) - from) / CELL - 0.5), WIDE - 1);
    const i0 = low(ax, ax + ux, ax + wx), i1 = top(ax, ax + ux, ax + wx), j0 = low(az, az + uz, az + wz), j1 = top(az, az + uz, az + wz); if (i0 > i1 || j0 > j1) continue;
    if ((many + 1) * 10 > faces.length) { const more = new Float32Array(faces.length * 2); more.set(faces); faces = more; }
    const at = many * 10; [1, 6, 7].forEach((n, m) => { const o = v[a + n]!, p = v[b + n]! - o, q = v[c + n]! - o, gx = (p * wz - q * uz) / d, gz = (q * ux - p * wx) / d; faces[at + m * 3] = o - gx * ax - gz * az; faces[at + m * 3 + 1] = gx; faces[at + m * 3 + 2] = gz; }); faces[at + 9] = half;
    let used = false;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = from + (i + 0.5) * CELL - ax, pz = from + (j + 0.5) * CELL - az, s = (px * wz - pz * wx) / d, t = (ux * pz - uz * px) / d; if (s < -1e-5 || t < -1e-5 || s + t > 1.00001) continue;
      const y = faces[at]! + faces[at + 1]! * (px + ax) + faces[at + 2]! * (pz + az), cell = j * WIDE + i; if (y < high[cell]!) continue; high[cell] = y; what[cell] = kind; face[cell] = many; used = true;
    }
    if (used) many++;
  }
}

/** Metres from a cell to the nearest where what it lies on ends; Infinity for further than is looked. */
function off(cell: number, ends: (kind: number) => boolean): number { for (let r = 1; r <= RIM; r++) if (ends(what[cell - r]!) || ends(what[cell + r]!) || ends(what[cell - r * WIDE]!) || ends(what[cell + r * WIDE]!)) return (r - 0.5) * CELL; return Infinity; }
const yardOrGrass = (k: number) => k === NONE || k === PAVED, grass = (k: number) => k === NONE;

const some = new Float32Array(MOST * PIECE), order: number[] = [];
/** The pieces of the square at `x0`, `z0`: the leaves, those drawn farthest first, then the stones likewise. `open` says whether the sky is over a place. Gives how many are leaves, and all of them. */
export function sow(x0: number, z0: number, open: (x: number, y: number, z: number) => boolean, to: Float32Array): { leaves: number; all: number } {
  let n = 0;
  const put = (cell: number, i: number, j: number, salt: number, leaf: boolean) => {
    if (n === MOST) return;
    const u = dice(i, j, salt), w = dice(i, j, salt + 1), px = (cell % WIDE - RIM + u) * CELL, pz = (Math.floor(cell / WIDE) - RIM + w) * CELL, f = face[cell]! * 10, y = faces[f]! + faces[f + 1]! * px + faces[f + 2]! * pz, x = x0 + px, z = z0 + pz; if (!open(x, y, z)) return;
    const r = dice(i, j, salt + 2), q = dice(i, j, salt + 3), p = dice(i, j, salt + 4), size = leaf ? 0.055 + 0.06 * r : 0.012 + 0.018 * r, tilt = leaf ? 0.35 : 3, reach = leaf ? LEAVES_TO : STONES_TO, k = n++ * PIECE;
    some[k] = x; some[k + 1] = y + (leaf ? LIFT : size * 0.4); some[k + 2] = z; some[k + 3] = leaf ? size : -size; some[k + 4] = bell(q, p) * tilt; some[k + 5] = dice(i, j, salt + 5) * 6.2832; some[k + 6] = bell(p, dice(i, j, salt + 6)) * tilt; some[k + 7] = reach[0] + (reach[1] - reach[0]) * dice(i, j, salt + 7);
  };
  const i0 = Math.round(x0 / CELL), j0 = Math.round(z0 / CELL), area = CELL * CELL;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const cell = (j + RIM) * WIDE + i + RIM, kind = what[cell]!; if (kind === NONE || kind === HARD) continue;
    const px = (i + 0.5) * CELL, pz = (j + 0.5) * CELL; let leaves = 0, stones = 0;
    if (kind === ROAD) {
      const f = face[cell]! * 10, across = faces[f + 3]! + faces[f + 4]! * px + faces[f + 5]! * pz, along = faces[f + 6]! + faces[f + 7]! * px + faces[f + 8]! * pz, half = faces[f + 9]!, lies = AMOUNT / 2 * (0.86 * heaped(Math.max(half - Math.abs(across) - 0.04, 0), KERB) + 0.14 / half);
      // Leaves gather in drifts; sand does not.
      const drift = Math.floor(along / DRIFTS), gone = along - (drift + 0.5 + 0.35 * Math.sin(drift * 12.9 + (across > 0 ? 1 : 4))) * DRIFTS;
      leaves = LEAVES * (0.95 + 0.45 * Math.sin(along * 0.021)) * lies * (0.4 + 0.6 * DRIFTS * 0.5 * heaped(gone, DRIFT)); stones = STONES * lies;
    } else if (kind === WALK) { const d = off(cell, yardOrGrass); leaves = WALKED * AMOUNT * (0.6 * (d < 1 ? heaped(d, BACK) : 0) + 0.2); } else {
      // In patches over the open yard, everywhere along its edges.
      const x = x0 + px, z = z0 + pz, patch = 0.5 + 0.5 * Math.sin(x * 0.31 + 2 * Math.sin(z * 0.17)) * Math.sin(z * 0.27 + 1.3); leaves = YARD * AMOUNT * (off(cell, grass) < 1 ? 1 : 0.06 + 0.8 * patch * patch * patch);
    }
    const a = i0 + i, b = j0 + j, l = Math.floor(leaves * area + dice(a, b, 0)), s = Math.floor(stones * area + dice(a, b, 1));
    for (let m = 0; m < l; m++) put(cell, a, b, 10 + m * 10, true); for (let m = 0; m < s; m++) put(cell, a, b, 1010 + m * 10, false);
  }
  order.length = n; for (let i = 0; i < n; i++) order[i] = i; const rank = (i: number) => some[i * PIECE + 7]! + (some[i * PIECE + 3]! > 0 ? 1000 : 0); order.sort((a, b) => rank(b) - rank(a));
  let leaves = 0; order.forEach((from, i) => { if (some[from * PIECE + 3]! > 0) leaves++; for (let k = 0; k < PIECE; k++) to[i * PIECE + k] = some[from * PIECE + k]!; }); return { leaves, all: n };
}
