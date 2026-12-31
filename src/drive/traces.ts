// SPDX-License-Identifier: GPL-3.0-or-later
/** What driving leaves on the ground: rubber on roads, grooves in sand and gravel, and the clean damp way of a street sweeper. */
import type { DrivenCar } from './car.ts';
import type { City } from './city.ts';
import { lerp, smoothstep } from './sums.ts';
import type { Tools } from './tools.ts';

/** Numbers of a mark's piece: from x, y, z and when it was laid; to x, y, z and its width; how strong it starts and ends, how its ends slant; the way rolled before it, and what it is. */
export const PIECE = 16, PIECES = 8192;
export const RUBBER = 0, SAND = 1, GRAVEL = 2;
/** A piece's length, and one that is no wheel's way but a jump, metres; pieces that turn more than this against each other are not joined; the way rolled starts over here. */
const STEP = 0.25, JUMP = 5, JOINT = 1, WRAP = 850;
/** Widths of the marks, how dark rubber gets, and how deep a wheel that rolls presses gravel. */
const WIDE = [0.22, 0.32, 0.32] as const, DARK = 0.8, ROLLED = 0.35;

/** A ring of flat pieces behind wheels: a new one takes the place of the oldest. */
export class Marks {
  readonly rows = new Float32Array(PIECE * PIECES); /** Pieces there are, and the first and last that changed since they were drawn. */ count = 0; low = PIECES; high = -1; /** When the last was laid. */ laid = -Infinity;
  private next = 0; private readonly from: Float64Array; private readonly last: Int32Array; private readonly way: Float64Array; private readonly was: Float64Array;
  constructor(wheels: number) { this.from = new Float64Array(wheels * 3).fill(NaN); this.last = new Int32Array(wheels).fill(-1); this.way = new Float64Array(wheels); this.was = new Float64Array(wheels); }

  /** Goes on with a wheel's mark; a strength of 0 lifts the wheel. */
  lay(wheel: number, x: number, y: number, z: number, width: number, strength: number, kind: number, now: number): void {
    const { from, rows, last } = this, f = wheel * 3; if (strength <= 0) { this.lift(wheel); return; }
    let dx = x - from[f]!, dz = z - from[f + 2]!, long = Math.hypot(dx, y - from[f + 1]!, dz); if (long < STEP) return;
    if (long > JUMP) { this.lift(wheel); long = NaN; }
    if (!Number.isNaN(long)) {
      const at = this.next, i = at * PIECE; rows[i] = from[f]!; rows[i + 1] = from[f + 1]!; rows[i + 2] = from[f + 2]!; rows[i + 3] = now; rows[i + 4] = x; rows[i + 5] = y; rows[i + 6] = z; rows[i + 7] = width;
      rows[i + 8] = this.was[wheel]!; rows[i + 9] = strength; rows[i + 10] = this.join(wheel, dx, dz); rows[i + 11] = 0; rows[i + 12] = this.way[wheel]!; rows[i + 13] = kind;
      this.was[wheel] = strength; this.way[wheel] = (this.way[wheel]! + long) % WRAP; last[wheel] = at; this.touch(at); this.next = (at + 1) % PIECES; this.count = Math.max(this.count, at + 1); this.laid = now;
    }
    from[f] = x; from[f + 1] = y; from[f + 2] = z;
  }
  /** In a bend two pieces meet along one line: slants the end of the last one and tells the slant of the next one's start, as metres ahead for a metre to the right. */
  private join(wheel: number, dx: number, dz: number): number {
    const last = this.last[wheel]!, i = last * PIECE, { rows } = this; if (last < 0 || last === this.next) return 0;
    const ax = rows[i + 4]! - rows[i]!, az = rows[i + 6]! - rows[i + 2]!, bend = Math.atan2(ax * dz - az * dx, ax * dx + az * dz); if (Math.abs(bend) > JOINT) return 0;
    const slant = Math.tan(bend / 2); rows[i + 11] = -slant; this.touch(last); return slant;
  }
  /** Lifts a wheel; its mark runs out in its last piece. */
  lift(wheel: number): void { const last = this.last[wheel]!; if (last >= 0) { this.rows[last * PIECE + 9] = 0; this.touch(last); } this.from[wheel * 3] = NaN; this.last[wheel] = -1; this.was[wheel] = 0; }
  private touch(i: number): void { this.low = Math.min(this.low, i); this.high = Math.max(this.high, i); }
}

/** A tile of swept ground, metres and cells a side; tiles a side of the square that is drawn; how far that reaches. */
const TILE = 32; export const CELLS = 128, SIDE = 8, REACH = (SIDE / 2 - 1) * TILE;
const CELL = TILE / CELLS, SIZE = CELLS * CELLS * 2;
/** The brushes: to the side and ahead of the middle, how far they reach, and the most between two places they touch, metres. */
const BRUSH = [0.475, 1.846, 0.55] as const, STROKE = 0.2;
/** Swept ground gets dirty from here on, s, and is so after twice as long; the water dries over the other. */
export const FADES = 1400, DRIES = 75;

/** Where a sweeper was, NaN for nowhere. */
export interface Was { x: number; z: number }
/** When each quarter metre of ground was swept, the first time since it was dirty and the last; 0 is never. */
export class Swept {
  /** The tiles round a place as the graphics card has them, each in the layer that its own numbers name, and the layers that changed. */
  readonly near = new Float32Array(SIZE * SIDE * SIDE); readonly changed = new Set<number>(); x = 0; z = 0;
  private readonly tiles = new Map<number, Float32Array>(); private readonly held = new Float64Array(SIDE * SIDE).fill(NaN); private middle = NaN; /** The player's. */ private readonly own: Was = { x: NaN, z: NaN };
  get any(): boolean { return this.tiles.size > 0; }
  /** The square follows who looks. */
  centre(x: number, z: number): void {
    this.x = x; this.z = z; if (!this.any) return;
    const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE), middle = nameOf(tx, tz); if (middle === this.middle) return; this.middle = middle;
    for (let j = tz - SIDE / 2; j < tz + SIDE / 2; j++) for (let i = tx - SIDE / 2; i < tx + SIDE / 2; i++) {
      const slot = slotOf(i, j), key = nameOf(i, j), had = this.held[slot]!; if (had === key) continue; this.held[slot] = key;
      const tile = this.tiles.get(key); if (tile) this.near.set(tile, slot * SIZE); else if (this.tiles.has(had)) this.near.fill(0, slot * SIZE, (slot + 1) * SIZE); else continue; this.changed.add(slot);
    }
  }
  /** Whether a place is clean. */
  clean(x: number, z: number, now: number): boolean {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL), at = this.tiles.get(nameOf(i >> 7, j >> 7))?.[((j & 127) * CELLS + (i & 127)) * 2 + 1] ?? 0; return at > 0 && now - at < FADES;
  }
  /** Both brushes go on to a place; gives the share of the ground under them that was dirty. */
  sweep(x: number, z: number, heading: number, now: number, was = this.own): number {
    const far = Math.hypot(x - was.x, z - was.z), joined = far <= JUMP; if (joined && far === 0) return 0;
    const steps = joined ? Math.max(Math.ceil(far / STROKE), 1) : 1, fx = joined ? was.x : x, fz = joined ? was.z : z, s = Math.sin(heading), c = Math.cos(heading); let fresh = 0;
    for (let k = 1; k <= steps; k++) for (let side = -1; side <= 1; side += 2) fresh += this.brush(lerp(fx, x, k / steps) - s * BRUSH[1] + c * BRUSH[0] * side, lerp(fz, z, k / steps) - c * BRUSH[1] - s * BRUSH[0] * side, now);
    was.x = x; was.z = z; return Math.min(fresh * CELL * CELL / Math.max(far * 4 * BRUSH[2] * 0.8, 0.02) || 0, 1);
  }
  lift(): void { this.own.x = this.own.z = NaN; }
  private tile(key: number): Float32Array { let tile = this.tiles.get(key); if (!tile) { this.tiles.set(key, tile = new Float32Array(SIZE)); if (Number.isNaN(this.middle)) this.centre(this.x, this.z); } return tile; }
  private brush(x: number, z: number, now: number): number {
    const mx = x / CELL - 0.5, mz = z / CELL - 0.5, reach = BRUSH[2] / CELL; let fresh = 0, key = NaN, tile!: Float32Array;
    for (let j = Math.ceil(mz - reach); j <= mz + reach; j++) for (let i = Math.ceil(mx - reach); i <= mx + reach; i++) {
      if ((i - mx) ** 2 + (j - mz) ** 2 > reach * reach) continue;
      const tx = i >> 7, tz = j >> 7, on = nameOf(tx, tz), cell = ((j & 127) * CELLS + (i & 127)) * 2; if (on !== key) { key = on; tile = this.tile(key); }
      const had = tile[cell + 1]!; if (had <= 0 || now - had > FADES) { fresh++; tile[cell] = now; } tile[cell + 1] = now;
      const slot = slotOf(tx, tz); if (this.held[slot] === key) { this.near[slot * SIZE + cell] = tile[cell]!; this.near[slot * SIZE + cell + 1] = now; this.changed.add(slot); }
    }
    return fresh;
  }
}
/** One number for a tile. */
const nameOf = (i: number, j: number): number => (i + 4096) * 8192 + j + 4096;
const slotOf = (i: number, j: number): number => (j & SIDE - 1) * SIDE + (i & SIDE - 1);

export class Traces {
  /** The rear wheels' rubber, then the grooves of all four. */ readonly marks = new Marks(6); readonly swept = new Swept(); private readonly city: City;
  constructor(city: City) { this.city = city; }
  /** The vehicle has moved; gives how much dirt a sweeper's brushes meet, 0 to 1. */
  follow(car: DrivenCar, tools: Tools, now: number): number {
    const { marks } = this, rubber = car.ground === 'road' && !car.gravel ? car.skid : 0, soft = car.offWheels ? 0 : car.gravel ? GRAVEL : car.ground === 'beach' ? SAND : 0;
    for (let w = 0; w < 2; w++) if (rubber > 0) this.wheel(w, w, -car.rear, car, WIDE[RUBBER], rubber * DARK, RUBBER, now); else marks.lift(w);
    if (!soft) for (let w = 2; w < 6; w++) marks.lift(w);
    else if (Math.abs(car.speed) >= 0.2) {
      // The front wheels' grooves show only where the rear ones do not roll over them.
      const long = car.rear + car.front, aside = Math.sin(car.slip), beside = Math.abs(long * (aside + car.turning * long * 0.5 / Math.max(Math.abs(car.speed), 2))), pressed = soft === GRAVEL ? lerp(ROLLED, 1, car.skid) : 1;
      for (let w = 0; w < 4; w++) this.wheel(w + 2, w % 2, w < 2 ? -car.rear : car.front, car, WIDE[soft] * (1 + 1.3 * Math.abs(aside)), pressed * (w < 2 ? 1 : smoothstep(0.16, 0.32, beside)), soft, now);
    }
    if (!tools.sweeping) { this.swept.lift(); return 0; }
    return this.swept.sweep(car.x, car.z, car.heading, now);
  }
  /** Nobody drives any more. */
  lift(): void { for (let w = 0; w < 6; w++) this.marks.lift(w); this.swept.lift(); }
  private wheel(mark: number, side: number, ahead: number, car: DrivenCar, width: number, strength: number, kind: number, now: number): void {
    const s = Math.sin(car.heading), c = Math.cos(car.heading), right = (side - 0.5) * car.track, x = car.x - s * ahead + c * right, z = car.z - c * ahead - s * right, y = this.city.height(x, z, car.y + 1);
    // Each wheel by the ground it is on, and none under water.
    if (kind !== RUBBER && this.city.ground(x, z, y + 1) !== (kind === GRAVEL ? 'gravel' : 'beach')) { this.marks.lift(mark); return; }
    const water = kind === RUBBER ? -Infinity : this.city.water(x, z); this.marks.lay(mark, x, y, z, width, strength * (water > -Infinity ? smoothstep(0, 0.04, y - water) : 1), kind, now);
  }
}
