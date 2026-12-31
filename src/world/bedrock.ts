// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Granite that comes through the soil, after the game's `biome/bedrock.rs` and `vegetation_api/bedrock.rs`: how bare each sample of the
 * map is, from its land, water and type, and how far the rock stands over the ground at each metre. Backs polished by the ice, long on
 * one side and steep on the other, cut by a second set of joints.
 */
import { BARE, COVERED, WATER } from './types.ts';
import type { Rect } from './terrain.ts';

/** What the rock is told from. `height` is the ground as shaped by roads, `natural` the land under them. */
export interface Land {
  readonly header: { readonly size: number; readonly cell: number; readonly samples: number; readonly lake: number };
  readonly half: number; readonly natural: Float32Array; readonly height: Float32Array; readonly water: Float32Array; readonly biome: Uint8Array;
}

const unit = (x: number, z: number, salt: number) => {
  let h = Math.imul(x, 0x9e3779b9) ^ Math.imul(z, 0x85ebca6b) ^ salt;
  h = Math.imul(h ^ h >>> 16, 0x7feb352d); h = Math.imul(h ^ h >>> 15, 0x846ca68b);
  return ((h ^ h >>> 16) >>> 8) / 16777216;
};
/** One octave of the game's value noise, 0 to 1. */
export function noise(x: number, z: number, salt: number): number {
  const i = Math.floor(x), j = Math.floor(z), s = x - i, t = z - j, u = s * s * (3 - 2 * s), v = t * t * (3 - 2 * t);
  const a = unit(i, j, salt), b = unit(i, j + 1, salt), top = a + (unit(i + 1, j, salt) - a) * u;
  return top + (b + (unit(i + 1, j + 1, salt) - b) * u - top) * v;
}
const smooth = (a: number, b: number, v: number) => { const t = Math.min(Math.max((v - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);

const ROCKY = 3, ESKER = 9, BEACH = 14, mire = (t: number) => t >= 4 && t <= 6, open = (t: number) => t === 8 || t === 12 || t === 13;
const COS = Math.cos(0.52), SIN = Math.sin(0.52);
const AROUND = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;
/** Samples that a change of the land, or only of its type, reaches. */
const LAND_REACH = 12, TYPE_REACH = 2;
/** Rock lies this deep where there is none to see; the rise is kept in millimetres over a metre under the ground. */
const DEEP = -0.45, OFFSET = 1000, BLOCK = 8;

/** A joint set: steep towards one side, a long polished back on the other. */
const rib = (t: number, lee: number) => { const f = t - Math.floor(t), x = Math.min(f / lee, (1 - f) / (1 - lee)); return x * (2 - x); };

/** Height of the rock over natural ground, by how bare the place is and how much of that was painted. */
export function back(x: number, z: number, bare: number, painted: number): number {
  if (bare < 0.085) return DEEP;
  const u = x * 0.868 + z * 0.497, v = z * 0.868 - x * 0.497;
  const fold = noise(u / 23, v / 17, 831), broken = noise(u / 6, v / 3, 931), shear = noise(u / 13, v / 9, 291);
  const a = rib((v + 10 * fold + 1.15 * broken + 2.8 * shear) / 12.5, 0.32), b = rib((u + 0.37 * v + 5 * fold + 1.8 * shear) / 16, 0.45);
  let dome = a * (0.2 + 0.8 * b);
  const paint = bare > 0.65 ? painted * Math.min((bare - 0.65) / 0.35, 1) : 0;
  if (paint > 0) {
    // A wide stroke has no soil to break up the ribs: broader beds cross them, and some of it lies nearly flat.
    const grain = noise(u / 22, v / 26, 504), bed = rib((u - 0.62 * v + 8 * shear) / 23.125, 0.58);
    dome += ((dome + (bed - dome) * clamp((grain - 0.18) * 1.65, 0, 1)) * clamp((fold + 0.4 * grain - 0.42) * 1.9, 0, 1) - dome) * paint;
  }
  const block = clamp((shear + broken - 1.23) * 3.5, 0, 1), crest = dome + 0.38 * dome * (1 - dome), edge = clamp(bare * 2.55 + broken * 0.48 - 0.88, DEEP, 1);
  return Math.max(1.5 * (0.18 + crest * (0.42 + 0.76 * fold) + 0.13 * broken + 0.34 * block) * Math.max(edge, 0) + Math.min(edge, 0) - 0.34 + 0.14 * broken, DEEP);
}

export class Bedrock {
  /** How bare each sample is, 0 to 255. */
  readonly bare: Uint8Array;
  /** Millimetres over a metre under the ground, only in blocks with exposed stone. */
  readonly rise = new Map<number, Uint16Array>();
  /** The squares of `BLOCK` metres that show rock, `blocks` of them in a row. */
  readonly shows: Uint8Array;
  readonly blocks: number;
  /** Goes up with every change of `rise`. */
  version = 0;
  private readonly cut: Uint8Array;
  private covered?: (x: number, z: number) => boolean;
  private readonly land: Land;

  constructor(land: Land, bare?: Uint8Array) {
    const { size, samples: n } = land.header;
    this.land = land; this.blocks = Math.ceil(size / BLOCK);
    this.bare = bare ?? new Uint8Array(n * n);
    this.shows = new Uint8Array(this.blocks ** 2); this.cut = new Uint8Array(n * n);
    if (bare) this.raise([0, 0, n - 2, n - 2], () => true);
    else this.reshaped([0, 0, n - 1, n - 1]);
  }

  /** Metres of rock over the ground at a place; nothing where there is only soil. O(1). */
  over(x: number, z: number): number {
    const { half } = this.land, fx = x + half, fz = z + half, side = BLOCK + 1;
    if (fx < 0 || fz < 0 || fx >= half * 2 || fz >= half * 2) return 0;
    const block = Math.floor(fz / BLOCK) * this.blocks + Math.floor(fx / BLOCK);
    if (!this.shows[block]) return 0;
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j % BLOCK * side + i % BLOCK, rise = this.rise.get(block)!;
    const top = rise[k]! * (1 - u) + rise[k + 1]! * u, low = rise[k + side]! * (1 - u) + rise[k + side + 1]! * u;
    return Math.max((top * (1 - v) + low * v - OFFSET) / 1000, 0);
  }

  /** The land of these samples has a new shape. */
  reshaped(rect: Readonly<Rect>): void { this.expose(rect, LAND_REACH); }
  /** The samples whose rock a new shape of these may change. */
  reach([i0, j0, i1, j1]: Readonly<Rect>): Rect { const n = this.land.header.samples - 1; return [Math.max(i0 - LAND_REACH, 0), Math.max(j0 - LAND_REACH, 0), Math.min(i1 + LAND_REACH, n), Math.min(j1 + LAND_REACH, n)]; }
  /** These samples have been painted. */
  retyped(rect: Readonly<Rect>): void { this.expose(rect, TYPE_REACH); }
  /** Roads or yards lie elsewhere in these areas, in metres of the map; `covered` tells whether they lie on a metre of it. */
  settle(areas: readonly (readonly [number, number, number, number])[], covered: (i: number, j: number) => boolean): void {
    this.covered = covered;
    const { half, header: { cell, samples: n } } = this.land, to = (v: number, by: number) => clamp(Math.floor((v + half) / cell) + by, 0, n - 2);
    for (const [x0, z0, x1, z1] of areas) this.raise([to(x0, -1), to(z0, -1), to(x1, 1), to(z1, 1)], k => this.stony(k));
  }
  /** The ground of these samples was graded for a road, or is so no more. */
  graded([i0, j0, i1, j1]: Readonly<Rect>): void {
    const { natural, height, header: { samples: n } } = this.land, { cut } = this;
    const was = (k: number) => cut[k]! | cut[k + 1]! | cut[k + n]! | cut[k + n + 1]!, at: Rect = [Math.max(i0 - 1, 0), Math.max(j0 - 1, 0), Math.min(i1, n - 2), Math.min(j1, n - 2)], before = new Set<number>();
    for (let j = at[1]; j <= at[3]; j++) for (let i = at[0]; i <= at[2]; i++) if (was(j * n + i)) before.add(j * n + i);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) cut[j * n + i] = Math.abs(natural[j * n + i]! - height[j * n + i]!) > 0.01 ? 1 : 0;
    this.raise(at, k => (before.has(k) || was(k) > 0) && this.stony(k));
  }

  /** Whether the cell after sample `k` has any rock; roads change nothing in the others. */
  private stony(k: number): boolean { const { bare, land: { header: { samples: n } } } = this; return Boolean(bare[k]! | bare[k + 1]! | bare[k + n]! | bare[k + n + 1]!); }

  private expose([a0, b0, a1, b1]: Readonly<Rect>, reach: number): void {
    const { land: { header: { samples: n, cell, lake }, natural, water, biome, half }, bare } = this;
    const i0 = Math.max(a0 - reach, 0), j0 = Math.max(b0 - reach, 0), i1 = Math.min(a1 + reach, n - 1), j1 = Math.min(b1 + reach, n - 1), wide = i1 - i0 + 1;
    const at = (i: number, j: number) => clamp(j, 0, n - 1) * n + clamp(i, 0, n - 1);
    const surface = (i: number, j: number) => { const k = at(i, j); return Math.max(natural[k]!, water[k]!, lake); }, wet = (i: number, j: number) => { const k = at(i, j); return Math.max(water[k]!, lake) - natural[k]! > 0.001; };
    // How many wet samples lie above and to the left, so that land far from water is told at once.
    const near = Math.max(Math.round(16 / cell), 1), far = Math.max(Math.round(32 / cell), 1), half8 = Math.max(Math.round(8 / cell), 1);
    const w = wide + 2 * near + 1, wets = new Uint32Array(w * (j1 - j0 + 2 * near + 2));
    for (let j = 1; j <= j1 - j0 + 2 * near + 1; j++) { let row = 0; for (let i = 1; i < w; i++) { row += wet(i0 - near + i - 1, j0 - near + j - 1) ? 1 : 0; wets[j * w + i] = wets[(j - 1) * w + i]! + row; } }
    const watery = (i: number, j: number) => { const a = i - i0, b = j - j0, c = a + 2 * near + 1, d = b + 2 * near + 1; return wets[d * w + c]! - wets[b * w + c]! - wets[d * w + a]! + wets[b * w + a]! > 0; };

    const of = (i: number, j: number): number => {
      const kind = biome[j * n + i]!, type = kind & 15;
      if (kind & BARE) return 1;
      if (kind & COVERED || mire(type) || type === WATER || type === BEACH) return 0;
      let rocky = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if ((biome[at(i + a, j + b)]! & 15) === ROCKY) rocky++;
      rocky /= 9;
      const here = surface(i, j), run = 2 * half8 * cell, grade = Math.hypot(surface(i + half8, j) - surface(i - half8, j), surface(i, j + half8) - surface(i, j - half8)) / run;
      const face = smooth(0.75, 1.3, grade), shored = watery(i, j);
      if (!rocky && !shored) return open(type) ? 0 : face;
      const convex = here - (surface(i + near, j) + surface(i - near, j) + surface(i, j + near) + surface(i, j - near)) / 4;
      const x = i * cell - half, z = j * cell - half, u = x * COS + z * SIN, v = z * COS - x * SIN;
      const grain = 0.7 * noise(u / 36, v / 14, 0x67726e31) + 0.3 * noise(u / 13, v / 9, 0x67726e32);
      const score = 0.46 * grain + 0.32 * smooth(0.2, 1.6, convex) + 0.22 * smooth(0.1, 0.38, grade);
      const flat = smooth(0.56, 0.8, grain) * (1 - smooth(0.03, 0.13, grade)) * smooth(-0.75, -0.05, convex), inland = rocky * Math.max(smooth(0.3, 0.56, score), flat);
      let shore = 0, islet = 0;
      if (shored) {
        let nearest = Infinity, level = 0;
        for (let b = -near; b <= near; b++) for (let a = -near; a <= near; a++) if (wet(i + a, j + b)) {
          const d = Math.hypot(a, b) * cell, l = surface(i + a, j + b); if (d < nearest || (d === nearest && l < level)) { nearest = d; level = l; }
        }
        let around = 0; const above = Math.max(here - level, 0); let rise = above / Math.max(nearest, cell);
        for (const [a, b] of AROUND) {
          around += (wet(i + a * near, j + b * near) ? 2 : 0) + (wet(i + a * far, j + b * far) ? 1 : 0);
          if (!wet(i + a, j + b)) rise = Math.max(rise, (surface(i + a, j + b) - here) / (a && b ? cell * Math.SQRT2 : cell));
        }
        const openness = around / 24, bank = smooth(0.1, 0.28, rise);
        const shape = Math.max(bank, smooth(0.42, 0.72, openness) * smooth(0.1, 0.85, convex), 0.8 * rocky);
        shore = (1 - smooth(5, 19, nearest)) * (1 - smooth(2.5, 5.5, above)) * shape * (0.25 + 0.75 * smooth(0.22, 0.5, openness)) * smooth(0.3, 0.62, grain);
        islet = smooth(0.6, 0.86, openness) * (1 - smooth(2, 5, above)) * Math.max(rocky, smooth(0.15, 0.9, convex), bank);
      }
      return open(type) ? Math.max(shore, islet) : type === ESKER ? Math.max(0.5 * shore, face) : Math.max(inland, face, shore, islet);
    };
    const fresh = new Uint8Array(wide * (j1 - j0 + 1)), changed = new Uint8Array(fresh.length);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (!wet(i, j)) fresh[(j - j0) * wide + i - i0] = Math.round(clamp(of(i, j), 0, 1) * 255);
    // The rock goes on under the water's edge.
    const value = (i: number, j: number) => {
      if (!wet(i, j)) return fresh[(j - j0) * wide + i - i0]!;
      let most = 0;
      for (const [a, b] of AROUND) if (i + a >= 0 && j + b >= 0 && i + a < n && j + b < n && !wet(i + a, j + b)) most = Math.max(most, i + a >= i0 && i + a <= i1 && j + b >= j0 && j + b <= j1 ? fresh[(j + b - j0) * wide + i + a - i0]! : bare[(j + b) * n + i + a]!);
      return most;
    };
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * n + i, v = value(i, j), painted = i >= a0 && i <= a1 && j >= b0 && j <= b1 && (v || bare[k]);
      if (v !== bare[k] || painted) { bare[k] = v; changed[(j - j0) * wide + i - i0] = 1; }
    }
    const moved = (i: number, j: number) => i >= i0 && i <= i1 && j >= j0 && j <= j1 && changed[(j - j0) * wide + i - i0]!;
    this.raise([Math.max(i0 - 1, 0), Math.max(j0 - 1, 0), Math.min(i1, n - 2), Math.min(j1, n - 2)], k => { const i = k % n, j = (k - i) / n; return Boolean(moved(i, j) || moved(i + 1, j) || moved(i, j + 1) || moved(i + 1, j + 1)); });
  }

  /** Works out the rise again in those cells between samples that are asked for. */
  private raise([i0, j0, i1, j1]: Readonly<Rect>, asked: (k: number) => boolean): void {
    const { land: { header: { samples: n, cell }, natural, height, biome, half }, bare, rise, shows, blocks } = this;
    const by = BLOCK / cell, side = BLOCK + 1;
    for (let q = Math.floor(j0 / by); q <= Math.floor(j1 / by); q++) for (let p = Math.floor(i0 / by); p <= Math.floor(i1 / by); p++) {
      const first = (q * n + p) * by, id = q * blocks + p;
      let some = false, change = false;
      for (let j = 0; j <= by; j++) for (let i = 0; i <= by; i++) {
        const k = first + j * n + i;
        if (bare[k]! > 22) some = true;
        if (j < by && i < by && asked(k)) change = true;
      }
      if (!change) continue;
      if (!some) { if (rise.delete(id)) { shows[id] = 0; this.version++; } continue; }
      const result = new Uint16Array(side ** 2);
      let visible = false;
      for (let t = 0; t <= BLOCK; t++) for (let s = 0; s <= BLOCK; s++) {
        const i = Math.min(Math.floor(s / cell), by - 1), j = Math.min(Math.floor(t / cell), by - 1);
        const k = first + j * n + i, u = s / cell - i, v = t / cell - j, x = p * BLOCK + s, z = q * BLOCK + t;
        const mix = (a: ArrayLike<number>) => (a[k]! * (1 - u) + a[k + 1]! * u) * (1 - v) + (a[k + n]! * (1 - u) + a[k + n + 1]! * u) * v;
        const painted = (a: number) => biome[a]! & BARE ? 1 : 0;
        const paint = (painted(k) * (1 - u) + painted(k + 1) * u) * (1 - v) + (painted(k + n) * (1 - u) + painted(k + n + 1) * u) * v;
        let up = back(x - half, z - half, mix(bare) / 255, paint);
        // Cut stone keeps its height. Fill and road surfaces bury it.
        const gone = mix(natural) - mix(height);
        up += Math.min(gone, 0) + Math.max(gone, 0) * clamp(up * 5, 0, 1);
        if (up > DEEP && this.covered && this.under(x, z)) up = -0.6;
        const value = clamp(Math.round(up * 1000) + OFFSET, 0, 65535);
        if (value > OFFSET) visible = true;
        result[t * side + s] = value;
      }
      if (visible) { shows[id] = 1; rise.set(id, result); this.version++; }
      else if (rise.delete(id)) { shows[id] = 0; this.version++; }
    }
  }
  private under(x: number, z: number): boolean {
    for (let b = -2; b <= 1; b++) for (let a = -2; a <= 1; a++) if (this.covered!(x + a, z + b)) return true;
    return false;
  }
}
