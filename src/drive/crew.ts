// SPDX-License-Identifier: GPL-3.0-or-later
/** What the crews of the working vehicles share: how someone of them stands, the way they go along, and the rear that they carry things in by. */
import type { City } from './city.ts';
import type { KeepOff } from './foot_way.ts';
import { lerp, smoothstep } from './sums.ts';
import { touch } from './touch.ts';
import { footing } from './walker.ts';
import type { Seat } from './seat.ts';
import type { Spot } from './way.ts';

/** How someone is seen: upright on their legs, or at a share of a clip. */
export class Pose {
  on = false; x = 0; y = 0; z = 0; /** 0 looks along -z and grows to the left. */ heading = 0; /** Nose up, radians. */ tilt = 0; phase = 0; walking = 0; running = 0;
  /** How far the hands hold something, and what as: `push`, `pull` or `carry`. */ grip = 0; held = 'push'; /** How far the back is bent, radians. */ bow = 0; gone = 0; clip = ''; share = 0;
}
/** What moves on a vehicle while its crew works, 0 to 1 or radians: rear doors, whether its stretcher is out, the door beside the driver and the driver's own, whether the driver is out, the tailgate and the lifter. */
export class Parts { rear = 0; empty = false; side = 0; driver = 0; away = false; gate = 0; lift = 0; }

/** Where legs go over from walking to running, m/s, and the least of a stride. */
const WALK = 1.8, RUN_FROM = 2, RUN_FULL = 3.6, SLOW = 0.32;
/** Moves the legs of someone who goes at a pace; strides are a cycle's metres. */
export function stride(p: Pose, pace: number, seconds: number, walk: number, run: number): void {
  p.walking = Math.min(pace / WALK, 1); p.running = smoothstep(RUN_FROM, RUN_FULL, pace); p.phase = (p.phase + pace * seconds / lerp(walk * Math.max(p.walking, SLOW), run, p.running)) % 1;
}
export const headingOf = (dx: number, dz: number): number => Math.atan2(-dx, -dz);

/** Someone in a seat of a vehicle there, or on the way in or out of it. */
export function seated(p: Pose, { at, door, share }: Seat, on: { x: number; y: number; z: number; heading: number }, pitch: number): void {
  const c = Math.cos(on.heading), s = Math.sin(on.heading); p.x = on.x + at.x * c + at.z * s; p.y = on.y + at.y - at.z * Math.sin(pitch) * share; p.z = on.z - at.x * s + at.z * c; p.heading = on.heading + at.turn; p.tilt = pitch * share; p.clip = door.clip; p.share = share; p.grip = 0;
}

/** Points one after the other, and how far along they are. */
export class Line {
  points: Spot[] = []; private readonly far: number[] = []; /** The place last asked for. */ x = 0; z = 0;
  lay(points: Spot[]): void { this.points = points; this.far.length = 0; this.far.push(0); for (let i = 1; i < points.length; i++) this.far.push(this.far[i - 1]! + Math.max(Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![2] - points[i - 1]![2]), 0.001)); }
  get long(): number { return this.far.at(-1) ?? 0; }
  /** The place so far along, straight on past either end. */
  at(far: number): this {
    const { points: p, far: f } = this; let i = 1; while (i < p.length - 1 && f[i]! < far) i++;
    const s = (far - f[i - 1]!) / (f[i]! - f[i - 1]!), a = p[i - 1]!, b = p[i]!; this.x = a[0] + (b[0] - a[0]) * s; this.z = a[2] + (b[2] - a[2]) * s; return this;
  }
  /** Which way it leads there. */
  heading(far: number): number { const { x, z } = this.at(Math.max(far - 0.6, 0)); this.at(far + 1); return headingOf(this.x - x, this.z - z); }
}

/** Measures of a vehicle's rear in its own frame, its nose to -z: the floor's height and edge, where what is carried rests, how near its middle those who hold it stand inside, how far they bend there, how far behind the way on foot begins, corners to go round, and the ground nobody walks on. */
export interface Hold { deck: number; lip: number; middle: readonly [number, number]; reach: number; bow: number; out: number; corner: readonly [number, number]; nose: readonly [number, number]; rect: KeepOff['rect'] }
export const AMBULANCE: Hold = { deck: 0.62, lip: 3, middle: [0.12, 1.05], reach: 1.15, bow: 0.62, out: 6.4, corner: [2.3, 5.6], nose: [2.1, -4], rect: [-1.5, -3.2, 1.5, 4] };
export interface Standing { x: number; y: number; z: number; heading: number; pitch: number }
/** Half the room needed on the way out. */
const ROOM = 0.45;

/** The rear of a vehicle as it stands. */
export class Rear {
  readonly of: Hold; readonly on: Standing; private readonly c: number; private readonly s: number;
  constructor(of: Hold, { x, y, z, heading, pitch }: Standing) { this.of = of; this.on = { x, y, z, heading, pitch }; this.c = Math.cos(heading); this.s = Math.sin(heading); }
  /** A place right and back of its middle, on the ground it stands on. */
  world(u: number, v: number): Spot { const { on, c, s } = this; return [on.x + u * c + v * s, on.y - v * Math.sin(on.pitch), on.z - u * s + v * c]; }
  right(x: number, z: number): number { return (x - this.on.x) * this.c - (z - this.on.z) * this.s; }
  back(x: number, z: number): number { return (x - this.on.x) * this.s + (z - this.on.z) * this.c; }
  /** How far behind its middle a place is, over its floor or in line with it; Infinity beside it. */
  behind(x: number, z: number): number { const v = this.back(x, z); return Math.abs(this.right(x, z)) < 1.1 && v > -1.6 && v < 7 ? v : Infinity; }
  floor(x: number, z: number): number { return this.on.y - this.back(x, z) * Math.sin(this.on.pitch); }
  get keepOff(): KeepOff { const { x, z, heading } = this.on; return { x, z, heading, rect: this.of.rect }; }
  get door(): Spot { return this.world(this.of.middle[0], this.of.out); }
  /** From the resting place to where the way on foot begins. */
  wayOut(): Spot[] { const { middle: [u, v], lip } = this.of; return [this.world(u, v), this.world(u, lip), this.door]; }
  /** Whether nothing that stands is in the way right behind it. */
  open(city: City): boolean {
    const [, a, b] = this.wayOut() as [Spot, Spot, Spot], steps = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / (ROOM * 0.6)), cars = city.cars(b[0], b[2], 12).filter(c => Math.hypot(c.vx, c.vz) < 0.1);
    for (let i = 1; i <= steps; i++) { const x = lerp(a[0], b[0], i / steps), z = lerp(a[2], b[2], i / steps); if (touch(city, cars, x, z, ROOM, a[1])) return false; }
    return true;
  }
  inDoorway(x: number, z: number): boolean { return this.behind(x, z) < this.of.lip + 2.2; }
  /** How high over the ground its floor holds someone, and how far they bend there. */
  stepUp(v: number): number { const { deck, lip } = this.of; return deck * (1 - smoothstep(lip, lip + 0.5, v)); }
  bow(v: number): number { const { bow, lip } = this.of; return bow * (1 - smoothstep(lip + 0.35, lip + 1, v)); }
  /** Corners between a place and the one behind it that keep clear of its sides. */
  round([x, , z]: Spot): Spot[] {
    const { corner, nose } = this.of, u = this.right(x, z), v = this.back(x, z), side = u < 0 ? -1 : 1, out: Spot[] = []; if (v > corner[1]) return out;
    if (v < nose[1] && Math.abs(u) < nose[0]) out.push(this.world(nose[0] * side, nose[1])); out.push(this.world(corner[0] * side, corner[1])); return out;
  }
}
/** The ground, or a vehicle's floor-line, under someone on their way. */
export function floorAt(city: City, rear: Rear | undefined, x: number, z: number, near: number): number { return rear && rear.behind(x, z) < rear.of.lip + 0.4 ? rear.floor(x, z) : footing(city, x, z, near); }
