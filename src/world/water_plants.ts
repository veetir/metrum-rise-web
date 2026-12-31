// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Where reeds, sedge and lilies stand in the water, after the game's water/plants.rs and understory_floor.gd: in shallow, sheltered water
 * near the bank. Shelter is the open water along 16 rays from a place, most of all towards the south-west, where the wind comes from.
 */
import { noise } from './bedrock.ts';
import type { Rect } from './terrain.ts';
import type { World } from './world.ts';

const RAYS = [[1, 0], [2, -1], [1, -1], [1, -2], [0, -1], [-1, -2], [-1, -1], [-2, -1], [-1, 0], [-2, 1], [-1, 1], [-1, 2], [0, 1], [1, 2], [1, 1], [2, 1]] as const;
const REACH_M = 512, WET_M = 0.01, SOUTH_WEST = Math.SQRT1_2;
export const NONE = 0, REED = 1, LILY = 2, SEDGE = 3;

const smooth = (a: number, b: number, v: number) => { const t = Math.min(Math.max((v - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const band = (v: number, a: number, b: number, c: number, d: number) => smooth(a, b, v) * (1 - smooth(c, d, v));
/** A bed with clear edges where water that suits it this well meets the noise. */
const bed = (suits: number, lift: number, x: number, z: number, salt: number) => suits <= 0 ? 0 :
  smooth(0.5, 0.58, suits * (lift + 0.65 * noise(x / 64, z / 64, salt) + 0.35 * noise(x / 24, z / 24, salt ^ 0x9e3779b9))) * (0.5 + 0.5 * suits);

/** How thick reeds and lilies grow, 0 to 1, in water this deep, this exposed and this far from the shore. */
export function thick(depth: number, exposed: number, shore: number, x: number, z: number): [number, number] {
  // A sheltered bed is shallow a long way out, whatever the map says.
  const d = Math.min(depth, shore * (0.01 + 0.14 * smooth(0.40, 0.70, exposed)));
  const reed = bed(band(d, 0, 0.1, 0.9, 1.3) * (1 - smooth(12, 32, shore)) * (1 - smooth(0.42, 0.62, exposed)), 0.1, x, z, 0x5eed0047);
  const lily = bed(band(d, 0.15, 0.30, 1.8, 2.2) * (1 - smooth(35, 75, shore)) * (1 - smooth(0.40, 0.60, exposed)), 0, x, z, 0x11170047);
  return [reed, lily * (1 - reed)];
}

const NOTHING = [0, 0] as const;

export class WaterPlants {
  readonly reed: Uint8Array; readonly lily: Uint8Array;
  private readonly world: World;
  constructor(world: World) {
    this.world = world;
    const n = world.header.samples ** 2;
    this.reed = world.beds?.subarray(0, n) ?? new Uint8Array(n);
    this.lily = world.beds?.subarray(n) ?? new Uint8Array(n);
    if (!world.beds) this.grow();
  }

  /** Height of the water over a sample, or -Infinity. A pond fills the cell that begins at its sample. */
  private level(k: number): number { return Math.max(this.world.water[k]!, this.world.header.lake); }

  /** A change affects one ray's reach around it. Read another reach to measure shelter there. Gives the metres of the map where something else grows now. */
  grow(area?: Readonly<Rect>): Rect | undefined {
    const { world, reed, lily } = this, { samples: n, cell } = world.header, span = Math.ceil(REACH_M / cell);
    const expand = ([a, b, c, d]: Readonly<Rect>): Rect => [Math.max(a - span, 0), Math.max(b - span, 0), Math.min(c + span, n - 1), Math.min(d + span, n - 1)];
    const [a, b, c, d] = area ? expand(area) : [0, 0, n - 1, n - 1] as const;
    const [x, z, end, last] = expand([a, b, c, d]), w = end - x + 1, h = last - z + 1;
    const depth = new Float32Array(w * h);
    for (let j = z; j <= last; j++) for (let i = x; i <= end; i++) {
      const k = j * n + i, y = this.level(k);
      if (y - world.height[k]! > WET_M) depth[(j - z) * w + i - x] = y - world.top(i * cell - world.half, j * cell - world.half);
    }
    const exposed = new Float32Array(w * h), shore = new Float32Array(w * h).fill(REACH_M), run = new Float32Array(w * h); let total = 0;
    for (const [dx, dz] of RAYS) {
      const long = Math.hypot(dx, dz), step = long * cell, weight = 1 + 0.5 * (dz - dx) * SOUTH_WEST / long; total += weight;
      for (let row = 0; row < h; row++) { const j = dz > 0 ? h - 1 - row : row; for (let col = 0; col < w; col++) {
        const i = dx > 0 ? w - 1 - col : col, k = j * w + i; if (depth[k]! <= WET_M) { run[k] = 0; continue; }
        const u = i + dx, v = j + dz, open = Math.min((u >= 0 && v >= 0 && u < w && v < h ? run[v * w + u]! : 0) + step, REACH_M);
        run[k] = open; exposed[k]! += weight * open; if (open < shore[k]!) shore[k] = open;
      } }
    }
    let i0 = n, j0 = n, i1 = -1, j1 = -1;
    for (let j = b; j <= d; j++) for (let i = a; i <= c; i++) {
      const k = (j - z) * w + i - x, at = j * n + i, [r, l] = depth[k]! <= WET_M ? NOTHING : thick(depth[k]!, exposed[k]! / (total * REACH_M), shore[k]!, i * cell - world.half, j * cell - world.half), reeds = Math.round(r * 255), lilies = Math.round(l * 255);
      if (reed[at] === reeds && lily[at] === lilies) continue;
      reed[at] = reeds; lily[at] = lilies; i0 = Math.min(i0, i); j0 = Math.min(j0, j); i1 = Math.max(i1, i); j1 = Math.max(j1, j);
    }
    const m = (v: number) => Math.min(Math.max(v, 0), n - 1) * cell - world.half; return i1 < 0 ? undefined : [m(i0 - 1), m(j0 - 1), m(i1 + 1), m(j1 + 1)];
  }

  /** What stands at a place; `grain`, 0 to 1, is the plant's own share of chance. O(1). */
  at(x: number, z: number, grain: number): number {
    const { half, header: { samples: n, cell } } = this.world, fx = (x + half) / cell, fz = (z + half) / cell, i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return NONE;
    const k = j * n + i, u = fx - i, v = fz - j;
    const mean = (m: Uint8Array) => ((m[k]! * (1 - u) + m[k + 1]! * u) * (1 - v) + (m[k + n]! * (1 - u) + m[k + n + 1]! * u) * v) / 255;
    const reed = mean(this.reed), lily = mean(this.lily); if (reed + lily <= 0) return NONE;
    const stand = 0.62 * noise(x / 9, z / 9, 0) + 0.38 * noise(x / 3.2 + 37, z / 3.2 + 37, 0), bar = 0.5 + (stand - 0.5) * 1.5 + (grain - 0.5) * 0.3;
    if (reed * 0.98 > bar) return noise(x / 26 + 11, z / 26 + 11, 0) < 0.42 ? SEDGE : REED;
    return lily * 0.56 > bar ? LILY : NONE;
  }

  /** Height of the water at a place. */
  surface(x: number, z: number): number {
    const { half, header: { samples: n, cell } } = this.world;
    return this.level(Math.min(Math.max(Math.floor((z + half) / cell), 0), n - 1) * n + Math.min(Math.max(Math.floor((x + half) / cell), 0), n - 1));
  }
}
