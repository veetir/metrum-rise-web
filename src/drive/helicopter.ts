// SPDX-License-Identifier: GPL-3.0-or-later
/** The helicopter as numbers: how it tilts, flies, lands and what stops it. It holds its height and hovers when nothing is asked of it. */
import { isSign, STEP_UP, WALL_REACH, type City, type Near } from './city.ts';
import { clamp, eased, lerp, smoothstep, towards, wrap } from './sums.ts';
import { touch } from './touch.ts';

export const AHEAD = 58, BACK = 18, SIDE = 20, CLIMB = 12, SINK = 19;
/** The machine makes for the wanted speed by this share of the gap a second, pulls no harder than this, m/s², and harder with the stick past a share. */
const EAGERNESS = 0.85, SOFT_PULL = 9.5, HARD_PULL = 14.5, HARD_FROM = 0.6;
/** Flown hard, the nose trades height for speed: down it dives, pulled back at speed it swoops up. */
const DIVE = 0.2, SWOOP = 0.35, MOST_DIVE = 5, MOST_SWOOP = 14, DIVE_OVER = [8, 25] as const, CLIMB_RATE = 2.6;
/** Radians of tilt for one m/s² of pull, and nose down at full speed. */
const PULL_TILT = 0.037, CRUISE_TILT = 0.1, TILT_SWING = 4.8, TILT_DAMPING = 0.85;
const TURN_RATE = 1.9, FAST_TURN_RATE = 0.9, TURN_FOLLOW = 3.6, CARRY = 0.92, BANK = 0.75, MOST_BANK = 0.8, SWAY = 0.011;
/** The rotor's share of full speed on the ground, and where it lifts off; how fast it gets there. */
export const IDLE = 0.72;
const LIFT_OFF = 0.88, RUN_UP = 0.55, RUN_DOWN = 0.16, ROTOR = 41, TAIL = 210;
export const CEILING = 320;
const CEILING_BAND = 45, TOUCH = 0.7, FLARE = 6.5, STEEPEST = 0.28, MOST_RIDGE = 0.25, INTO_CROWNS = 1, CLIFF = 3;
export const OVER_WATER = 1.2;
/** Half the skids' width and length; the circles that touch things; the rotor's height over the skids. */
const SKID = [1.05, 1.5] as const, BODY_REACH = 1.5, ROTOR_REACH = 5.5, ROTOR_UP = 3.2;
export const TREE_REACH = 3.6;
const BOUNCE = 0.3, RAYS = 8, LOW = 4, HIGH = 45, STANDING_FEEL = 0.5, MOVE = 1.5, GRAVITY = 9.81, EDGE = 5, EDGE_BAND = 60, ROOFS = 400;
/** Its wind is gone this high over the ground; the wind's own clock turns over after a whole number of its beats. */
export const WIND = 34;
const WIND_PERIOD = 200 * Math.PI, TURN = Math.PI * 2, NO_CARS: readonly Near[] = [];

/** What the pilot asks for, each from -1 to 1: ahead, to the left, to the right, up. */
export interface Command { ahead: number; turn: number; aside: number; climb: number }
export type Why = '' | 'Too steep to land' | 'Too uneven to land' | "Can't land on water" | "Can't land on trees";

export class Helicopter {
  x = 0; y = 0; z = 0; heading = 0; vx = 0; vy = 0; vz = 0; turning = 0; /** Nose up, and leaning right, radians. */ pitch = 0; bank = 0;
  onGround = true; /** Share of the rotor's full speed; how hard it works; how hard its wind blows. */ rotor = 0; load = 0; blows = 0; running = true;
  /** Of the rotors, radians, and of the wind, seconds. */ spin = 0; tail = 0; clock = 0;
  /** What it stands on or would stand on. */ floor = 0; private roof = Infinity; private lands = true; private why: Why = ''; private slopeP = 0; private slopeB = 0;
  private tiltP = 0; private tiltB = 0; private felt = 0; private time = 0;
  /** What is touched: out of it x, z, how deep, 1 for a tree. */ private readonly met = new Float64Array(4 * 24); private meets = 0;
  private readonly city: City; private readonly tell: (what: 'bump' | 'cut' | 'land' | 'sign', by: number) => void;
  constructor(city: City, tell: (what: 'bump' | 'cut' | 'land' | 'sign', by: number) => void) { this.city = city; this.tell = tell; }

  get over(): number { return Math.max(this.y - this.floor, 0); }
  get speed(): number { return Math.hypot(this.vx, this.vz); }

  /** Sets it down on the ground, its rotor still or already turning. */
  stand(x: number, y: number, z: number, heading: number, turning = false): void {
    this.x = x; this.y = y; this.z = z; this.heading = heading; this.vx = this.vy = this.vz = this.turning = this.tiltP = this.tiltB = 0; this.feel();
    this.y = this.floor; this.onGround = this.running = true; this.rotor = turning ? IDLE : 0; this.load = 0; this.pitch = this.slopeP; this.bank = this.slopeB;
  }
  /** Whether it could stand at a place. */
  fits(x: number, y: number, z: number): boolean {
    const was = [this.x, this.y, this.z] as const; this.x = x; this.y = y; this.z = z; this.feel(); const { floor, lands } = this; this.y = floor + 0.1; this.touches(); const free = lands && Math.abs(floor - y) < 1.5 && !this.meets;
    [this.x, this.y, this.z] = was; this.feel(); return free;
  }
  /** Goes up from a place where it has no room, until it has. */
  findRoom(): void {
    this.touches(); if (!this.meets && this.lands) return;
    this.rotor = 1; this.onGround = false; for (let i = 0; i < 40; i++) { this.y += 1; this.feel(); this.touches(); if (!this.meets && this.y > this.floor + 2) break; }
  }
  /** Why it does not go down any further here. */
  get noLanding(): Why { return this.onGround || this.lands || this.y > this.floor + 0.5 ? '' : this.why; }
  get onRoof(): boolean { return this.onGround && this.y > this.soil(this.x, this.z, this.y) + 1; }

  /** Left standing, its rotor runs down. */
  idle(seconds: number): void { this.runRotor(seconds, 0); this.turnRotors(seconds); }
  advance(seconds: number, c: Command): void {
    this.time += seconds; this.runRotor(seconds, c.climb); this.felt += seconds;
    if (!this.onGround || c.climb > 0.05 || this.felt > STANDING_FEEL) { this.felt = 0; this.feel(); }
    if (this.onGround && c.climb > 0.05 && this.rotor >= LIFT_OFF) { this.onGround = false; this.vy = 0.6; }
    if (this.onGround) { this.vx = this.vy = this.vz = this.turning = 0; this.y = this.floor; this.swing(seconds, this.slopeP, this.slopeB); } else this.fly(seconds, c);
    this.turnRotors(seconds);
  }
  private runRotor(seconds: number, climb: number): void {
    const wanted = !this.running ? 0 : !this.onGround || climb > 0.05 ? 1 : IDLE; this.rotor = towards(this.rotor, wanted, (wanted > this.rotor ? RUN_UP : RUN_DOWN) * seconds);
    this.load = lerp(this.load, this.onGround ? 0 : clamp(0.5 + 0.35 * climb + Math.hypot(this.pitch, this.bank), 0.15, 1), eased(4, seconds));
  }
  private turnRotors(seconds: number): void {
    this.spin = (this.spin + ROTOR * this.rotor * seconds) % TURN; this.tail = (this.tail + TAIL * this.rotor * seconds) % TURN; this.clock = (this.clock + seconds) % WIND_PERIOD;
    this.blows = this.over > WIND ? 0 : clamp((this.rotor - 0.2) / 0.8, 0, 1) ** 2 * lerp(0.25, 1, Math.min(this.load * 2, 1));
  }

  private fly(seconds: number, c: Command): void {
    let nx = -Math.sin(this.heading), nz = -Math.cos(this.heading); const fast = clamp((this.vx * nx + this.vz * nz) / AHEAD, 0, 1);
    this.turning = lerp(this.turning, c.turn * lerp(TURN_RATE, FAST_TURN_RATE, fast), eased(TURN_FOLLOW, seconds)); this.heading = wrap(this.heading + this.turning * seconds);
    // A bend carries most of the speed round with it.
    const by = this.turning * seconds * CARRY, cs = Math.cos(by), sn = Math.sin(by); let fx = this.vx * cs + this.vz * sn, fz = this.vz * cs - this.vx * sn;
    nx = -Math.sin(this.heading); nz = -Math.cos(this.heading); const rx = -nz, rz = nx, ahead = c.ahead * (c.ahead > 0 ? AHEAD : BACK), aside = c.aside * SIDE;
    const px = (this.inside(nx * ahead + rx * aside, this.x) - fx) * EAGERNESS, pz = (this.inside(nz * ahead + rz * aside, this.z) - fz) * EAGERNESS;
    const hard = smoothstep(HARD_FROM, 1, Math.max(Math.abs(c.ahead), Math.abs(c.aside))), most = lerp(SOFT_PULL, HARD_PULL, hard), pull = Math.hypot(px, pz), hold = (pull > most ? most / pull : 1) * PULL_TILT;
    // The machine goes where it tilts: the tilt of a bend and of the cruise pulls nothing, nor does its sway.
    const leanP = -(px * nx + pz * nz) * hold, leanB = (px * rx + pz * rz) * hold, bend = clamp(Math.atan((fx * nx + fz * nz) * -this.turning / GRAVITY) * BANK, -MOST_BANK, MOST_BANK), still = SWAY * (1 - Math.min(Math.hypot(fx, fz) / 6, 1)), t = this.time;
    const swayP = (Math.sin(t * 1.3) + 0.6 * Math.sin(t * 2.9)) * still, swayB = (Math.sin(t * 1.7 + 1) + 0.6 * Math.sin(t * 2.3)) * still;
    this.swing(seconds, leanP - CRUISE_TILT * fast + swayP, leanB + bend + swayB);
    const tiltP = this.pitch + CRUISE_TILT * fast - swayP, tiltB = this.bank - bend - swayB; fx += (nx * -tiltP + rx * tiltB) / PULL_TILT * seconds; fz += (nz * -tiltP + rz * tiltB) / PULL_TILT * seconds; this.vx = fx; this.vz = fz;

    let climb = c.climb * (c.climb > 0 ? CLIMB : SINK); const along = Math.max(fx * nx + fz * nz, 0) * Math.sin(tiltP) * hard;
    if (along < 0) climb -= Math.min(-along * DIVE, MOST_DIVE) * smoothstep(DIVE_OVER[0], DIVE_OVER[1], this.y - this.floor); else climb += Math.min(along * SWOOP, MOST_SWOOP);
    climb = Math.min(climb, (this.floor + CEILING - this.y) / CEILING_BAND * CLIMB);
    const sink = this.softSink(), next = this.aheadFloor(); climb = Math.max(climb, -sink); if (next > this.floor + 0.3) climb = Math.max(climb, (next + 1 - this.y) * 1.2);
    this.vy = Math.max(lerp(this.vy, climb, eased(CLIMB_RATE, seconds)), -sink);
    const moves = Math.max(Math.ceil(Math.hypot(this.vx, this.vy, this.vz) * seconds / MOVE), 1); for (let i = 0; i < moves; i++) this.move(this.vx * seconds / moves, this.vy * seconds / moves, this.vz * seconds / moves);
    if (this.y > this.floor + 0.01) return;
    this.y = this.floor;
    if (c.climb <= 0 && this.lands && this.vy <= 0 && this.speed < 6) { this.tell('land', -this.vy); this.onGround = true; this.vx = this.vz = 0; }
    this.vy = Math.max(this.vy, 0);
  }
  /** The fastest it may sink here and still settle softly. */
  private softSink(): number { const over = this.over; return Math.sqrt(TOUCH ** 2 + 2 * FLARE * over * Math.min(over / 1.5, 1)); }
  /** A wanted speed along one axis, less and less towards the map's edge. */
  private inside(wanted: number, at: number): number { return wanted * clamp((this.city.half - EDGE - at * Math.sign(wanted)) / EDGE_BAND, 0, 1); }

  private move(dx: number, dy: number, dz: number): void {
    const { city } = this, rim = city.half - EDGE, l = Math.hypot(dx, dz); let nx = this.x + dx, nz = this.z + dz;
    if (city.height(nx, nz, Infinity) > this.y + CLIFF && this.deck(nx, nz) === Infinity) { if (l > 0) this.bounce(-dx / l, -dz / l, false); nx = this.x; nz = this.z; }
    this.x = clamp(nx, -rim, rim); this.z = clamp(nz, -rim, rim); this.y = Math.min(this.y + dy, this.roof - ROTOR_UP - 0.4); this.feel(); this.y = Math.max(this.y, this.floor);
    for (let push = 0; push < 3; push++) {
      this.touches(); if (!this.meets) break;
      for (let i = 0; i < this.meets; i++) { const ox = this.met[i * 4]!, oz = this.met[i * 4 + 1]!, deep = this.met[i * 4 + 2]!; this.x += ox * deep; this.z += oz * deep; this.bounce(ox, oz, this.met[i * 4 + 3] === 1); }
    }
  }
  private bounce(ox: number, oz: number, tree: boolean): void {
    const into = -(this.vx * ox + this.vz * oz); if (into <= 0) return;
    this.vx += ox * into * (1 + BOUNCE); this.vz += oz * into * (1 + BOUNCE); const nx = -Math.sin(this.heading), nz = -Math.cos(this.heading), knock = Math.min(into, 12) * 0.12;
    this.tiltP -= (ox * nx + oz * nz) * knock; this.tiltB += (ox * -nz + oz * nx) * knock; this.tell(tree ? 'cut' : 'bump', into);
  }
  private meet(ox: number, oz: number, deep: number, tree: number): void { if (this.meets >= 24) return; const i = this.meets++ * 4; this.met[i] = ox; this.met[i + 1] = oz; this.met[i + 2] = deep; this.met[i + 3] = tree; }
  /** Signs and marker posts fall before it and don't move it. */
  private signs(): void {
    const { x, y, z } = this, stands = this.city.solids(x, z);
    for (let i = stands.length - 1; i >= 0; i--) { const s = stands[i]!; if (!isSign(s) || y > s.y + s.high || Math.hypot(s.x - x, s.z - z) > BODY_REACH + s.reach) continue; if (this.speed > 0.5) s.fall(this.vx, this.vz); else s.fall(s.x - x, s.z - z); this.tell('sign', this.speed); }
  }
  /** What it touches where it is: walls by its rotor and its body, crowns, and what stands on the ground. */
  private touches(): void {
    const { city, x, y, z } = this; this.meets = 0;
    for (let ring = 0; ring < 2; ring++) {
      const up = y + (ring ? 0.7 : ROTOR_UP), reach = ring ? BODY_REACH : ROTOR_REACH; let deepest = 0, ox = 0, oz = 0;
      for (let k = 0; k < RAYS; k++) { const u = Math.cos(TURN * k / RAYS), v = Math.sin(TURN * k / RAYS), deep = (1 - city.clear(x, up, z, x + u * reach, up, z + v * reach)) * reach; if (deep > deepest) { deepest = deep; ox = -u; oz = -v; } }
      if (deepest > 0.02) this.meet(ox, oz, deepest, 0);
    }
    for (const t of city.crowns(x, z, TREE_REACH)) { const dx = x - t.x, dz = z - t.z, gap = Math.hypot(dx, dz); if (y < t.y + t.tall - INTO_CROWNS - 0.4 && gap < TREE_REACH && gap > 0.01) this.meet(dx / gap, dz / gap, Math.min(TREE_REACH - gap, 0.4), 1); }
    if (y - this.floor < LOW) this.signs();
    if (y - this.floor < LOW) { const c = touch(city, NO_CARS, x, z, Math.min(BODY_REACH, WALL_REACH), y); if (c && c.solid.tall <= 0) this.meet(c.nx, c.nz, c.depth, 0); }
  }

  /** Feels for what is under the skids: how high and steep it is, and whether one can stand on it. */
  private feel(): void {
    const { x, z, city } = this, nx = -Math.sin(this.heading), nz = -Math.cos(this.heading), rx = -nz, rz = nx; this.roof = this.deck(x, z);
    if (this.y - this.floor > HIGH) { this.slopeP = this.slopeB = 0; this.lands = false; this.why = ''; this.floor = this.solid(x, z); if (this.y - this.floor > HIGH) return; }
    const end = (i: number, j: number) => this.solid(x + rx * i * SKID[0] + nx * j * SKID[1], z + rz * i * SKID[0] + nz * j * SKID[1]), a = end(-1, 1), b = end(1, 1), c = end(-1, -1), d = end(1, -1);
    this.slopeP = Math.atan((a + b - c - d) / (4 * SKID[1])); this.slopeB = -Math.atan((b + d - a - c) / (4 * SKID[0]));
    const middle = (a + b + c + d) / 4, ridge = this.solid(x, z) - middle, twist = Math.abs(a + d - b - c) / 4, steep = Math.hypot(this.slopeP, this.slopeB) >= STEEPEST;
    this.floor = Math.max(middle, middle + ridge - 0.1); this.lands = !steep && Math.max(ridge, twist) < MOST_RIDGE; this.why = this.lands ? '' : steep ? 'Too steep to land' : 'Too uneven to land';
    if (!this.lands) { this.slopeP = this.slopeB = 0; this.floor = Math.max(a, b, c, d, middle + ridge) + 0.3; }
    const water = city.water(x, z); if (water + OVER_WATER > this.floor && this.floor < water + 0.1) { this.floor = water + OVER_WATER; this.lands = false; this.why = "Can't land on water"; }
    for (const t of city.crowns(x, z, TREE_REACH)) { const top = t.y + t.tall - INTO_CROWNS; if (top > this.floor && this.y > top - 0.4) { this.floor = top; this.lands = false; this.why = "Can't land on trees"; } }
  }
  private soil(x: number, z: number, from: number): number { const y = this.city.height(x, z, from + STEP_UP); return y === -Infinity ? this.city.height(x, z, Infinity) : y; }
  /** The highest thing under it, roofs too. */
  private solid(x: number, z: number): number { const from = this.y + STEP_UP, share = this.city.clear(x, from, z, x, from - ROOFS, z); return Math.max(this.soil(x, z, this.y), share < 1 ? from - share * ROOFS : -Infinity); }
  /** The underside of a bridge or a rock overhead. */
  private deck(x: number, z: number): number { const top = this.city.height(x, z, Infinity); return top > this.y + STEP_UP && this.city.height(x, z, this.y + STEP_UP) > -Infinity ? top - 1 : Infinity; }
  private aheadFloor(): number {
    let highest = -Infinity;
    for (let k = 0; k < 2; k++) { const soon = k ? 0.9 : 0.4, x = this.x + this.vx * soon, z = this.z + this.vz * soon; if (this.deck(x, z) === Infinity) highest = Math.max(highest, this.city.height(x, z, Infinity)); }
    return highest;
  }
  private swing(seconds: number, pitch: number, bank: number): void {
    const swing = TILT_SWING * (this.onGround ? 2 : 1), steps = Math.max(Math.ceil(seconds * 120), 1), dt = seconds / steps;
    for (let i = 0; i < steps; i++) { this.tiltP += ((pitch - this.pitch) * swing * swing - this.tiltP * 2 * TILT_DAMPING * swing) * dt; this.tiltB += ((bank - this.bank) * swing * swing - this.tiltB * 2 * TILT_DAMPING * swing) * dt; this.pitch += this.tiltP * dt; this.bank += this.tiltB * dt; }
  }
}
