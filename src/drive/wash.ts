// SPDX-License-Identifier: GPL-3.0-or-later
/** The car wash at work (car_wash.gd): a car driven into its bay is stopped, the gantry runs over it to the tail and back, and it is clean. Metres as the lot has them: +z to the street, a car drives in along -z. */
import { toWorld } from '../buildings/site.ts';
import { clamp, lerp, smoothstep } from './sums.ts';

/** A car wash: where its lot is, how it is turned and how high it lies. */
export interface Bay { readonly type: string; readonly x: number; readonly z: number; readonly yaw: number; readonly level: number }
interface Washed { readonly x: number; readonly y: number; readonly z: number; readonly heading: number; readonly speed: number; readonly size: { readonly long: number; readonly wide: number; readonly high: number } }

/** How often the nearest one is looked up, seconds, and how near it must be. */
const LOOK = 0.5, NEAR = 60;
/** The brushes' way out and back, and the time they take to start; radians a second. */
const OUT = 1.5, BACK = 1.1, START = 0.35, TURNS = 11;
/** The bay catches a car this far before the mark, no faster than this, and as straight as this. */
const CATCH = 0.9, CATCH_PACE = 6, STRAIGHT = 0.94;
/** One that stands in the bay this long unwashed is told why; what counts as standing. */
const STANDS = 0.8, STILL = 0.3;
/** What fits between the gantry's legs, and what is clean already. */
const FITS = { long: 6.1, wide: 2.6, high: 2.7 }, CLEAN = 0.02;
/** The bay's middle, the line under its door, its back, and where a nose is to stop. */
const X = 4, FLOOR = 0.02, MIDDLE = -6.4, DOOR = -2.26, REAR = -14, STOP = -9.6;
/** The gantry at rest and as far as it goes; the upright brushes from it, open and closed, and their radius; the brush across. */
export const PARKED = -11.7, FRONT = -3.75, SIDE = { open: 1.74, closed: 0.42, z: 0.62, radius: 0.42 }, TOP = { z: -0.22, parked: 3.12, lowest: 0.75, radius: 0.38 };

export class Wash {
  working = false; /** The one at work, or the last one near. */ bay: Bay | undefined; /** 0 to 1 while the brushes turn. */ turning = 0; time = 0;
  /** Where its pieces are: the gantry along the bay, the upright brushes from its middle, the height of the brush across, and how far all three have turned. */
  gantry = PARKED; across = SIDE.open; top = TOP.parked; spin = 0;
  private readonly find: (x: number, z: number, reach: number) => Bay | undefined;
  private wait = 0; private nose = 0; private long = 1; private wide = 1; private high = 1; /** A car was done or refused, and has not left the bay since. */ private served = false; private stood = 0;
  constructor(find: (x: number, z: number, reach: number) => Bay | undefined) { this.find = find; }

  /** One frame with this car, dirty by `dirt`; a line for the player who gets no wash there. */
  advance(seconds: number, car: Washed, dirt: number): string {
    if (this.working) { this.run(seconds); return ''; }
    if ((this.wait -= seconds) <= 0) { this.wait = LOOK; this.bay = this.find(car.x, car.z, NEAR); } const { bay } = this; if (!bay) return '';
    const { size, speed } = car, c = Math.cos(bay.yaw), s = Math.sin(bay.yaw), dx = car.x - bay.x, dz = car.z - bay.z, x = dx * c - dz * s, nose = dx * s + dz * c - size.long / 2, straight = Math.cos(car.heading - bay.yaw);
    if (Math.abs(x - X) >= 1.2 || nose >= DOOR || nose <= REAR || Math.abs(car.y - bay.level - FLOOR) >= 2) { this.served = false; this.stood = 0; return ''; }
    if (this.served) return '';
    this.stood = Math.abs(speed) < STILL ? this.stood + seconds : 0;
    if (straight < STRAIGHT || nose > STOP + CATCH || speed < 0 || speed > CATCH_PACE) {
      if (this.stood < STANDS) return ''; this.stood = -4;
      if (straight < 0) { this.served = true; return 'Drive in nose first to be washed'; } return straight < STRAIGHT ? 'Straighten up to be washed' : 'Drive further in to be washed';
    }
    this.served = true;
    if (size.long > FITS.long || size.wide > FITS.wide || size.high > FITS.high) return 'Too big for this car wash';
    if (dirt < CLEAN) return 'The vehicle is clean already';
    this.long = size.long; this.wide = size.wide; this.high = size.high; this.nose = nose; this.working = true; this.time = 0; this.run(0); return '';
  }
  /** Metres behind the car's middle up to which it is clean. */
  get washed(): number { return !this.working ? -100 : this.time > START + OUT ? 100 : this.gantry - this.nose - this.long / 2; }
  /** Where it is watched from, or what is looked at. */
  view(to: 'from' | 'at', out: { x: number; y: number; z: number }): void {
    const b = this.bay!, from = to === 'from', p = toWorld(b, X + (from ? 1.35 : -0.35), from ? DOOR + 2.3 : MIDDLE); out.x = p[0]; out.z = p[1]; out.y = b.level + (from ? 2.75 : 1.25);
  }
  stop(): void { this.working = this.served = false; this.turning = 0; this.wait = 0; this.bay = undefined; }

  private run(seconds: number): void {
    this.time += seconds; const { time, nose, long } = this, left = START + OUT + BACK - time; if (left <= 0) { this.working = false; this.turning = 0; return; }
    const t = time - START, z = this.gantry = t <= OUT ? lerp(PARKED, FRONT, smoothstep(0, 1, Math.max(t, 0) / OUT)) : lerp(FRONT, PARKED, smoothstep(0, 1, (t - OUT) / BACK)); this.turning = smoothstep(0, START, time) * smoothstep(0, 0.3, left); this.spin = time * TURNS;
    // Beside the car the uprights lie on its flanks; before the nose and behind the tail they close.
    const side = z + SIDE.z, beyond = Math.max(nose - side, side - nose - long), flank = Math.min(this.wide / 2 + SIDE.radius * 0.8, SIDE.open);
    this.across = lerp(SIDE.open, lerp(flank, SIDE.closed, smoothstep(SIDE.radius * 0.8, SIDE.radius + 0.5, beyond)), this.turning); this.top = lerp(TOP.parked, this.over(z + TOP.z), this.turning);
  }
  /** The height the brush across rolls at: the car's outline, a bonnet lower than the roof. */
  private over(z: number): number {
    const { high } = this, share = (z - this.nose) / this.long, bonnet = high > 1.9 && share > 0.16 ? high : Math.min(high * 0.62, 1.15); let y = lerp(bonnet, high, smoothstep(0.2, 0.42, share));
    if (share < 0 || share > 1) y = lerp(y, 0.5, smoothstep(0, 0.12, Math.max(-share, share - 1))); return clamp(y + TOP.radius * 0.85, TOP.lowest, TOP.parked);
  }
}
