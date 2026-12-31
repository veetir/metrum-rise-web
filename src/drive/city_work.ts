// SPDX-License-Identifier: GPL-3.0-or-later
/** What the city's own service vehicles leave and bring about as they drive in the traffic: a sweeper cleans the street under its brushes, and the garbage truck nearest to the eye has a helper who fetches the bins.
 * As in the game (street_sweeper.gd, city_garbage.gd): it is drawn only. The simulation empties the bins and drives on by its own time. */
import { FLAG } from '../life/moving.ts';
import type { City } from './city.ts';
import { Helper } from './helper.ts';
import type { FullBins } from './jobs.ts';
import { towards } from './sums.ts';
import { REACH, type Swept, type Was } from './traces.ts';

/** Cars as they are drawn, by id. */
export interface Traffic { readonly ids: Uint16Array; readonly count: number; readonly kind: Uint8Array; readonly flags: Uint8Array; readonly at: Float32Array; readonly heading: Float32Array; readonly pitch: Float32Array; readonly speed: Float32Array }
/** Metres within which a truck gets a helper, and from which on they are given up; seconds between looks, and those between two strokes of a sweeper. */
const NEAR = 90, FAR = 130, LOOK_S = 0.5, STROKE_S = 0.1;
/** Metres round the truck that full bins are looked for, and homes at most. */
const BINS = 45, HOMES = 8;
/** How dirty streets are without and with sweepers in the city, and how fast that changes, 1/s. */
const DIRT = 0.8, TENDED = 0.55, RATE = 0.02;

export class CityWork {
  /** The helper, and the bins that stand full round their truck. */ readonly helper: Helper; full: readonly FullBins[] = []; dirt = DIRT; /** The truck they are at, -1 for none. */ truck = -1;
  private readonly city: City; private readonly sweeper: number; private readonly garbage: number; private readonly bins: (x: number, z: number, reach: number, most: number) => Promise<readonly FullBins[]>;
  private readonly was = new Map<number, Was>(); private readonly emptied = new Set<string>(); private strokeS = 0; private lookS = 0; private asking = false; private tended = false; private readonly keeps: () => boolean; private readonly on = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };
  /** `kinds`: the names of the cars' looks by number; `keeps`: whether the city has sweepers. */
  constructor(city: City, kinds: readonly string[], bins: CityWork['bins'], keeps: () => boolean) {
    this.city = city; this.bins = bins; this.keeps = keeps; this.sweeper = kinds.indexOf('katuharja'); this.garbage = kinds.indexOf('garbage_truck_18t');
    this.helper = new Helper(city, (key, bin) => { this.emptied.add(nameOf(key, bin.place)); this.stay(); }, () => {});
  }

  /** The trails of the sweepers round the middle of the square that is drawn. */
  sweep(seconds: number, cars: Traffic, swept: Swept, now: number): void {
    this.dirt = towards(this.dirt, this.tended ? TENDED : DIRT, RATE * seconds); if ((this.strokeS -= seconds) > 0) return; this.strokeS = STROKE_S;
    for (const id of this.was.keys()) if (cars.kind[id] !== this.sweeper) this.was.delete(id);
    for (let n = 0; n < cars.count; n++) {
      const id = cars.ids[n]!; if (cars.kind[id] !== this.sweeper || !(cars.flags[id]! & FLAG.beacon)) continue; const x = cars.at[id * 3]!, z = cars.at[id * 3 + 2]!;
      if (Math.max(Math.abs(x - swept.x), Math.abs(z - swept.z)) > REACH) { this.was.delete(id); continue; }
      let was = this.was.get(id); if (!was) this.was.set(id, was = { x: NaN, z: NaN }); swept.sweep(x, z, cars.heading[id]! + Math.PI, now, was);
    }
  }

  /** The helper of the truck at bins that is nearest to the eye. `alone`: nobody else has the city read round themselves. */
  collect(seconds: number, cars: Traffic, ex: number, ey: number, ez: number, alone: boolean): void {
    if ((this.lookS -= seconds) <= 0) { this.lookS = LOOK_S; this.tended = this.keeps(); this.look(cars, ex, ey, ez); }
    const { truck, on, helper } = this; if (truck < 0) return;
    const k = truck * 3; on.x = cars.at[k]!; on.y = cars.at[k + 1]!; on.z = cars.at[k + 2]!; on.heading = cars.heading[truck]! + Math.PI; on.pitch = cars.pitch[truck]!; if (alone) this.city.ready(on.x, on.z); helper.advance(seconds, on, cars.speed[truck]!, this.full, false);
  }
  /** Everything in its place, and nobody out. */
  clear(): void { if (this.truck < 0) return; this.truck = -1; this.full = []; this.emptied.clear(); this.helper.rest(); }

  private look(cars: Traffic, ex: number, ey: number, ez: number): void {
    const { garbage, truck } = this; let best = -1, near = truck < 0 ? NEAR : FAR;
    for (let n = 0; n < cars.count; n++) {
      const id = cars.ids[n]!; if (cars.kind[id] !== garbage || !(cars.flags[id]! & FLAG.beacon)) continue;
      const far = Math.hypot(cars.at[id * 3]! - ex, cars.at[id * 3 + 1]! - ey, cars.at[id * 3 + 2]! - ez); if (id === truck && far < FAR) { best = id; break; } if (truck < 0 && far < near) { near = far; best = id; }
    }
    if (best < 0) { this.clear(); return; } if (best !== truck) { this.clear(); this.truck = best; }
    if (this.asking) return; this.asking = true; const x = cars.at[best * 3]!, z = cars.at[best * 3 + 2]!;
    void this.bins(x, z, BINS, HOMES).then(full => { if (this.truck === best) { this.full = full; this.stay(); } }).finally(() => { this.asking = false; });
  }
  /** The simulation has its own time for a bin: one that was emptied here is no longer full. */
  private stay(): void { this.full = this.full.map(f => ({ ...f, bins: f.bins.filter(b => !this.emptied.has(nameOf(f.key, b.place))) })).filter(f => f.bins.length); }
}
const nameOf = (key: string, place: number): string => `${key} ${place}`;
