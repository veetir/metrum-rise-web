// SPDX-License-Identifier: GPL-3.0-or-later
/** The rider thrown off the e-scooter, as numbers: over the bars, on along the ground, up again, back to it and on. */
import { height, STEP_UP, type City, type Near } from './city.ts';
import { clamp, eased, lerp, smoothstep } from './sums.ts';
import { touch } from './touch.ts';

/** How long they fly, lie and get up, seconds. */
export const TUMBLE = 2.3;
/** How far they are thrown, always and for each m/s, and until when they slide. */
const THROWN = 0.9, BY_SPEED = 0.2, SLIDE = 0.95;
/** The ways tried for a clear one, how far the hands reach past the hips, and the least that will do. */
const TURNS = [0, 0.5, -0.5, 1.1, -1.1, 1.7, -1.7, 2.4, -2.4, Math.PI], REACH = 0.85, LEAST = 0.5, BODY = 0.25, STEP = 0.7;
export const BACK = 2.4; const MOUNT = 0.4, TIP = 0.35, BESIDE = 0.45, SETTLE = 14;

export class Fall {
  /** Where they are now, and the way they face, as a model does that looks along +z. */ x = 0; y = 0; z = 0; facing = 0; seconds = 0;
  private fromX = 0; private fromZ = 0; private wayX = 0; private wayZ = 1; private thrown = 0; private back = 0; private readonly city: City;
  constructor(city: City) { this.city = city; }

  /** From a place, on along a way at a speed, or along the nearest way with room. */
  begin(x: number, y: number, z: number, wx: number, wz: number, speed: number, cars: readonly Near[]): void {
    this.x = this.fromX = x; this.y = y; this.z = this.fromZ = z; this.seconds = this.thrown = 0; this.wayX = wx; this.wayZ = wz; const wanted = THROWN + BY_SPEED * Math.abs(speed);
    for (const turn of TURNS) {
      const c = Math.cos(turn), s = Math.sin(turn), ux = wx * c - wz * s, uz = wx * s + wz * c, room = this.room(ux, uz, wanted, cars); if (room > this.thrown) { this.wayX = ux; this.wayZ = uz; this.thrown = room; }
      if (this.thrown >= LEAST) break;
    }
    this.back = Math.max(this.thrown - BESIDE, 0) / BACK; this.place(0);
  }
  /** True once they are back on it. */
  advance(seconds: number): boolean { this.seconds += seconds; this.place(seconds); return this.seconds >= TUMBLE + this.back + MOUNT; }
  /** How far down the scooter lies: it tips at once and is picked up again. */
  get lying(): number { const up = TUMBLE + this.back; return smoothstep(0, TIP, this.seconds) * (1 - smoothstep(up - TIP, up + MOUNT * 0.3, this.seconds)); }
  /** Seconds since they were up again, below 0 before; how much of the way back is walked; and how far they are on it again. */
  get upFor(): number { return this.seconds - TUMBLE; }
  get walks(): boolean { return this.upFor >= 0 && this.upFor < this.back; }
  get mounted(): number { return smoothstep(0, MOUNT, this.upFor - this.back); }

  private place(seconds: number): void {
    const { upFor, back } = this; let along = this.thrown * (1 - (1 - Math.min(this.seconds / SLIDE, 1)) ** 2); this.facing = Math.atan2(this.wayX, this.wayZ);
    if (upFor >= 0) { this.facing += Math.PI * smoothstep(0, 0.35, upFor); along = upFor < back ? along - upFor * BACK : Math.min(this.thrown, BESIDE); }
    this.x = this.fromX + this.wayX * along; this.z = this.fromZ + this.wayZ * along; this.y = lerp(this.y, height(this.city, this.x, this.z, this.y), eased(SETTLE, seconds));
  }
  /** How much of the metres wanted is clear along a way. */
  private room(ux: number, uz: number, wanted: number, cars: readonly Near[]): number {
    let along = 0.3, { y } = this;
    for (; along < wanted + REACH; along += 0.3) {
      const x = this.fromX + ux * along, z = this.fromZ + uz * along, floor = this.city.height(x, z, y + STEP_UP);
      if (Math.abs(floor - y) > STEP || this.city.water(x, z) > floor + 0.1 || touch(this.city, cars, x, z, BODY, floor)) break;
      y = floor;
    }
    return clamp(along - 0.3 - REACH, 0, wanted);
  }
}
