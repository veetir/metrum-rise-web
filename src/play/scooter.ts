// SPDX-License-Identifier: GPL-3.0-or-later
/** How the jet ski rides: the game's water_scooter.gd in numbers, without a picture. */
import type { World } from '../world/world.ts';
import { waveHeight } from '../world/waves.ts';

const TOP = 25, THRUST = 7, DRAG = THRUST / (TOP * TOP), HOLD = 0.32, BRAKING = 5.5, BACK = 2.4;
const SPOOL = [3.2, 4.5] as const, YAW_STILL = 1.0, YAW_BEST = 1.55, YAW_TOP = 0.8, BEST = 9, YAW_COASTING = 0.16, YAW_RATE = 4;
const KEEL = 2.6, KEEL_MOST = 11, KEPT = 0.55, LOOSE = 0.3, LOOSE_YAW = 1.5, BITES = 1.45;
const PLANING = [4, 11] as const, RISE = 0.13, SITS = [0.10, 0.03] as const, NOSE_HUMP = 0.13, NOSE_PLANING = 0.045, LEAN_MOST = 0.55;
const SPRING = 70, DAMPING = 9, GRAVITY = 9.81, TURN_SPRING = 45, TURN_DAMPING = 9, HARDER = [2.1, 1.5] as const;
const SLAM = 2.6, SLAM_S = 0.16, SLAM_COSTS = [0.018, 0.09] as const, CLEAR = 0.14;
const DRAFT = 0.42, AGROUND = 0.22, AGROUND_HOLD = 5, HALF = 1.35, MOVE = 0.3, STEP_S = 1 / 120;

const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** `gas` 1 opens the jet and -1 brakes, then goes back; `turn` 1 is full left; `loose` lets the stern slide. */
export interface Controls { gas: number; turn: number; loose: boolean }

export class Scooter {
  x = 0; y = 0; z = 0;
  /** Bearing: 0 points to -z, and it grows to the left. */
  heading = 0;
  vx = 0; vz = 0;
  speed = 0; pitch = 0; roll = 0; jet = 0; planing = 0; turned = 0; bucket = 0;
  airborne = false;
  /** How hard it came down in this step, m/s; 0 when it did not. */
  landed = 0;
  private yaw = 0; private rise = 0; private pitchSpeed = 0; private rollSpeed = 0; private wet = 1; private slam = 0;
  private left = 0; private time = 0;

  private readonly world: World;

  constructor(world: World) { this.world = world; }

  place(x: number, z: number, heading: number, time: number): void {
    Object.assign(this, { x, z, heading, y: this.world.level(x, z), vx: 0, vz: 0, speed: 0, pitch: 0, roll: 0, jet: 0, planing: 0, airborne: false });
    this.yaw = this.rise = this.pitchSpeed = this.rollSpeed = this.left = 0; this.time = time;
  }

  get ahead(): readonly [number, number] { return [-Math.sin(this.heading), -Math.cos(this.heading)]; }

  /** Steps of one size, whatever the screen's rate, so that a ride is the same on every machine. */
  advance(seconds: number, controls: Controls): void {
    this.landed = 0;
    this.left = Math.min(this.left + seconds, 0.1);
    while (this.left >= STEP_S) { this.left -= STEP_S; this.time += STEP_S; this.step(STEP_S, controls); }
  }

  private step(dt: number, { gas, turn, loose }: Controls): void {
    const wanted = Math.max(gas, 0);
    this.jet = lerp(this.jet, wanted, ease(wanted > this.jet ? SPOOL[0] : SPOOL[1], dt));
    this.bucket = clamp(this.bucket + (gas < -0.05 ? 5 : -5) * dt, 0, 1);
    this.wet = clamp(this.wet + (this.airborne ? -8 : 8) * dt, 0, 1);
    this.turned = lerp(this.turned, turn, ease(9, dt));
    this.push(dt, gas, loose);
    this.go(dt);
    this.ride(dt);
  }

  private push(dt: number, gas: number, loose: boolean): void {
    const [ax, az] = this.ahead, sx = az, sz = -ax;
    let on = this.vx * ax + this.vz * az, off = this.vx * sx + this.vz * sz;
    const pace = Math.abs(on), fast = clamp((pace - BEST) / (TOP - BEST), 0, 1);
    const rate = pace > BEST ? lerp(YAW_BEST, YAW_TOP, fast) : lerp(YAW_STILL, YAW_BEST, pace / BEST);
    let wanted = this.turned * rate * lerp(YAW_COASTING * Math.min(pace / 6, 1), 1, Math.max(this.jet, 0.55 * this.bucket));
    if (loose) wanted *= LOOSE_YAW;
    if (on < -0.3) wanted = -wanted;
    this.yaw = lerp(this.yaw, wanted, ease(YAW_RATE * lerp(1, BITES, fast) * this.wet, dt));
    this.heading += this.yaw * dt;
    const stuck = 1 - smooth(AGROUND, DRAFT, this.world.lakeDepth(this.x, this.z));
    on += (THRUST * this.jet * (1 - this.bucket) * (1 - stuck) * this.wet - DRAG * on * Math.abs(on)) * dt;
    on *= Math.exp(-HOLD * (1 - this.jet) * this.wet * dt);
    if (gas < -0.05 && !this.airborne) {
      const change = (on > 0 ? BRAKING : 1.6) * this.bucket * Math.abs(gas) * dt;
      on = on > -BACK ? Math.max(on - change, -BACK) : Math.min(on + change, -BACK);
    }
    if (stuck > 0) {
      if (on > 0 || gas >= 0) on *= Math.exp(-AGROUND_HOLD * stuck * dt);
      off *= Math.exp(-AGROUND_HOLD * stuck * dt);
    }
    const kept = clamp(off * KEEL * lerp(1, BITES, fast), -KEEL_MOST, KEEL_MOST) * (loose ? LOOSE : 1) * this.wet * dt;
    off -= kept;
    on += Math.abs(kept) * KEPT * Math.sign(on) * Math.min(Math.abs(on) / 5, 1);
    this.vx = ax * on + sx * off; this.vz = az * on + sz * off;
    const [bx, bz] = this.ahead;
    this.speed = this.vx * bx + this.vz * bz;
  }

  private go(dt: number): void {
    let left = Math.hypot(this.vx, this.vz) * dt;
    while (left > 0.0001) {
      const mps = Math.hypot(this.vx, this.vz), step = Math.min(left, MOVE), dx = this.vx / mps, dz = this.vz / mps;
      left -= step;
      // There is water for its keel ahead, or more of it than here.
      const lead = HALF * 0.8, next = this.world.lakeDepth(this.x + dx * (step + lead), this.z + dz * (step + lead));
      if (next <= AGROUND * 0.5 && next <= this.world.lakeDepth(this.x + dx * lead, this.z + dz * lead)) { this.vx = this.vz = 0; return; }
      this.x += dx * step; this.z += dz * step;
    }
  }

  private ride(dt: number): void {
    const [ax, az] = this.ahead, sx = az, sz = -ax, lake = this.world.level(this.x, this.z), wave = (f: number, s: number) =>
      waveHeight(this.x + ax * f + sx * s, this.z + az * f + sz * s, this.time);
    const pace = Math.abs(this.speed), share = clamp(pace / TOP, 0, 1);
    this.planing = lerp(this.planing, smooth(PLANING[0], PLANING[1], pace), ease(2.5, dt));
    const bow = wave(HALF, 0), tail = wave(-HALF, 0), left = wave(0, 0.5), right = wave(0, -0.5);
    const floats = Math.max(lake + (bow + tail + left + right) * 0.25 + RISE * this.planing, lake - this.world.lakeDepth(this.x, this.z) + 0.12);
    this.slam = Math.max(this.slam - dt, 0);
    const pressed = SPRING * lerp(1, HARDER[0], share) * (floats - this.y)
      - DAMPING * lerp(1, HARDER[1], share) * (this.slam > 0 && this.rise < 0 ? SLAM : 1) * this.rise;
    this.rise += Math.max(pressed, -GRAVITY) * dt; this.y += this.rise * dt;
    const over = this.y - floats;
    if (!this.airborne && over > CLEAR) this.airborne = true;
    else if (this.airborne && over < 0.03) {
      this.airborne = false;
      if (this.rise < -0.9) {
        this.slam = SLAM_S; this.landed = -this.rise;
        const keep = 1 - Math.min(-this.rise * SLAM_COSTS[0], SLAM_COSTS[1]); this.vx *= keep; this.vz *= keep;
      }
    }
    const hump = Math.exp(-(((pace - 5.5) / 2.6) ** 2)) * this.jet;
    let pitch = Math.atan2(bow - tail, 2 * HALF) * lerp(1, 0.75, this.planing) + NOSE_HUMP * hump + NOSE_PLANING * this.planing * (0.5 + 0.5 * this.jet);
    const roll = clamp((-this.yaw * pace / GRAVITY) * 0.85, -LEAN_MOST, LEAN_MOST) - this.turned * 0.05 + Math.atan2(left - right, 1) * lerp(0.9, 0.35, this.planing);
    if (this.airborne) pitch = this.pitch - (0.25 * this.rise) / GRAVITY - 0.1;
    const weak = this.airborne ? 0.25 : lerp(1, HARDER[0], share), firm = this.airborne ? 1 : lerp(1, HARDER[1], share);
    this.pitchSpeed += ((pitch - this.pitch) * TURN_SPRING * weak - this.pitchSpeed * TURN_DAMPING * firm) * dt;
    this.rollSpeed += ((roll - this.roll) * TURN_SPRING * weak - this.rollSpeed * TURN_DAMPING * firm) * dt;
    this.pitch = clamp(this.pitch + this.pitchSpeed * dt, -0.5, 0.6);
    this.roll = clamp(this.roll + this.rollSpeed * dt, -0.7, 0.7);
  }

  /** How deep the hull sits into the water it floats on, metres. */
  get sits(): number { return lerp(SITS[0], SITS[1], this.planing); }
}
