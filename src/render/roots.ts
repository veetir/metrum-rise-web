// SPDX-License-Identifier: GPL-3.0-or-later
import type { World } from '../world/world.ts';

/** The metre squares that roads, junctions and lots cover, down to the feet of their banks. */
export class Roots {
  private readonly mask = new Map<number, Uint8Array>();
  /** What grows on worked land, -1 for nothing. */
  worked: (x: number, z: number) => number | undefined = () => undefined;
  private readonly world: World;
  constructor(world: World) { this.world = world; }

  private readonly lies = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < this.world.header.size && j < this.world.header.size && this.covered(i, j);
  private covered(i: number, j: number): boolean {
    return !!this.mask.get((j >> 6) * 1024 + (i >> 6))?.[(j & 63) * 64 + (i & 63)];
  }

  /** Marks what is taken in a square of the simulation's ground, a byte a square metre from its low corner. */
  take(x: number, z: number, side: number, taken?: Uint8Array): void {
    const { half, header: { size } } = this.world, i0 = x + half, j0 = z + half;
    for (let j = Math.max(0, -j0); j < Math.min(side, size - j0); j++) for (let i = Math.max(0, -i0); i < Math.min(side, size - i0); i++) {
      const key = ((j0 + j) >> 6) * 1024 + ((i0 + i) >> 6), now = taken?.[j * side + i] ? 1 : 0; let tile = this.mask.get(key);
      if (!tile) { if (!now) continue; this.mask.set(key, tile = new Uint8Array(64 * 64)); }
      tile[((j0 + j) & 63) * 64 + ((i0 + i) & 63)] = now;
    }
    this.world.rock.settle([[x, z, x + side, z + side]], this.lies);
  }

  /** The ground mesh splits each square from (1,0) to (0,1). */
  height(x: number, z: number): number {
    const fine = this.world.fine(x, z); if (fine !== undefined) return fine;
    const { height: h, half, header: { cell, samples: n } } = this.world;
    const fx = (x + half) / cell, fz = (z + half) / cell, i = Math.floor(fx), j = Math.floor(fz);
    const u = fx - i, v = fz - j, k = j * n + i;
    return u + v < 1 ? h[k]! * (1 - u - v) + h[k + 1]! * u + h[k + n]! * v :
      h[k + n + 1]! * (u + v - 1) + h[k + n]! * (1 - u) + h[k + 1]! * (1 - v);
  }

  biome(x: number, y: number, z: number, seed = 0, wide = false): number {
    const { half, header: { samples: n, cell, size, lake }, biome, water } = this.world;
    const i = x + half, j = z + half, k = Math.round(j / cell) * n + Math.round(i / cell);
    // A pond fills the cell starting at its sample. The lake rises 9 cm in waves.
    const pond = water[Math.floor(j / cell) * n + Math.floor(i / cell)]!;
    if (i < 0 || j < 0 || i >= size || j >= size || y <= Math.max(lake + 0.1, pond, water[k]!) ||
        this.covered(i, j) || this.world.rock.over(x, z) > 0) return -1;
    if (wide) {
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++)
        if (this.covered(i + a, j + b)) return -1;
    }
    const crop = this.worked(x, z); if (crop !== undefined) return crop;
    // Let neighbouring stands intermingle, keeping painted lawns and beaches exact.
    const here = biome[k]! & 15;
    if (here >= 11 || !seed) return here;
    const dx = (seed >>> 4 & 255) / 64 - 2, dz = (seed >>> 14 & 255) / 64 - 2;
    const other = biome[Math.round((j + dz) / cell) * n + Math.round((i + dx) / cell)]! & 15;
    return other < 11 ? other : here;
  }
}
