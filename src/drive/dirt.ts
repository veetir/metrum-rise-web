// SPDX-License-Identifier: GPL-3.0-or-later
/** How dirty each vehicle that the player drives is, 0 to 1, and with what. Roads dirty it slowly and soft ground fast; only a wash takes it off. */
import type { Ground } from './city.ts';
import { clamp, lerp } from './sums.ts';

type Tone = readonly [number, number, number];
const EARTH: Tone = [0.165, 0.112, 0.062], MUD: Tone = [0.095, 0.060, 0.034], SAND: Tone = [0.340, 0.265, 0.175], DUST: Tone = [0.170, 0.145, 0.115];
/** How dirty a ground can make a vehicle, the metres that take a clean one there, and the colour (car_dirt.gd). */
const GROUNDS: Readonly<Partial<Record<Ground, readonly [number, number, Tone]>>> = {
  road: [0.45, 12000, DUST], yard: [0.45, 6000, DUST], gravel: [0.55, 2500, DUST], verge: [0.6, 200, EARTH], kept_lawn: [0.6, 200, EARTH], lawn: [0.6, 160, EARTH],
  meadow: [0.65, 60, EARTH], clearcut: [1, 20, MUD], beach: [1, 35, SAND], lakeshore: [1, 12, MUD], water: [1, 8, MUD],
}, /** Every forest and mire. */ WILD = [1, 12, MUD] as const;
const FRESH = 0.15;
/** How dirty streets are that nobody has swept; and how much faster than a middling street the dirtiest one soils a car, and how much slower a swept one. */
export const STREET = 0.8;
const DIRTY = 2, SWEPT = 0.25;

/** How dirty a vehicle is, and its tint. */
export type Soil = [level: number, r: number, g: number, b: number];
/** What the browser keeps. */
interface Shelf { getItem(key: string): string | null; setItem(key: string, value: string): void }
const KEPT = 'metrum-drive-dirt';

export class Dirt {
  private readonly all = new Map<string, Soil>(); private readonly shelf: Shelf; private changed = false;
  constructor(shelf: Shelf) {
    this.shelf = shelf;
    try { for (const [name, s] of Object.entries(JSON.parse(shelf.getItem(KEPT) ?? '{}') as Record<string, Soil>)) if (Array.isArray(s) && s.length === 4 && s.every(Number.isFinite)) this.all.set(name, s); } catch { /* What cannot be read is forgotten. */ }
  }
  of(name: string): Soil { let s = this.all.get(name); if (!s) this.all.set(name, s = [FRESH, ...DUST]); return s; }
  /** A vehicle rolled some metres over a ground; a street is itself dirty by `street`, 0 swept to 1. */
  roll(name: string, ground: Ground, metres: number, street = 0.5): void {
    if (ground === 'road') metres *= street < 0.5 ? lerp(SWEPT, 1, street * 2) : lerp(1, DIRTY, street * 2 - 1);
    const [most, over, tone] = GROUNDS[ground] ?? WILD, s = this.of(name), gain = Math.min(Math.abs(metres) * most / over, most - s[0]); if (gain <= 0) return;
    // New dirt lies over the old.
    s[0] += gain; const share = Math.min(2 * gain / s[0], 1); s[1] = lerp(s[1], tone[0], share); s[2] = lerp(s[2], tone[1], share); s[3] = lerp(s[3], tone[2], share); this.changed = true;
  }
  /** Takes a share of all dirt off; at 1 it is clean. */
  wash(name: string, share: number): void { this.of(name)[0] *= 1 - clamp(share, 0, 1); this.changed = true; }
  /** Writes it down, so that a vehicle is as dirty the next day as it was left. */
  keep(): void { if (!this.changed) return; this.changed = false; try { this.shelf.setItem(KEPT, JSON.stringify(Object.fromEntries(this.all))); } catch { /* The browser has no room; it stays dirty until the page is closed. */ } }
}
