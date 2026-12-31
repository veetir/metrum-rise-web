// SPDX-License-Identifier: GPL-3.0-or-later
/** The chimneys that can smoke, as the simulation packs them (`render/chimney_smoke.rs`), and which of them are near enough to be drawn. */
/** One day in so many a home smokes, and from when to when, in hours. */
export interface HomeHours { readonly days: number; readonly hours: readonly (readonly [number, number])[] }
/** Words of a chimney; numbers of a puff: the opening's middle and width, strength, tone, seed and kind, and which puff it is. */
const ROW = 16; export const STRIDE = 9;
export const HOME = 1, SMALL = 2, GREAT = 3;
/** The puffs of a plume and of thin smoke, and the metres from the eye over which each fades out. */
export const PLUME = { puffs: 20, fades: [3500, 4000] }, THIN = { puffs: 5, fades: [300, 400] };
/** Metres the eye moves before the chimneys near it are looked up again. */
const MOVED = 20;

interface Flue { readonly row: Float32Array; readonly x: number; readonly z: number; readonly look: typeof PLUME; far: number }

/** How far the homes' smoke has come up at an hour: the fires are lit and die down within six minutes. */
export function homeShare({ hours }: HomeHours, hour: number): number {
  for (const [from, to] of hours) if (hour >= from && hour < to) return Math.min((hour - from) * 10, (to - hour) * 10, 1);
  return 0;
}

export class Chimneys {
  hours: HomeHours = { days: 1, hours: [] }; /** How far the homes' smoke has come up. */ share = 0; /** Of all that are near. */ puffs = 0;
  private readonly chunks = new Map<string, Flue[]>(); private readonly near: Flue[] = []; private stale = true; private x = Infinity; private z = 0; private lit = -1;

  /** The chimneys of a square from now on. */
  put(name: string, words: Uint32Array): void {
    const rows = new Float32Array(words.buffer, words.byteOffset, words.length).slice(), flues: Flue[] = [];
    for (let i = 0; i < rows.length; i += ROW) { const row = rows.subarray(i, i + ROW), kind = row[15]!; flues.push({ row, x: row[3]!, z: row[11]!, look: kind === HOME || kind === SMALL ? THIN : PLUME, far: 0 }); }
    if (flues.length) this.chunks.set(name, flues); else this.chunks.delete(name); this.stale = true;
  }
  /** Looks up those near a place, the furthest first, when it has moved, when others smoke, or as the homes' hours come and go; true if it did. */
  look(x: number, z: number, day: number, hour: number): boolean {
    const { hours, near } = this; this.share = homeShare(hours, hour); const lit = this.share > 0 ? day % hours.days : -1;
    if (!this.stale && lit === this.lit && Math.hypot(x - this.x, z - this.z) < MOVED) return false;
    this.stale = false; this.lit = lit; this.x = x; this.z = z; near.length = this.puffs = 0;
    for (const flues of this.chunks.values()) for (const flue of flues) {
      flue.far = Math.hypot(flue.x - x, flue.z - z);
      // A home has its own day, by its seed.
      if (flue.far > flue.look.fades[1]! + MOVED || (flue.row[15] === HOME && Math.floor(flue.row[14]! * hours.days) !== lit)) continue;
      near.push(flue); this.puffs += flue.look.puffs;
    }
    near.sort((a, b) => b.far - a.far); return true;
  }
  /** Writes the puffs of those; the numbers written. */
  fill(into: Float32Array): number {
    let at = 0;
    for (const { row, look } of this.near) {
      const wide = Math.hypot(row[1]!, row[5]!, row[9]!);
      for (let k = 0; k < look.puffs; k++) { into[at++] = row[3]!; into[at++] = row[7]!; into[at++] = row[11]!; into[at++] = wide; for (let c = 12; c < ROW; c++) into[at++] = row[c]!; into[at++] = k; }
    }
    return at;
  }
}
