// SPDX-License-Identifier: GPL-3.0-or-later
import type { World } from './world.ts';

/** Samples along the side of a tile, and metres that waves reach over still water. */
const TILE = 32, WAVES = 1;

/** Which parts of the map have open water, so that none is drawn, nor what it mirrors, where none is seen. */
export class Waters {
  private readonly world: World; private readonly across: number; private readonly tops: Float32Array;
  constructor(world: World) { this.world = world; this.across = Math.ceil((world.header.samples - 1) / TILE); this.tops = new Float32Array(this.across ** 2); const last = world.header.samples - 1; this.look([0, 0, last, last]); }
  /** Looks again at the ground of these samples. O(tiles). */
  look([i0, j0, i1, j1]: readonly [number, number, number, number]): void {
    const { across, tops, world: { height, water, header: { samples: n, lake } } } = this, tile = (v: number) => Math.min(Math.max(Math.floor(v / TILE), 0), across - 1);
    for (let b = tile(j0 - 1); b <= tile(j1); b++) for (let a = tile(i0 - 1); a <= tile(i1); a++) {
      let top = -Infinity;
      for (let j = b * TILE; j <= Math.min((b + 1) * TILE, n - 1); j++) for (let i = a * TILE; i <= Math.min((a + 1) * TILE, n - 1); i++) { const k = j * n + i, level = Math.max(water[k]!, lake); if (level > height[k]! && level > top) top = level; }
      tops[b * across + a] = top;
    }
  }
  /** Whether `sees` says yes to the box, least x, y, z and most x, y, z, of any tile with water. */
  some(sees: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => boolean): boolean {
    const { across, tops, world: { half, header: { cell } } } = this, side = TILE * cell;
    for (let k = 0; k < tops.length; k++) { const top = tops[k]!; if (top === -Infinity) continue; const x = (k % across) * side - half, z = Math.floor(k / across) * side - half; if (sees(x, top - WAVES, z, x + side, top + WAVES, z + side)) return true; }
    return false;
  }
}
