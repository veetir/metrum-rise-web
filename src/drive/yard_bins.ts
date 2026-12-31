// SPDX-License-Identifier: GPL-3.0-or-later
/** The garbage bins in the yards around the eye, the only ones there are: what is drawn, driven into and carried to a truck. The simulation says which stand where, a square of ground at a time (garbage_bins.gd). */
import type { Solid } from './city.ts';
import { lerp, lerpTurn, smoothstep } from './sums.ts';
import type { Spot } from './way.ts';

/** Small green, small brown, large and the shed that some stand in. */
export const KIND = { green: 0, brown: 1, big: 2, shed: 3 } as const;
/** Where one lies: its middle on the ground and the way its mouth points. */
export type Fall = readonly [x: number, y: number, z: number, yaw: number];
/** Where a bin is drawn: its turn, its front to +z at 0, how far it is tipped, and how far its lid hangs open. */
export interface Placed { x: number; y: number; z: number; yaw: number; tip: number; lid: number }
interface Told { key: string; place: number; sacks: number; at: Spot; yaw: number; kind: number; tips: number | null; fall: Fall | null; litter: readonly number[] }
interface Motion { from: Placed; slides: boolean; seconds: number }
export interface YardBin extends Solid {
  made: 'bin'; key: string; place: number; kind: number; home: Spot; yaw: number; /** Beside it. */ sacks: number; /** A push from this on tips it, m/s. */ tips: number; fall: Fall | undefined; /** x, y, z, turn and model of each piece. */ litter: readonly number[];
  /** Somebody has it in hand. */ held: boolean; /** The shed it stands in. */ shed: YardBin | undefined; motion: Motion | undefined; /** Knocked over by a car that is not past it yet. */ struck: boolean; pose: Placed; square: number; /** Emptied, which the simulation does later. */ cleanS: number;
}
export const isBin = (s: Solid): s is YardBin => s.made === 'bin';

/** The side of a square, how far bins are drawn and how far sacks are; a square with sacks is asked for again after so long, one at a time. */
const SIDE = 64, AGAIN_S = 3, APART_S = 0.2, RIGHT_S = 1, FALL_S = 0.5, AT_ONCE = 4, CLEAN_S = 30;
export const FAR = 240, SACKS = 130;
/** The solid ones are in squares of this side, each in all that a car's or a walker's circle reaches it from. */
const CELL = 4, REACH = 2;
/** From the middle to the walls, by kind and for those that lie. */
const HALVES = [[0.28, 0.34], [0.28, 0.34], [0.66, 0.37], [1.82, 2.62]] as const, DOWN = [0.30, 0.54] as const, DOWN_BIG = [0.69, 0.59] as const;
/** A shed's own bins stand this near its middle. */
const IN_SHED = 2.6, LID = 1.35, NONE: readonly YardBin[] = [];
const REACHED = Math.ceil(FAR / SIDE), ACROSS = 2 * REACHED + 1, MOST = 4 * ACROSS * ACROSS;
const number = (i: number, j: number) => (i + 4096) * 8192 + j + 4096, near = (v: number, side: number) => Math.floor(v / side);
const HIGH = { small: 0.38, big: 0.41 } as const;
const high = (kind: number): number => (kind === KIND.big ? HIGH.big : HIGH.small);

/** A bin that lies. */
export function lying(fall: Fall, kind: number, out: Placed): Placed {
  const back = kind === KIND.big ? 0.59 : 0.54; out.x = fall[0] - Math.sin(fall[3]) * back; out.y = fall[1] + high(kind); out.z = fall[2] - Math.cos(fall[3]) * back; out.yaw = fall[3]; out.tip = Math.PI / 2; out.lid = LID; return out;
}
const upright = (b: YardBin): Placed => { const { pose: p, home } = b; p.x = home[0]; p.y = home[1]; p.z = home[2]; p.yaw = b.yaw; p.tip = p.lid = 0; return p; };

interface Square { bins: YardBin[]; stale: boolean; /** When it was asked for. */ at: number; asking: boolean; /** Goes up when a bin of it is touched, so that an older answer is not taken. */ round: number }
/** What vehicles and helpers do with them. */
export type Yard = Pick<YardBins, 'at' | 'find' | 'push' | 'clear' | 'hold' | 'empty' | 'open'>;
type Ask = <T>(...question: readonly unknown[]) => Promise<T>;

export class YardBins {
  /** Goes up when what stands there is to be drawn anew. */ round = 0; /** Those that fall right now. */ readonly moving: YardBin[] = [];
  private readonly ask: Ask; private readonly squares = new Map<number, Square>(); private readonly cells = new Map<number, YardBin[]>(); private readonly known = new Map<string, YardBin>(); private readonly over = new Set<YardBin>();
  private clock = 0; private again = 0; private rightAt = 0; private asking = 0; private pushed = -1;
  constructor(ask: Ask) { this.ask = ask; }

  /** What stands about a place. */
  at(x: number, z: number): readonly YardBin[] { return this.cells.get(number(near(x, CELL), near(z, CELL))) ?? NONE; }
  find(key: string, place: number): YardBin | undefined { return this.known.get(name(key, place)); }
  *all(): Generator<YardBin> { for (const s of this.squares.values()) yield* s.bins; }
  /** Something was built, planted or taken away there. */
  changed([x0, z0, x1, z1]: readonly [number, number, number, number]): void { for (const [k, s] of this.squares) { const x = (Math.floor(k / 8192) - 4096) * SIDE, z = (k % 8192 - 4096) * SIDE; if (x < x1 + SIDE && x + SIDE > x0 - SIDE && z < z1 + SIDE && z + SIDE > z0 - SIDE) s.stale = true; } }

  /** One frame with the eye there; nothing is asked for from far above. */
  step(seconds: number, x: number, y: number, z: number, above: number): void {
    this.clock += seconds; for (let i = this.moving.length - 1; i >= 0; i--) this.falls(this.moving[i]!, seconds, i);
    if (above > FAR) return;
    if (this.clock >= this.rightAt) { this.rightAt = this.clock + RIGHT_S; void this.ask<boolean>('right_empty_bins', x, y, z).then(changed => { if (changed) for (const s of this.squares.values()) s.stale = true; }, () => {}); }
    while (this.asking < AT_ONCE && this.askNear(x, z));
    if (this.squares.size > MOST) for (const [k, s] of this.squares) { const i = Math.floor(k / 8192) - 4096, j = k % 8192 - 4096; if (!s.asking && Math.max(Math.abs(i - near(x, SIDE)), Math.abs(j - near(z, SIDE))) > REACHED && !s.bins.some(b => b.held || b.motion)) { for (const b of s.bins) this.drop(b); this.squares.delete(k); } }
  }

  /** The player drives into it: whether it gives way. `nx`, `nz` point out of it. */
  push(b: YardBin, vx: number, vz: number, nx: number, nz: number): boolean {
    const into = vx * nx + vz * nz; if (into >= 0 || !(-into >= b.tips) || b.shed || b.held || b.motion) return false;
    const { square } = b, s = this.squares.get(square)!; b.struck = true; this.over.add(b); s.round++;
    void this.ask<Fall | null>('push_garbage_bin', b.key, b.place, nx * into, nz * into).then(fall => {
      if (!fall || !this.known.has(name(b.key, b.place))) { b.struck = false; this.over.delete(b); return; }
      const slides = !!b.fall; b.motion = { from: { ...(slides ? lying(b.fall!, b.kind, b.pose) : upright(b)) }, slides, seconds: 0 }; this.moving.push(b); this.lift(b); b.fall = fall; this.lay(b); s.round++; s.stale = true; this.pushed = square; this.round++;
    }, () => { b.struck = false; this.over.delete(b); });
    return true;
  }
  /** A car knocks a bin once, until all of it is past: its middle, half its length as a way, and half its width. */
  clear(x: number, z: number, ax: number, az: number, radius: number): void {
    for (const b of this.over) { if (!b.fall || b.motion) continue; const dx = b.fall[0] - x, dz = b.fall[2] - z, l = ax * ax + az * az, t = l ? Math.min(Math.max((dx * ax + dz * az) / l, -1), 1) : 0; if (Math.hypot(dx - ax * t, dz - az * t) > radius + 0.91) { b.struck = false; this.over.delete(b); } }
  }

  /** Somebody takes a bin away from its place, or puts it back upright. */
  hold(key: string, place: number, held: boolean): void {
    void this.ask('hold_garbage_bin', key, place, held).catch(() => {}); const b = this.find(key, place); if (!b || b.held === held) return;
    this.lift(b); b.held = held; this.end(b); this.lay(b); this.touched(b);
  }
  /** Its load is in a truck, with all that lay beside it. */
  empty(key: string, place: number): void { const b = this.find(key, place); if (!b) return; b.sacks = 0; b.litter = []; b.cleanS = this.clock + CLEAN_S; this.lift(b); b.fall = undefined; this.end(b); this.lay(b); this.touched(b); }
  /** Whoever opens a shed draws it. */
  open(key: string, away: boolean): void { const b = this.find(key, 0); if (b && b.held !== away) { this.lift(b); b.held = away; this.lay(b); this.touched(b); } }
  private touched(b: YardBin): void { const s = this.squares.get(b.square); if (s) { s.round++; s.stale = true; } this.round++; }

  private falls(b: YardBin, seconds: number, i: number): void {
    const m = b.motion; if (!m || !b.fall) { b.motion = undefined; this.moving.splice(i, 1); return; }
    m.seconds += seconds; const t = smoothstep(0, FALL_S, m.seconds), { from, slides } = m, p = lying(b.fall, b.kind, b.pose);
    if (t >= 1) { b.motion = undefined; this.moving.splice(i, 1); this.round++; return; }
    p.x = lerp(from.x, p.x, t); p.y = lerp(from.y, p.y, t); p.z = lerp(from.z, p.z, t); p.yaw = lerpTurn(from.yaw, p.yaw, t);
    // Its bottom edge stays on the ground through the quarter turn.
    if (!slides) { p.tip = t * Math.PI / 2; p.lid = LID * t; p.y += high(b.kind) * (Math.sin(t * Math.PI / 2) - t); }
  }
  private end(b: YardBin): void { b.motion = undefined; b.struck = false; this.over.delete(b); }

  /** Asks for the nearest square in reach that is missing or stale, else for the one asked longest ago; whether it did. */
  private askNear(x: number, z: number): boolean {
    const { squares, clock } = this, ci = near(x, SIDE), cj = near(z, SIDE); let best = -1, least = FAR + SIDE, oldest = -1, since = clock - AGAIN_S;
    if (this.pushed >= 0 && !squares.get(this.pushed)?.asking) { best = this.pushed; this.pushed = -1; }
    else for (let i = ci - REACHED; i <= ci + REACHED; i++) for (let j = cj - REACHED; j <= cj + REACHED; j++) {
      const k = number(i, j), s = squares.get(k); if (s?.asking) continue; const far = Math.hypot((i + 0.5) * SIDE - x, (j + 0.5) * SIDE - z);
      if (s && (!s.stale || s.at > clock - APART_S)) { if (far < SACKS && s.at < since) { since = s.at; oldest = k; } continue; }
      if (far < least) { least = far; best = k; }
    }
    if (best < 0 && clock > this.again + APART_S) best = oldest; if (best < 0) return false;
    let s = squares.get(best); if (!s) squares.set(best, s = { bins: [], stale: true, at: 0, asking: false, round: 0 }); const square = s, k = best, { round } = s; square.asking = true; square.at = this.again = clock; this.asking++;
    void this.ask<{ bins: Told[]; whole: boolean }>('get_garbage_bins', (Math.floor(k / 8192) - 4096) * SIDE, (k % 8192 - 4096) * SIDE, SIDE).then(({ bins, whole }) => {
      if (squares.get(k) !== square) return; square.stale = !whole; if (square.round === round) this.replace(square, k, bins); else square.stale = true;
    }, () => {}).finally(() => { square.asking = false; this.asking--; });
    return true;
  }
  private replace(s: Square, square: number, told: readonly Told[]): void {
    let changed = told.length !== s.bins.length, shed: YardBin | undefined; const bins: YardBin[] = [], gone = new Set(s.bins);
    for (const t of told) {
      const id = name(t.key, t.place), [x, y, z] = t.at; let b = this.known.get(id); const clean = b && b.cleanS > this.clock, sacks = clean ? 0 : t.sacks, litter = clean ? [] : t.litter, fall = clean || b?.held ? b!.fall : t.fall ?? undefined;
      if (b) { gone.delete(b); if (b.sacks !== sacks || !same(b.litter, litter) || !same(b.fall, fall) || !same(b.home, t.at) || b.yaw !== t.yaw || b.kind !== t.kind) { changed = true; this.lift(b); } }
      else { changed = true; b = { made: 'bin', key: t.key, place: t.place, kind: t.kind, home: t.at, yaw: t.yaw, x, y, z, reach: 0, points: new Float32Array(8), tall: 0, sacks: 0, tips: Infinity, fall: undefined, litter: [], held: false, shed: undefined, motion: undefined, struck: false, pose: { x, y, z, yaw: 0, tip: 0, lid: 0 }, square, cleanS: 0 }; this.known.set(id, b); }
      b.kind = t.kind; b.home = t.at; b.yaw = t.yaw; b.sacks = sacks; b.litter = litter; b.fall = fall; b.tips = t.tips ?? Infinity; b.square = square; bins.push(b);
      // A shed comes before its bins.
      if (t.kind === KIND.shed) { shed = b; b.shed = undefined; } else { if (shed && (shed.key !== t.key || Math.hypot(x - shed.home[0], z - shed.home[2]) > IN_SHED)) shed = undefined; b.shed = shed; }
      this.lay(b);
    }
    for (const b of gone) { changed = true; this.drop(b); } s.bins = bins; if (changed) this.round++;
  }
  private drop(b: YardBin): void { this.lift(b); b.motion = undefined; this.over.delete(b); this.known.delete(name(b.key, b.place)); }

  /** Among the solid ones, where it stands or lies now. */
  private lay(b: YardBin): void {
    this.lift(b); if (b.fall) lying(b.fall, b.kind, b.pose); else upright(b);
    const [x, y, z, yaw] = b.fall ?? [...b.home, b.yaw] as const, [w, l] = b.fall ? b.kind === KIND.big ? DOWN_BIG : DOWN : HALVES[b.kind]!, s = Math.sin(yaw), c = Math.cos(yaw), p = b.points!; b.x = x; b.y = y; b.z = z; b.reach = Math.hypot(w, l);
    for (let i = 0; i < 4; i++) { const u = i === 0 || i === 3 ? -w : w, v = i < 2 ? -l : l; p[i * 2] = x + c * u + s * v; p[i * 2 + 1] = z - s * u + c * v; }
    if (!b.held) this.cellsOf(b, k => { const list = this.cells.get(k); if (list) list.push(b); else this.cells.set(k, [b]); });
  }
  private lift(b: YardBin): void { this.cellsOf(b, k => { const list = this.cells.get(k), i = list?.indexOf(b) ?? -1; if (i >= 0) { list!.splice(i, 1); if (!list!.length) this.cells.delete(k); } }); }
  private cellsOf({ x, z, reach }: YardBin, each: (k: number) => void): void { const r = reach + REACH; for (let i = near(x - r, CELL); i <= near(x + r, CELL); i++) for (let j = near(z - r, CELL); j <= near(z + r, CELL); j++) each(number(i, j)); }
}
const name = (key: string, place: number): string => `${key} ${place}`;
export const same = (a: readonly number[] | undefined, b: readonly number[] | undefined): boolean => a === b || (!!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]));
