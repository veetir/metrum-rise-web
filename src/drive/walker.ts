// SPDX-License-Identifier: GPL-3.0-or-later
/** The player on foot: where they are and how they stand, walk, jog, climb steps, wade and swim, as numbers. */
import { height, leaves, STEP_UP, WAYS, type City, type Near, type Solid } from './city.ts';
import { clamp, eased, lerp, lerpTurn, smoothstep, towards } from './sums.ts';
import { touch } from './touch.ts';

/** Metres a second, and how wide they are. */
export const WALK = 1.8, JOG = 5.2, RADIUS = 0.28;
/** Deeper water than this is swum in; and the water's surface over the soles' place then. */
export const WADE = 0.75, AFLOAT = 1.25;
const PACE_RATE = 9, TURN_RATE = 11, MOVE = 0.15, AHEAD = 0.3, WALL = 0.55, CLIMB_COST = 0.7, LEAST_CLIMB = 0.35, SWIM = 1.2, SWIM_HARD = 2;
/** Strokes a second upright, forward and in haste. */
const STROKES = [0.45, 0.62, 0.95] as const, FLOAT_RATE = 5, LIE_RATE = 2.5, FALL = 0.4, SETTLE = 16, GRAVITY = 9.81, SLOW_REACH = 0.32, REACH_RATE = 9, RUN = [2, 3.6] as const;
/** The highest step of a building's stairs; and a building's walls reach over the eyes of who stands on its steps. */
const STAIR = 0.3, OVER = 0.6;
/** Metres that a cycle of the legs covers, walking and running. */
export interface Strides { walk: number; run: number }

export class Walker {
  /** Of the soles. */ x = 0; y = 0; z = 0; /** 0 looks along -z and grows to the left. */ heading = 0; vx = 0; vz = 0;
  /** The legs' cycle, 0 to 1, how much of a whole walk is in it, and of a run. */ phase = 0; reach = 0; running = 0;
  /** How far they swim, how far they lie in the water, and how much of the stroke is done. */ afloat = 0; lying = 0; stroke = 0;
  strides: Strides = { walk: 1.5, run: 3.1 };
  private fall = 0; private readonly city: City; private readonly step: () => void;
  people: readonly Solid[] = [];
  /** `step` is told of each footfall and stroke. */
  constructor(city: City, step: () => void) { this.city = city; this.step = step; }

  get speed(): number { return Math.hypot(this.vx, this.vz); }
  /** Set down at a place, on what is there. */
  stand(x: number, y: number, z: number, heading: number): void {
    this.x = x; this.z = z; this.y = this.floor(x, z, y); this.heading = heading; this.vx = this.vz = this.reach = this.running = this.fall = this.lying = 0; this.afloat = deep(this.depth(x, z));
  }

  /** One frame on their way, at most 1 long, at a pace in metres a second. */
  advance(seconds: number, wx: number, wz: number, pace: number, cars: readonly Near[]): void {
    if (seconds <= 0) return;
    const wet = this.depth(this.x, this.z), goes = wx !== 0 || wz !== 0; if (wet > 0) pace = lerp(pace, pace > WALK ? SWIM_HARD : SWIM, Math.min(wet / WADE, 1));
    this.afloat = towards(this.afloat, deep(wet), FLOAT_RATE * seconds);
    pace *= clamp(1 - CLIMB_COST * this.climb(wx, wz), LEAST_CLIMB, 1); const t = eased(PACE_RATE, seconds); this.vx = lerp(this.vx, wx * pace, t); this.vz = lerp(this.vz, wz * pace, t);
    if (goes) this.heading = lerpTurn(this.heading, Math.atan2(-wx, -wz), eased(TURN_RATE, seconds)); else if (this.speed < 0.08) this.vx = this.vz = 0;
    const { x, z } = this; this.move(this.vx * seconds, this.vz * seconds, cars); this.settle(seconds); this.legs(seconds, Math.hypot(this.x - x, this.z - z));
  }

  private move(dx: number, dz: number, cars: readonly Near[]): void {
    const moves = Math.max(Math.ceil(Math.hypot(dx, dz) / MOVE), 1);
    for (let i = 0; i < moves; i++) {
      const { x, z } = this, wet = this.depth(x, z), sx = dx / moves, sz = dz / moves; let nx = x, nz = z;
      if (Math.abs(sx) + Math.abs(sz) > 1e-6) for (const turn of WAYS) {
        const c = Math.cos(turn), s = Math.sin(turn), ux = sx * c - sz * s, uz = sx * s + sz * c;
        if (this.free(x, z, ux, uz, wet)) { nx = x + ux; nz = z + uz; break; }
      }
      for (let push = 0; push < 4; push++) {
        const hit = touch(this.city, cars, nx, nz, RADIUS, this.y, false, this.people); if (!hit) break;
        // A car that drives does not take along someone it leaves behind.
        if (hit.car && Math.hypot(hit.car.vx, hit.car.vz) > 0.5 && this.vx * hit.nx + this.vz * hit.nz > -0.3) break;
        // The side of the steps that they stand on is no wall.
        if (hit.solid.made === 'wall' && this.over(nx, nz, hit.nx, hit.nz, RADIUS - hit.depth)) break;
        nx += hit.nx * (hit.depth + 0.001); nz += hit.nz * (hit.depth + 0.001); if (push === 3) { nx = x; nz = z; }
      }
      this.x = nx; this.z = nz; if (this.raised(nx, nz)) this.keepOff();
    }
  }
  private over(x: number, z: number, nx: number, nz: number, far: number): boolean {
    const y = this.y + OVER; return this.raised(x, z) && this.city.clear(x, y, z, x - nx * (far + 0.05), y, z - nz * (far + 0.05)) >= 1;
  }
  /** On steps or a roof the walls known from the yard are too low: a door stands on its landing. */
  private keepOff(): void {
    const { x, z, city } = this, y = this.y + OVER;
    for (let k = 0; k < 8; k++) { const u = Math.sin(k * Math.PI / 4), v = Math.cos(k * Math.PI / 4), into = RADIUS * (1 - city.clear(x, y, z, x + u * RADIUS, y, z + v * RADIUS)); this.x -= u * into; this.z -= v * into; }
  }
  private raised(x: number, z: number): boolean { return this.y > this.city.height(x, z, this.y + STEP_UP) + 0.1; }
  private free(x: number, z: number, dx: number, dz: number, wet: number): boolean {
    if (leaves(this.city, x + dx, z + dz, dx, dz)) return false;
    const l = Math.hypot(dx, dz), y = this.city.height(x + dx / l * AHEAD, z + dz / l * AHEAD, this.y + STEP_UP);
    if (y === -Infinity) return this.city.height(x, z, this.y + STEP_UP) === -Infinity;
    return y - this.y <= WALL || wet > WADE;
  }
  /** How steep the ground rises ahead. */
  private climb(wx: number, wz: number): number { const l = Math.hypot(wx, wz); return l > 0 ? Math.max(this.under(this.x + wx / l * 0.6, this.z + wz / l * 0.6, this.y) - this.y, 0) / 0.6 : 0; }

  private settle(seconds: number): void {
    const floor = this.floor(this.x, this.z, this.y);
    if (floor < this.y - FALL || (this.fall > 0 && floor < this.y)) { this.fall += GRAVITY * seconds; this.y = Math.max(this.y - this.fall * seconds, floor); if (this.y <= floor) this.fall = 0; }
    else { this.fall = 0; this.y = lerp(this.y, floor, eased(SETTLE, seconds)); }
  }
  private legs(seconds: number, moved: number): void {
    const pace = moved / seconds; this.lying = lerp(this.lying, smoothstep(0.15, 0.8, pace), eased(LIE_RATE, seconds));
    if (this.afloat > 0.5) {
      this.reach = this.running = 0; this.stroke += lerp(STROKES[0], lerp(STROKES[1], STROKES[2], smoothstep(SWIM, SWIM_HARD, pace)), this.lying) * seconds;
      if (this.stroke >= 1) { this.stroke %= 1; this.step(); }
      return;
    }
    const wanted = pace > 0.1 && this.fall <= 0 ? lerp(SLOW_REACH, 1, Math.min(pace / WALK, 1)) : 0;
    this.reach = lerp(this.reach, wanted, eased(REACH_RATE, seconds)); this.running = lerp(this.running, smoothstep(RUN[0], RUN[1], pace), eased(REACH_RATE, seconds));
    if (wanted <= 0) return;
    const was = this.phase; this.phase += moved / lerp(this.strides.walk * Math.max(this.reach, SLOW_REACH), this.strides.run, this.running);
    if (Math.floor(this.phase * 2) > Math.floor(was * 2)) this.step();
    this.phase %= 1;
  }

  private under(x: number, z: number, from: number): number { return footing(this.city, x, z, from); }
  private floor(x: number, z: number, from: number): number { return Math.max(this.under(x, z, from), Math.min(this.city.water(x, z) - AFLOAT, from + STEP_UP)); }
  private depth(x: number, z: number): number { const water = this.city.water(x, z); return water === -Infinity ? 0 : Math.max(water - this.under(x, z, this.y), 0); }
}
const deep = (depth: number) => smoothstep(WADE, AFLOAT - 0.05, depth);
/** What someone would stand on at a place: the ground, or steps and roofs that a foot gets onto. */
export function footing(city: City, x: number, z: number, from: number): number {
  const ground = height(city, x, z, from), top = from + STAIR, deep = ground - top; if (deep >= 0) return ground;
  const share = city.clear(x, top, z, x, ground, z); return share < 1 ? top + deep * share : ground;
}
/** Which sound a foot makes at a place. */
export function stepSound(city: City, x: number, y: number, z: number): string {
  if (city.water(x, z) > y + 0.04) return 'world.footstep_water';
  const on = city.ground(x, z, y + STEP_UP);
  return on === 'road' || on === 'yard' ? 'world.footstep' : on === 'gravel' ? 'world.footstep_gravel' : on.endsWith('_forest') && city.trees(x, z) > 0 ? 'world.footstep_forest' : 'world.footstep_grass';
}
