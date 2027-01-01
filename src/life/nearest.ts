// SPDX-License-Identifier: GPL-3.0-or-later
import type { Moves } from '../render/moves.ts';

/** The nearest few of those that move, by their distance; nothing is made anew. */
export class Nearest {
  readonly ids: Int32Array; readonly far: Float64Array; count = 0;
  constructor(most: number) { this.ids = new Int32Array(most); this.far = new Float64Array(most); }
  find({ ids, count, at, there }: Moves, e: { x: number; y: number; z: number }, reach: number): void {
    const { ids: mine, far } = this; this.count = 0;
    for (let n = 0; n < count; n++) {
      const id = ids[n]!, k = id * 3, dx = at[k]! - e.x, dy = at[k + 1]! - e.y, dz = at[k + 2]! - e.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > reach || there[id]! <= 0 || this.count === mine.length && d >= far[this.count - 1]!) continue;
      let i = this.count < mine.length ? this.count++ : this.count - 1; for (; i > 0 && far[i - 1]! > d; i--) { far[i] = far[i - 1]!; mine[i] = mine[i - 1]!; } far[i] = d; mine[i] = id;
    }
  }
}
