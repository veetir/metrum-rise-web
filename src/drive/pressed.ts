// SPDX-License-Identifier: GPL-3.0-or-later
/** Plants pressed down by the player's vehicle, jet ski and feet, after the game's grass_tracks.gd: a small map round them of what rolled where, and when. Nothing saves it. */
import type { DrivenCar } from './car.ts';
import { clamp, lerp, smoothstep } from './sums.ts';

/** Cells of a tile's side and tiles of the map's, metres of a cell, and how far from the middle plants are pressed: the map holds that much on every side. */
export const CELLS = 32, SIDE = 8, CELL = 0.25, SEEN = 27;
/** Seconds that plants of the ground lie, and then rise. */
export const LIES = 25, RISES = 20;
/** How far apart the squares are touched, the longest way between two frames that is no jump, metres; a tyre's width; how flat a wheel leaves plants, and the car's floor between its wheels; feet, which take a narrower way. */
const STEP = CELL * 0.7, JUMP = 8, TYRE = 0.36, WHEEL = 0.95, BETWEEN = 0.45, FEET = 0.6;
/** How far beside a hull the plants of the water are still pushed over, and how far outward, radians; half its size, and its keel under the water. */
const WASH = 0.5, SPREAD = 0.9, HULL = [0.6, 1.6] as const, KEEL = 0.22;
/** Half sizes of the e-scooter and of who walks, and how far apart their wheels and feet are. */
const SCOOTER = [0.25, 0.6, 0.3] as const, WALKER = [0.1, 0.1, 0.16] as const;
/** Seconds between two marks of a car that stands. */
const STANDS = 5, NEVER = -1000, SIZE = CELLS * CELLS * 2, TURN = Math.PI * 2;

interface Place { x: number; y: number; z: number; heading: number }

export class Pressed {
  /** For each square when it was last pressed, and how flat (the fraction) and which way (whole 64ths of a turn); the tiles that changed. */
  readonly rows = new Float32Array(SIZE * SIDE * SIDE); readonly changed = new Set<number>();
  /** Its own clock; the middle of what presses, the way it points, its half sizes (0: nothing), and the height nothing stands above under a hull. */
  now = 0; x = 0; y = 0; z = 0; ax = 0; az = -1; wide = 0; long = 0; keel = NEVER;
  private readonly held = new Float64Array(SIDE * SIDE).fill(NaN); private middle = NaN; private readonly used = new Uint8Array(SIDE * SIDE); private wasX = NaN; private wasZ = NaN; private by = ''; private stood = -Infinity;
  constructor() { for (let i = 0; i < this.rows.length; i += 2) this.rows[i] = NEVER; }

  /** Nobody presses any more, and the plants stand again. */
  lift(): void { this.wide = this.long = 0; this.wasX = NaN; this.stood = -Infinity; this.used.forEach((on, slot) => { if (on) this.clear(slot); }); }
  car(seconds: number, car: DrivenCar): void { this.follow(seconds, 'car', car, car.size.wide / 2, car.size.long / 2, car.rear, car.track, car.ground !== 'road' && !car.offWheels, WHEEL, BETWEEN); }
  scooter(seconds: number, at: Place, rolls: boolean): void { this.follow(seconds, 'scooter', at, SCOOTER[0], SCOOTER[1], 0, SCOOTER[2], rolls, WHEEL, BETWEEN); }
  walker(seconds: number, at: Place, soft: boolean): void { this.follow(seconds, 'foot', at, WALKER[0], WALKER[1], 0, WALKER[2], soft, FEET, FEET); }
  hull(seconds: number, at: Place, afloat: boolean): void {
    this.move(seconds, 'hull', at, HULL[0], HULL[1]); this.keel = at.y - KEEL; const x = at.x - this.ax * HULL[1] * 0.8, z = at.z - this.az * HULL[1] * 0.8, { wasX, wasZ } = this;
    if (!this.onward(x, z) || !afloat) return;
    const reach = HULL[0] + WASH, way = Math.atan2(z - wasZ, x - wasX), hand = Math.sign((x - wasX) * this.ax + (z - wasZ) * this.az) || 1, steps = Math.ceil(Math.hypot(x - wasX, z - wasZ) / STEP), across = Math.ceil(reach * 2 / STEP);
    for (let i = 1; i <= steps; i++) for (let k = 0; k <= across; k++) {
      const side = lerp(-reach, reach, k / across), flat = WHEEL * (1 - smoothstep(HULL[0] * 0.7, reach, Math.abs(side)));
      this.put(lerp(wasX, x, i / steps) - this.az * side, lerp(wasZ, z, i / steps) + this.ax * side, flat, way + hand * SPREAD * side / reach, true);
    }
  }
  /** A car that waits keeps down what it stands on. */
  stand(car: DrivenCar): void {
    if (this.now - this.stood < STANDS || car.ground === 'road') return; this.stood = this.now;
    const ax = -Math.sin(car.heading), az = -Math.cos(car.heading), { wide, long } = car.size, way = Math.atan2(az, ax);
    for (let u = -wide / 2; u <= wide / 2; u += STEP) for (let v = -long / 2; v <= long / 2; v += STEP) { const x = car.x + ax * v - az * u, z = car.z + az * v + ax * u; if (Math.abs(x - this.x) < SEEN && Math.abs(z - this.z) < SEEN) this.put(x, z, WHEEL, way, false); }
  }
  /** How flat the plants at a place were left, 0 to 1. */
  flat(x: number, z: number): number { return this.rows[this.index(Math.floor(x / CELL), Math.floor(z / CELL)) + 1]! % 1; }

  private follow(seconds: number, by: string, at: Place, wide: number, long: number, behind: number, track: number, on: boolean, wheel: number, between: number): void {
    this.move(seconds, by, at, wide, long); this.keel = NEVER; const x = at.x - this.ax * behind, z = at.z - this.az * behind, { wasX, wasZ } = this; if (!this.onward(x, z) || !on) return;
    const reach = (track + TYRE) / 2, way = Math.atan2(z - wasZ, x - wasX), steps = Math.ceil(Math.hypot(x - wasX, z - wasZ) / STEP), across = Math.ceil(reach * 2 / STEP);
    for (let i = 1; i <= steps; i++) for (let k = 0; k <= across; k++) {
      const side = lerp(-reach, reach, k / across); this.put(lerp(wasX, x, i / steps) - this.az * side, lerp(wasZ, z, i / steps) + this.ax * side, Math.abs(Math.abs(side) - track / 2) <= TYRE / 2 ? wheel : between, way, false);
    }
  }
  private move(seconds: number, by: string, at: Place, wide: number, long: number): void {
    this.now += seconds; if (by !== this.by) { this.by = by; this.wasX = NaN; this.stood = -Infinity; }
    this.x = at.x; this.y = at.y; this.z = at.z; this.ax = -Math.sin(at.heading); this.az = -Math.cos(at.heading); this.wide = wide; this.long = long;
    // The map repeats: tiles that come into it are cleared of what lay a map's width away.
    const wideTile = CELLS * CELL, tx = Math.round(at.x / wideTile), tz = Math.round(at.z / wideTile), middle = nameOf(tx, tz); if (middle === this.middle) return; this.middle = middle;
    for (let j = tz - SIDE / 2; j < tz + SIDE / 2; j++) for (let i = tx - SIDE / 2; i < tx + SIDE / 2; i++) { const slot = slotOf(i, j), name = nameOf(i, j); if (this.held[slot] !== name) { this.held[slot] = name; if (this.used[slot]) this.clear(slot); } }
  }
  /** Whether it went on far enough from the last place to press what lies between. */
  private onward(x: number, z: number): boolean { const far = Math.hypot(x - this.wasX, z - this.wasZ); if (far <= CELL / 2) return false; if (far < JUMP) { this.last(x, z); return true; } this.last(x, z); return false; }
  private last(x: number, z: number): void { this.wasX = x; this.wasZ = z; }
  private clear(slot: number): void { const { rows } = this; for (let i = slot * SIZE; i < (slot + 1) * SIZE; i += 2) { rows[i] = NEVER; rows[i + 1] = 0; } this.used[slot] = 0; this.changed.add(slot); }
  private index(i: number, j: number): number { return slotOf(i >> 5, j >> 5) * SIZE + ((j & CELLS - 1) * CELLS + (i & CELLS - 1)) * 2; }
  /** What lies flatter than this would leave it stays, but for plants of the water, which spring back. */
  private put(x: number, z: number, flat: number, way: number, springs: boolean): void {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL), at = this.index(i, j), { rows } = this;
    if (!springs && rows[at + 1]! % 1 * (1 - clamp((this.now - rows[at]! - LIES) / RISES, 0, 1)) > flat + 0.01) return;
    rows[at] = this.now; rows[at + 1] = Math.floor(((way / TURN) % 1 + 1) % 1 * 63.999) + flat; const slot = slotOf(i >> 5, j >> 5); this.used[slot] = 1; this.changed.add(slot);
  }
}
const nameOf = (i: number, j: number): number => (i + 65536) * 131072 + j + 65536;
const slotOf = (i: number, j: number): number => (j & SIDE - 1) * SIDE + (i & SIDE - 1);
