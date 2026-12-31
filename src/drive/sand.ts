// SPDX-License-Identifier: GPL-3.0-or-later
/** The sand that building sites leave on the street before their gates (street_sand.gd): it grows as the building does, and what a finished site left thins out over a day of the city's clock. */
import { clamp, smoothstep } from './sums.ts';

/** The gate of a site: where it is, the way out to the street, and how far the work is, 0 to 1. */
export interface Mouth { x: number; z: number; outX: number; outZ: number; share: number }
interface Heap { x: number; z: number; outX: number; outZ: number; amount: number; /** Its site is still there, or the day it was not. */ open: boolean; closed: number }

const REACH = 400, EVERY = 0.5, /** So many are drawn. */ SHOWN = 4;
/** How far along the street it is thickest and where it ends, and the same across; also in the shader. */
export const ALONG = [3, 22] as const, ACROSS = [2.5, 9] as const;
/** Under this it does not count as dirt. */
const LEAST = 0.12;

export class SiteSand {
  /** The nearest: x and z of the gate, the way out of it as an angle, and how much, 0 without one. */ readonly rows = new Float32Array(SHOWN * 4);
  private readonly heaps = new Map<string, Heap>(); private readonly mouths: () => Iterable<Mouth>; private wait = 0; private day = 0;
  constructor(mouths: () => Iterable<Mouth>) { this.mouths = mouths; }

  /** Looks at the sites round a place now and then; `day` is the city's clock. Says whether `rows` changed. */
  follow(seconds: number, x: number, z: number, day: number): boolean {
    this.day = day; if ((this.wait -= seconds) > 0) return false; this.wait = EVERY; const open = new Set<string>(), far = (h: { x: number; z: number }) => Math.hypot(h.x - x, h.z - z);
    for (const m of this.mouths()) if (far(m) < REACH) { const key = `${Math.round(m.x)},${Math.round(m.z)}`; open.add(key); this.heaps.set(key, { x: m.x, z: m.z, outX: m.outX, outZ: m.outZ, amount: smoothstep(0, 0.7, m.share), open: true, closed: 0 }); }
    for (const [key, h] of this.heaps) {
      // One further off than was looked may be open still.
      if (h.open && !open.has(key) && far(h) < REACH - 60) { h.open = false; h.closed = day; } if (!h.open && this.left(h) <= 0) this.heaps.delete(key);
    }
    const { rows } = this; rows.fill(0); [...this.heaps.values()].sort((a, b) => far(a) - far(b)).slice(0, SHOWN).forEach((h, i) => { rows.set([h.x, h.z, Math.atan2(h.outX, h.outZ), this.left(h)], i * 4); }); return true;
  }
  /** How much lies at a place, 0 to 1. */
  at(x: number, z: number): number {
    let most = 0; for (const h of this.heaps.values()) { const dx = x - h.x, dz = z - h.z, along = Math.abs(dx * h.outZ - dz * h.outX), across = dx * h.outX + dz * h.outZ; if (along < ALONG[1] && across > -3 && across < ACROSS[1]) most = Math.max(most, this.left(h) * (1 - smoothstep(ALONG[0], ALONG[1], along)) * (1 - smoothstep(ACROSS[0], ACROSS[1], across))); }
    return most > LEAST ? most : 0;
  }
  private left(h: Heap): number { return h.open ? h.amount : h.amount * clamp(1 - (this.day - h.closed), 0, 1); }
}
