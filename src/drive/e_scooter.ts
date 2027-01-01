// SPDX-License-Identifier: GPL-3.0-or-later
/** The e-scooter as numbers: its pace, bends, slides, hops, kerbs, springs and falls. What it feels comes from the ground under its wheels, read every few centimetres. Heading 0 looks along -z and grows to the left. */
import { height, isSign, leaves, STEP_UP, type City, type Ground, type Near, type Solid } from './city.ts';
import { Fall } from './scooter_fall.ts';
import { clamp, eased, lerp, smoothstep, towards, wrap } from './sums.ts';
import { touch } from './touch.ts';

/** 25 km/h, the most one of these may do in Finland, and boosted. */
export const TOP = 25 / 3.6, BOOST = 42 / 3.6;
/** Its width and length, standing. */
export const WIDE = 0.5, LONG = 1.2;
const PULL = 2.6, BOOST_PULL = 4.2, BRAKES = 5.5, COASTING = 0.7, BACKWARDS = 0.9;
/** The pace it keeps on soft ground, m/s. */
const PACE: Readonly<Partial<Record<Ground, number>>> = { road: TOP, yard: 4.6, kept_lawn: 4.4, verge: 4.2, lawn: 4, meadow: 2.8, beach: 2 }, SOFTEST = 1.6, SOFT_DRAG = 2, SOFT_BOOST = 1.35, STAND = 4;
/** The share of its pace lost for each metre risen per metre, and the least it keeps. */
const CLIMB_COST = 2.6, LEAST_CLIMB = 0.35;
const TIGHTEST = 1.2, BEND = 5.5, TURN_RATE = 7;
/** The rear wheel locked: how fast it comes round, how far out it goes, how soon the way it goes follows, held and let go, 1/s, and what it costs, m/s². */
const SLIDE_RATE = 2.7, SLIDE_MOST = 1.4, SLIDE_GRIP = [1.1, 5] as const, SLIDE_DRAG = 3.4, SLIDE_FROM = [1.2, 2.6] as const;
export const BASE = 0.93; const AXLE = BASE / 2, WHEEL = 0.135, RADIUS = 0.3, MOVE = 0.06;
/** Steeper than this is a kerb, not a slope. Up to the one it is not felt, over the other it is a wall. */
const STEEP = 1.3, KERB_FELT = 0.045, KERB_MOST = 0.21, KERB_COST = 4.5, COST_RATE = 7;
/** A kerb this high throws the rider off above the first pace met squarely, above the second met askew; something solid above the third. */
const TRIP = 0.07, TRIPS = [4.4, 2.6] as const, ASKEW = 0.85, CRASH = 3.6;
/** Over this pace a sign throws the rider off. */
const SIGN_CRASH = 1.8;
/** A hop: how high for a tap and held for the whole time; how far the rider crouches for it, and tucks the knees in the air. */
const HOP = [0.15, 0.55] as const, HOP_FULL = 1, CROUCH = 0.21, TUCK = 0.13, NOSE_UP = 0.07;
const WADE = 0.3, FALL = 0.4, GRAVITY = 9.81, SETTLE = 24, KNEE_SPRING = 130, KNEE_DAMPING = 13, KNEE_MOST = 0.14;
/** The springs at each end, how a pull and the rider's weight press them, and how uneven soft ground is. */
const SPRING = 170, DAMPING = 9, SPRING_MOST = 0.032, PULL_DIP = 0.0035, WEIGHT_DIP = 0.012, UNEVEN = 0.012, WEIGHT_RATE = 6, PULL_WEIGHT = 0.09;
const LYING = 1.33, LYING_UP = 0.06, PARKED_LEAN = 0.09;

export interface Asked { /** 1 goes, -1 brakes and then pushes back. */ pedal: number; /** 1 is full left. */ turn: number; /** The rider's weight, forward 1. */ lean: number; hand: boolean; boost: boolean; /** Crouches while held and hops when let go. */ hop: boolean }

export class EScooter {
  x = 0; y = 0; z = 0; heading = 0; /** Along the heading, m/s; backwards below 0. */ speed = 0;
  /** How far the wheels have turned. */ rolled = 0; rearRolled = 0; /** The knees after a jolt, metres; the weight, forward 1; how far the rear has slid out. */ knees = 0; weight = 0; slide = 0;
  ridden = false; airborne = false; /** The rider was thrown off and is not back yet. */ down = false; readonly fall: Fall; /** How far each end's springs are pressed. */ readonly dips = [0, 0];
  private turning = 0; private pitch = 0; private grade = 0; private frontY = 0; private rearY = 0; private kerb = 0; private kneeSpeed = 0; private rise = 0; private charge = 0; private crouch = 0; private hopHeld = false; private cost = 0; private side = 1; private soft = 0; private locked = false;
  private readonly dipSpeeds = [0, 0]; private readonly wheels = [0, 0]; private readonly wheelSpeeds = [0, 0]; private cars: readonly Near[] = [];
  private readonly city: City; private readonly say: (what: 'kerb' | 'fell' | 'sign', by: number) => void;
  people: readonly Solid[] = [];
  constructor(city: City, say: (what: 'kerb' | 'fell' | 'sign', by: number) => void) { this.city = city; this.say = say; this.fall = new Fall(city); }

  /** Stands it at a place with someone about to ride it. */
  begin(x: number, y: number, z: number, heading: number): void {
    this.x = x; this.z = z; this.heading = heading; this.rest(); this.feel(y); this.y = (this.frontY + this.rearY) / 2; this.pitch = Math.atan2(this.frontY - this.rearY, BASE); this.grade = 0; this.wheelsNow(); this.ridden = true;
  }
  /** Leaves it on its stand. */
  park(): void { this.ridden = false; this.rest(); }
  private rest(): void { this.speed = this.turning = this.knees = this.kneeSpeed = this.slide = this.weight = this.rise = this.charge = this.crouch = this.cost = this.kerb = 0; this.airborne = this.down = this.locked = this.hopHeld = false; this.dips.fill(0); this.dipSpeeds.fill(0); this.wheelSpeeds.fill(0); }

  /** How far it leans, left over 0. */
  get lean(): number { return Math.atan(this.speed * this.turning / GRAVITY) + this.slide * 0.22; }
  /** The ground under it. */
  get floor(): number { return (this.frontY + this.rearY) / 2; }
  /** How deep the rider's knees are bent. */
  get bent(): number { return clamp(this.knees + this.crouch, 0, CROUCH + 0.04); }
  /** As it is drawn, the front along +z: its roll and pitch, its height over the ground, and how far the bars are turned, into a slide as a rider holds them. */
  get roll(): number { return lerp(this.ridden ? -this.lean : -PARKED_LEAN, LYING * this.side, this.down ? this.fall.lying : 0); }
  get tilt(): number { return this.pitch - (this.dips[0]! - this.dips[1]!) / BASE; }
  get lift(): number { return (this.down ? this.fall.lying * LYING_UP : 0) - (this.dips[0]! + this.dips[1]!) / 2; }
  get bars(): number { return this.ridden ? clamp(Math.atan(this.turning * BASE / Math.max(Math.abs(this.speed), 0.8)) * Math.sign(this.speed) - this.slide * 0.6, -0.7, 0.7) : 0.35; }
  private get wayX(): number { return -Math.sin(this.heading - this.slide); }
  private get wayZ(): number { return -Math.cos(this.heading - this.slide); }

  advance(seconds: number, asked: Asked, cars: readonly Near[]): void {
    this.cars = cars; if (this.down) { this.lie(seconds); return; }
    this.hop(seconds, asked.hop); const before = this.speed; let { turn } = asked;
    // In the air there is nothing to push on or to brake with.
    if (this.airborne) turn *= 0.35; else { this.pace(seconds, asked.pedal, asked.boost); this.slip(seconds, turn, asked.hand); }
    const paid = this.cost * eased(COST_RATE, seconds); this.cost -= paid; this.speed *= Math.exp(-paid);
    const pull = clamp((this.speed - before) / Math.max(seconds, 0.001), -BRAKES, BRAKES), pace = Math.abs(this.speed); this.weight = lerp(this.weight, clamp(asked.lean + pull * PULL_WEIGHT, -1, 1), eased(WEIGHT_RATE, seconds));
    this.turning = lerp(this.turning, turn * Math.min(pace / TIGHTEST, BEND / Math.max(pace, 0.5)) * Math.sign(this.speed), eased(TURN_RATE, seconds)); this.heading = wrap(this.heading + this.turning * seconds);
    this.go(this.speed * seconds); this.settle(seconds); this.spring(seconds, pull);
  }

  private hop(seconds: number, held: boolean): void {
    if (held && !this.airborne) this.charge = Math.min(this.charge + seconds / HOP_FULL, 1);
    else if (this.hopHeld && !held) { if (!this.airborne) { this.rise = Math.sqrt(2 * GRAVITY * lerp(HOP[0], HOP[1], this.charge)); this.airborne = true; } this.charge = 0; }
    this.hopHeld = held;
    // They straighten as it leaves, pull it up under them, and land on straighter legs.
    this.crouch = lerp(this.crouch, this.airborne ? TUCK * smoothstep(-2.6, 0.4, this.rise) : CROUCH * Math.sqrt(this.charge), eased(14, seconds));
  }
  private pace(seconds: number, pedal: number, boost: boolean): void {
    let ground = this.city.ground(this.x, this.z, this.y + STEP_UP); if (ground.endsWith('_forest') && this.city.trees(this.x, this.z) < STAND) ground = 'meadow';
    let most = PACE[ground] ?? SOFTEST; this.soft = 1 - Math.min(most / TOP, 1); if (boost) most = ground === 'road' ? BOOST : most * SOFT_BOOST; most *= clamp(1 - CLIMB_COST * this.grade, LEAST_CLIMB, 1);
    if (pedal > 0) { const wanted = most * pedal; if (this.speed < wanted) this.speed = Math.min(this.speed + (boost ? BOOST_PULL : PULL) * clamp((most - this.speed) * 0.8, 0.15, 1) * seconds, wanted); }
    else if (pedal < 0) this.speed = this.speed > 0 ? towards(this.speed, 0, -pedal * BRAKES * seconds) : Math.max(this.speed - PULL * seconds, pedal * BACKWARDS);
    else this.speed = towards(this.speed, 0, COASTING * seconds);
    if (this.speed > most) this.speed = Math.max(this.speed - (SOFT_DRAG + (this.speed - most) * 1.5) * seconds, most);
  }
  /** The locked rear wheel swings out the way the bars point, and it goes on the way it went until the tyre grips again. */
  private slip(seconds: number, turn: number, hand: boolean): void {
    this.locked = hand && Math.abs(this.speed) > 0.05;
    if (this.locked) { const out = turn * SLIDE_RATE * smoothstep(SLIDE_FROM[0], SLIDE_FROM[1], this.speed) * seconds; this.heading = wrap(this.heading + out); this.slide = clamp(this.slide + out, -SLIDE_MOST, SLIDE_MOST); this.speed = towards(this.speed, 0, SLIDE_DRAG * seconds); }
    this.slide *= Math.exp(-SLIDE_GRIP[this.locked ? 0 : 1] * seconds); if (Math.abs(this.slide) < 0.002 || this.speed < 0.3) this.slide = 0;
    this.speed *= 1 - Math.min(Math.sin(Math.abs(this.slide)) * 0.8 * seconds, 1);
  }

  /** Along its way in short moves, over kerbs and round what is solid. */
  private go(way: number): void {
    const moves = Math.max(Math.ceil(Math.abs(way) / MOVE), 1), part = way / moves, sign = Math.sign(part);
    for (let i = 0; i < moves; i++) {
      if (Math.abs(part) < 1e-7 || sign !== Math.sign(this.speed)) { this.pushOut(); return; }
      const dx = this.wayX * part, dz = this.wayZ * part; if (!this.free(dx, dz)) { this.stopAt(1); return; }
      const lx = this.x + dx + this.wayX * AXLE * sign, lz = this.z + dz + this.wayZ * AXLE * sign, before = part > 0 ? this.frontY : this.rearY, was = this.airborne ? Math.max(this.y, before) : before, y = height(this.city, lx, lz, was), rise = y - was;
      if (rise > Math.abs(part) * STEEP) {
        const felt = Math.max(this.kerb - KERB_FELT, 0); this.kerb += rise;
        if (this.kerb > TRIP && Math.abs(this.speed) > this.tripsAt(lx, lz, was)) { this.crash(sign); return; }
        if (this.kerb > KERB_MOST) { this.kerb = 0; this.stopAt(0.8); return; }
        this.cost += KERB_COST * (Math.max(this.kerb - KERB_FELT, 0) - felt);
      } else {
        if (this.kerb > KERB_FELT) { this.jolt(this.kerb); this.say('kerb', this.kerb); }
        this.kerb = 0; if (rise < -KERB_FELT && !this.airborne) { this.jolt(-rise); this.say('kerb', -rise); }
      }
      this.x += dx; this.z += dz; this.rolled = (this.rolled + part / WHEEL) % (Math.PI * 2); if (!this.locked) this.rearRolled = (this.rearRolled + part / WHEEL) % (Math.PI * 2);
      this.feel(Math.max(this.y, y)); this.pushOut(); if (this.down) return;
    }
  }
  /** The pace over which a kerb throws the rider off: less when it is met askew, where the ground a little to one side is still flat. */
  private tripsAt(x: number, z: number, low: number): number {
    for (const turn of [ASKEW, -ASKEW]) { const c = Math.cos(turn), s = Math.sin(turn), { wayX: u, wayZ: v } = this; if (height(this.city, x + (u * c - v * s) * 0.22, z + (u * s + v * c) * 0.22, low + KERB_MOST) < low + KERB_FELT) return TRIPS[1]; }
    return TRIPS[0];
  }
  /** Out of what it runs into; straight into it, it stops. */
  private pushOut(): void {
    for (let push = 0; push < 3; push++) {
      const hit = touch(this.city, this.cars, this.x, this.z, RADIUS, this.y, true, this.people); if (!hit) return;
      const { solid } = hit;
      if (isSign(solid)) {
        const way = Math.sign(this.speed), u = this.wayX * way, v = this.wayZ * way, pace = Math.abs(this.speed);
        if (pace > SIGN_CRASH) {
          // It falls to its own side, and they go past it on the other.
          const side = -v * hit.nx + u * hit.nz > 0 ? -1 : 1; solid.fall(-v * side + u * 0.35, u * side + v * 0.35); this.say('sign', pace); this.crash(way); return;
        }
        if (pace > 0.5) solid.fall(u, v); else solid.fall(-hit.nx, -hit.nz); this.say('sign', pace); continue;
      }
      const sign = Math.sign(this.speed), into = -(this.wayX * hit.nx + this.wayZ * hit.nz) * sign, { nx, nz, depth } = hit;
      if (into * Math.abs(this.speed) > CRASH && into > 0.6) { this.x += nx * depth; this.z += nz * depth; this.crash(sign); this.speed = 0; return; }
      if (into > 0) { if (into > 0.5 && Math.abs(this.speed) > 1.5) this.jolt(0.12); this.speed *= 1 - into; }
      this.x += nx * (depth + 0.001); this.z += nz * (depth + 0.001);
    }
  }
  runInto(mps: number, cars: readonly Near[]): void {
    if (this.down || this.airborne) return;
    if (mps > CRASH) { this.cars = cars; this.crash(Math.sign(this.speed)); }
    else { this.jolt(0.12); this.speed *= 0.45; }
  }
  private crash(sign: number): void {
    this.side = this.turning < 0 ? -1 : 1; this.fall.begin(this.x, this.y, this.z, this.wayX * sign, this.wayZ * sign, this.speed, this.cars); this.speed *= 0.35; this.airborne = false; this.rise = this.cost = this.kerb = this.charge = 0; this.down = true; this.say('fell', 1);
  }
  /** On its side it slides to a stop, and is ridden again once they are back. */
  private lie(seconds: number): void {
    this.speed = towards(this.speed, 0, 6 * seconds); this.slide = this.turning = this.crouch = 0; this.locked = false; this.weight = lerp(this.weight, 0, eased(WEIGHT_RATE, seconds));
    if (this.speed > 0) {
      const dx = this.wayX * this.speed * seconds, dz = this.wayZ * this.speed * seconds, up = height(this.city, this.x + dx + this.wayX * AXLE, this.z + dz + this.wayZ * AXLE, this.y) - this.y;
      if (up < KERB_MOST && this.free(dx, dz) && !touch(this.city, this.cars, this.x + dx, this.z + dz, RADIUS, this.y)) { this.x += dx; this.z += dz; }
    }
    if (this.fall.advance(seconds)) { this.down = false; this.speed = 0; }
    this.settle(seconds); this.spring(seconds, 0);
  }
  private stopAt(strength: number): void { if (Math.abs(this.speed) > 1) this.jolt(0.14 * strength); this.speed = 0; }

  private free(dx: number, dz: number): boolean {
    const { x, z, y, city } = this, l = Math.hypot(dx, dz); if (l === 0) return true; if (leaves(city, x + dx, z + dz, dx, dz)) return false;
    const lx = x + dx + dx / l * AXLE, lz = z + dz + dz / l * AXLE; if (city.height(lx, lz, y + STEP_UP) === -Infinity) return city.height(x, z, y + STEP_UP) === -Infinity;
    return this.depth(lx, lz) <= WADE || this.depth(x, z) > WADE;
  }
  private depth(x: number, z: number): number { return this.city.water(x, z) - height(this.city, x, z, this.y); }
  private feel(from: number): void { const s = Math.sin(this.heading) * AXLE, c = Math.cos(this.heading) * AXLE; this.frontY = height(this.city, this.x - s, this.z - c, from); this.rearY = height(this.city, this.x + s, this.z + c, from); }
  private jolt(high: number): void { this.kneeSpeed += Math.min(high, KERB_MOST) * 9; }

  /** On its wheels, or through the air to them. */
  private settle(seconds: number): void {
    this.feel(this.y); const floor = (this.frontY + this.rearY) / 2; if (!this.airborne && floor < this.y - FALL) { this.airborne = true; this.rise = 0; }
    if (this.airborne) {
      this.rise -= GRAVITY * seconds; this.y += this.rise * seconds;
      if (this.y <= floor) { this.y = floor; if (this.rise <= 0) { this.airborne = false; this.jolt(-this.rise * 0.04); this.say('kerb', Math.min(-this.rise * 0.05, KERB_MOST)); this.rise = 0; } }
    } else this.y = lerp(this.y, floor, eased(SETTLE, seconds));
    const slope = this.airborne ? clamp(this.rise * NOSE_UP, -0.12, 0.2) : clamp((this.frontY - this.rearY) / BASE, -0.6, 0.6); this.pitch = lerp(this.pitch, Math.atan(slope), eased(SETTLE, seconds));
    // A hill, not the kerb under one wheel.
    if (!this.airborne) this.grade = lerp(this.grade, slope, eased(2.5, seconds));
    for (let left = seconds; left > 0; left -= 0.02) { const t = Math.min(left, 0.02); this.kneeSpeed -= (this.knees * KNEE_SPRING + this.kneeSpeed * KNEE_DAMPING) * t; this.knees = clamp(this.knees + this.kneeSpeed * t, 0, KNEE_MOST); }
  }
  /** The wheels' heights; lawns and forest floors are never even. */
  private wheelsNow(): void {
    const up = Math.sin(this.pitch) * AXLE, a = this.x + this.z, b = this.x - this.z, uneven = this.airborne ? 0 : UNEVEN * this.soft / 2;
    this.wheels[0] = this.y + up + (Math.sin(a * 4.1) + Math.sin(b * 5.3)) * uneven; this.wheels[1] = this.y - up + (Math.sin(a * 4.7 + 1.9) + Math.sin(b * 3.9 + 0.8)) * uneven;
  }
  /** What stands on the wheels follows them a moment later, and swings. */
  private spring(seconds: number, pull: number): void {
    if (seconds <= 0) return;
    const { wheels, wheelSpeeds, dips, dipSpeeds } = this, front = wheels[0]!, rear = wheels[1]!; this.wheelsNow();
    const vf = (wheels[0]! - front) / seconds, vr = (wheels[1]! - rear) / seconds, df = vf - wheelSpeeds[0]!, dr = vr - wheelSpeeds[1]!, share = Math.min(1.2 / Math.max(Math.hypot(df, dr), 1e-6), 1); dipSpeeds[0]! += df * share; dipSpeeds[1]! += dr * share; wheelSpeeds[0] = vf; wheelSpeeds[1] = vr;
    const press = this.weight * WEIGHT_DIP - pull * PULL_DIP;
    for (let end = 0; end < 2; end++) {
      let dip = dips[end]!, v = dipSpeeds[end]!; const rest = end ? -press : press;
      for (let left = seconds; left > 0; left -= 0.01) { const t = Math.min(left, 0.01); v -= ((dip - rest) * SPRING + v * DAMPING) * t; dip += v * t; }
      dips[end] = clamp(dip, -SPRING_MOST, SPRING_MOST); dipSpeeds[end] = dips[end] === dip ? v : 0;
    }
  }
}
