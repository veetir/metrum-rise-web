// SPDX-License-Identifier: GPL-3.0-or-later
/** Morning mist: on which days, at what hours and over which water. The game's rules (`mist_strength` in rust/sim/src/simulation/core/weather.rs, `_apply_mist` in godot/scripts/core/scene_lighting.gd, rust/game/src/nodes/sim/render/mist.rs). Knows of no drawing. */
import { smooth, type Weather } from './weather.ts';
import type { World } from './world.ts';

/** What it takes from sight in a metre at the water, and the metres over which it thins. */
export const THICK = 0.016, THINS_M = 14;
/** It gathers between the first two hours and burns off between the last two. */
const HOURS = [2, 5, 7, 10] as const;
/** The seed every city's weather starts from. */
const SEED = 0, SHARE = 0.4;
/** One of the day's draws, 0 to 1: the sixth is the mist's. */
const draw = (day: number): number => {
  let h = Math.imul(day, 0x9e3779b9) ^ Math.imul(6, 0x85ebca6b) ^ SEED ^ 0x77ea7e2d; h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15; h = Math.imul(h, 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 8) / 2 ** 24;
};
/** The first day with mist, for a look at it. */
export const mistyDay = (): number => { let day = 0; while (draw(day) >= SHARE) day++; return day; };
/** How much of `THICK` there is on a day at an hour. */
export function mistiness(day: number, hour: number, w: Pick<Weather, 'gale' | 'coverage'>): number {
  const [comes, full, lifts, gone] = HOURS; if (hour <= comes || hour >= gone || draw(day) >= SHARE) return 0;
  return smooth(comes, full, hour) * (1 - smooth(lifts, gone, hour)) * Math.min(Math.max(1.5 - w.gale, 0), 1) * (1 - 0.6 * smooth(0.6, 1, w.coverage));
}

const CELL = 32, REACH = 4, DEEP = 0.05;
type Land = Pick<World, 'half' | 'lakeDepth' | 'level'> & { readonly header: { readonly lake: number } };
/** Where it lies: for each cell of 32 m how much, all of it over water and none 128 m up the shore, and that times the height of the water over the main lake. */
export class MistMap {
  readonly side: number; readonly cell = CELL; readonly data: Float32Array;
  /** Of the highest water with mist, over the main lake. */ top = 0;
  private readonly land: Land; private readonly water: Float32Array;
  constructor(land: Land) { this.land = land; this.side = Math.ceil(2 * land.half / CELL) + 1; this.water = new Float32Array(this.side ** 2); this.data = new Float32Array(this.side ** 2 * 2); this.lay(-land.half, -land.half, land.half, land.half); }
  /** The land between these places is other than it was. O(cells). */
  lay(x0: number, z0: number, x1: number, z1: number): void {
    const { land, side, water, data } = this, { half } = land, first = (v: number, more: number) => Math.max(Math.floor((v + half) / CELL) - more, 0), last = (v: number, more: number) => Math.min(Math.ceil((v + half) / CELL) + more, side - 1);
    for (let j = first(z0, 0); j <= last(z1, 0); j++) for (let i = first(x0, 0); i <= last(x1, 0); i++) {
      const x = Math.min(i * CELL - half, half - 0.1), z = Math.min(j * CELL - half, half - 0.1); water[j * side + i] = land.lakeDepth(x, z) > DEEP ? land.level(x, z) - land.header.lake : NaN;
    }
    for (let j = first(z0, REACH); j <= last(z1, REACH); j++) for (let i = first(x0, REACH); i <= last(x1, REACH); i++) {
      let near = REACH * REACH, level = 0;
      for (let b = Math.max(j - REACH, 0); b <= Math.min(j + REACH, side - 1); b++) for (let a = Math.max(i - REACH, 0); a <= Math.min(i + REACH, side - 1); a++) {
        const is = water[b * side + a]!, d = (a - i) ** 2 + (b - j) ** 2; if (d < near && is === is) { near = d; level = is; }
      }
      const much = smooth(0, 1, 1 - Math.sqrt(near) / REACH), k = (j * side + i) * 2; data[k] = much; data[k + 1] = much * level; if (much && level > this.top) this.top = level;
    }
  }
}
