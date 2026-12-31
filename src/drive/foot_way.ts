// SPDX-License-Identifier: GPL-3.0-or-later
/** A way for someone on foot over open ground: never through a wall, hedge, fence, tree, deep water or what stands there, nor up a steep step. Searched a little at a time. */
import { height, type City, type Near } from './city.ts';
import { touch } from './touch.ts';
import type { Spot } from './way.ts';

const STEP = 0.7, SHOULDER = 0.36, WADE = 0.25, /** A higher step between two squares is a wall. */ CLIMB = 0.55, ARRIVED = 0.75, LEVEL = 1.2;
/** The search is given up at a way this much longer than straight, and some metres more; milliseconds of it in one frame. */
const DETOUR = 2, SPENDS = 1.5;
/** Squares each way from the start that have a number. */
const SPAN = 1024;
/** Ground that nobody walks on: right and back in the frame of what stands there, its nose to -z, from and to. */
export interface KeepOff { x: number; z: number; heading: number; rect: readonly [u0: number, v0: number, u1: number, v1: number] }

export class FootWay {
  done = false; /** From the start to the goal; empty when there is no way. */ points: Spot[] = []; readonly start: Spot;
  private readonly city: City; private readonly things: readonly Near[]; private readonly goals: readonly Spot[]; private readonly off: readonly KeepOff[]; private readonly most: number;
  /** Squares to look at next, by the length of the way through them in half squares. */ private readonly open: number[][] = []; private at = 0;
  private readonly far = new Map<number, number>(); private readonly from = new Map<number, number>(); private readonly y = new Map<number, number>(); /** Infinity where nobody can stand. */ private readonly floors = new Map<number, number>(); private readonly closed = new Set<number>();
  private raw: Spot[] = []; private next = 1; private jump = 1;

  /** `things`: the cars around, of which only those that stand are in the way. */
  constructor(city: City, things: readonly Near[], start: Spot, goals: readonly Spot[], off: readonly KeepOff[], detour: number) {
    this.city = city; this.things = things.filter(c => Math.hypot(c.vx, c.vz) < 0.1).map(c => ({ ...c, points: c.points?.slice() })); this.start = start; this.off = off;
    // Nobody can stand on some of them.
    this.goals = goals.filter(g => !off.some(o => within(o, g[0], g[2]))); if (!this.goals.length) { this.most = 0; this.done = true; return; }
    this.most = this.guess(start[0], start[2]) * DETOUR + detour; const k = SPAN * SPAN * 2 + SPAN; this.far.set(k, 0); this.y.set(k, start[1]); this.push(k, this.guess(start[0], start[2]));
  }
  /** Goes on for a while; whether it is done. */
  search(ms = SPENDS): boolean {
    const until = performance.now() + ms;
    while (!this.done && performance.now() < until) if (!this.raw.length) this.look(); else this.straighten();
    return this.done;
  }
  private guess(x: number, z: number): number { let least = Infinity; for (const g of this.goals) least = Math.min(least, Math.hypot(g[0] - x, g[2] - z)); return least; }
  private push(k: number, whole: number): void { const slot = Math.max(Math.floor(whole / (STEP / 2)), this.at); while (this.open.length <= slot) this.open.push([]); this.open[slot]!.push(k); }
  private spot(k: number): Spot { return [this.start[0] + ((k % (2 * SPAN)) - SPAN) * STEP, this.y.get(k)!, this.start[2] + (Math.floor(k / (2 * SPAN)) - SPAN) * STEP]; }

  private look(): void {
    const { open, far, floors, closed, city } = this; while (this.at < open.length && !open[this.at]!.length) this.at++;
    if (this.at >= open.length || this.at * STEP / 2 > this.most) { this.done = true; return; }
    const k = open[this.at]!.pop()!; if (closed.has(k)) return; closed.add(k); const [x, y, z] = this.spot(k);
    for (const g of this.goals) if (Math.hypot(g[0] - x, g[2] - z) < ARRIVED && Math.abs(g[1] - y) < LEVEL) { this.trace(k, [g[0], y, g[2]]); return; }
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const n = k + i + j * 2 * SPAN, column = k % (2 * SPAN) + i; if ((!i && !j) || column < 0 || column >= 2 * SPAN || closed.has(n)) continue;
      const long = far.get(k)! + STEP * (i && j ? Math.SQRT2 : 1); if (long >= (far.get(n) ?? Infinity)) continue;
      const nx = x + i * STEP, nz = z + j * STEP; let floor = floors.get(n);
      if (floor === undefined) { floor = height(city, nx, nz, y); if (!this.stands(nx, floor, nz)) floor = Infinity; floors.set(n, floor); }
      if (Math.abs(floor - y) > CLIMB) continue;
      // Between two squares a wall's end may stand.
      if (!this.stands(x + i * STEP / 2, (y + floor) / 2, z + j * STEP / 2)) continue;
      far.set(n, long); this.from.set(n, k); this.y.set(n, floor); this.push(n, long + this.guess(nx, nz));
    }
  }
  private trace(k: number, goal: Spot): void { const { raw } = this; raw.push(goal); for (let at = this.from.get(k); at !== undefined; k = at, at = this.from.get(k)) raw.push(this.spot(k)); raw.push(this.start); raw.reverse(); this.points.push(this.start); }
  /** From the last corner straight on to a square further on, when one can walk that line; else to a nearer one, down to the next. */
  private straighten(): void {
    const { raw, points } = this; if (this.next >= raw.length - 1) { points.push(raw.at(-1)!); this.done = true; return; }
    const far = Math.min(this.next + this.jump, raw.length - 1);
    if (this.walks(points.at(-1)!, raw[far]!)) { this.next = far; this.jump *= 2; } else if (this.jump > 1) this.jump = far - this.next >> 1 || 1; else { points.push(raw[this.next]!); this.next++; }
  }
  private walks(a: Spot, b: Spot): boolean {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / (STEP * 0.6)); let y = a[1];
    for (let i = 1; i <= steps; i++) { const x = a[0] + (b[0] - a[0]) * i / steps, z = a[2] + (b[2] - a[2]) * i / steps, floor = height(this.city, x, z, y); if (Math.abs(floor - y) > CLIMB || !this.stands(x, floor, z)) return false; y = floor; }
    return true;
  }
  private stands(x: number, y: number, z: number): boolean { for (const o of this.off) if (within(o, x, z)) return false; return !touch(this.city, this.things, x, z, SHOULDER, y) && this.city.water(x, z) <= y + WADE; }
}
export function within({ x, z, heading, rect }: KeepOff, px: number, pz: number): boolean {
  const c = Math.cos(heading), s = Math.sin(heading), dx = px - x, dz = pz - z, u = dx * c - dz * s, v = dx * s + dz * c; return u > rect[0] && u < rect[2] && v > rect[1] && v < rect[3];
}
