// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Signs over buildings with a trouble that lasts, for now only garbage left beside the bins: one over each building
 * where there is room on the screen, else one for a street with the number of its buildings, and further out one for
 * several streets. Which buildings comes from the simulation.
 */
import type { Sim } from '../sim/sim.ts';
import { HANDHELD } from './handheld.ts';

/** A building gets its sign once garbage has lain there so many days. */
const MIN_DAYS = 2;
const FLOATS = 6, ASK_S = 1, GROUP_S = 0.2, FADE_S = 0.3;
/** Pixels: a sign's side and the height of its number. A finger needs more. */
export const SIZE = HANDHELD ? 42 : 32; const NUMBER = HANDHELD ? 17 : 14, LINE = 1.5;
const INK = '#15191b', YELLOW = [255, 206, 5] as const;
/** How near each other two signs may stand, in signs; those already apart come nearer and those already joined go further before that changes. */
const APART = 1.25, STREETS_APART = 2, SLACK = 1.25;
/** Metres over the roof, and the least and most a click on a group shows round it. */
const OVER_ROOF = 1, LEAST = 45, MOST = 600;
/** The light falls to so much from this height of the sun to that, in degrees. */
const NIGHT = 0.72, DUSK = 4, DARK = -6;

interface Spot { readonly x: number; readonly y: number; readonly z: number }
interface Building extends Spot { readonly key: string }
interface Street extends Spot { readonly id: number; readonly days: number; readonly buildings: readonly Building[] }
export interface Sign { x: number; y: number; z: number; goal: Spot; count: number; /** How far its buildings reach from its middle. */ reach: number; alpha: number; stays: boolean; /** On the screen, its foot in pixels, and how far off. */ sx: number; sy: number; depth: number }

const middle = (all: readonly Spot[]): Spot => { let x = 0, y = 0, z = 0; for (const b of all) { x += b.x / all.length; y += b.y / all.length; z += b.z / all.length; } return { x, y, z }; };
const plate = Math.round(NUMBER * 1.5);

/** Which signs there are and where. */
export class Signs {
  readonly all = new Map<string | number, Sign>(); /** Those before the eye, the nearest last. */ readonly seen: Sign[] = [];
  private streets: readonly Street[] = []; /** The streets that show their buildings. */ private split = new Set<number>(); /** Which street's sign each of the others shares. */ private joined = new Map<number, number>();
  private view: ArrayLike<number> = []; private wide = 1; private high = 1; private readonly at = { x: 0, y: 0, depth: 0 };

  /** The camera's projection times its view, sixteen numbers, and the size of the screen. */
  look(view: ArrayLike<number>, wide: number, high: number): void { this.view = view; this.wide = wide; this.high = high; }
  /** Into `at`; false behind the eye. */
  private project({ x, y, z }: Spot): boolean {
    const m = this.view, w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!; if (w <= 0) return false;
    this.at.x = (1 + (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w) / 2 * this.wide; this.at.y = (1 - (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w) / 2 * this.high; this.at.depth = w; return true;
  }
  private inView(): boolean { const { x, y } = this.at, by = SIZE * 3; return x >= -by && y >= -by && x < this.wide + by && y < this.high + by; }

  /** Takes the buildings as `get_building_signs` gives them. */
  set(rows: readonly number[]): void {
    const streets = new Map<number, { id: number; days: number; buildings: Building[] }>();
    for (let i = 0; i < rows.length; i += FLOATS) {
      const id = rows[i + 4]!, x = rows[i]!, y = rows[i + 1]! + OVER_ROOF, z = rows[i + 2]!; let s = streets.get(id); if (!s) streets.set(id, s = { id, days: 0, buildings: [] });
      s.buildings.push({ x, y, z, key: `${x},${y},${z}` }); s.days = Math.max(s.days, rows[i + 3]!);
    }
    // The first of neighbours that share a sign: the longest waiting.
    this.streets = [...streets.values()].map(s => ({ ...s, ...middle(s.buildings) })).sort((a, b) => b.days - a.days || a.id - b.id);
  }

  /** Which signs there are, seen from here. */
  group(): void {
    for (const s of this.all.values()) s.stays = false;
    const split = new Set<number>(), joined = new Map<number, number>(), side = SIZE * STREETS_APART * SLACK;
    /** The streets with a sign for all, by square of the screen. */
    const squares = new Map<string, { id: number; x: number; y: number; buildings: Building[] }[]>(), firsts: { id: number; x: number; y: number; buildings: Building[] }[] = [];
    for (const street of this.streets) {
      if (street.buildings.length > 1 && this.hasRoom(street)) { split.add(street.id); for (const b of street.buildings) this.put(b.key, [b]); continue; }
      if (!this.project(street) || !this.inView()) continue;
      const { x, y } = this.at, i = Math.floor(x / side), j = Math.floor(y / side); let near = Infinity, first;
      for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const other of squares.get(`${a},${b}`) ?? []) {
        const far = Math.hypot(other.x - x, other.y - y), room = this.joined.get(street.id) === other.id ? side : SIZE * STREETS_APART; if (far < room && far < near) { near = far; first = other; }
      }
      if (!first) { first = { id: street.id, x, y, buildings: [] }; firsts.push(first); const square = squares.get(`${i},${j}`); if (square) square.push(first); else squares.set(`${i},${j}`, [first]); }
      joined.set(street.id, first.id); first.buildings.push(...street.buildings);
    }
    for (const { id, buildings } of firsts) this.put(id, buildings);
    this.split = split; this.joined = joined;
  }
  /** Whether no two of a street's signs would stand on each other. */
  private hasRoom(street: Street): boolean {
    const room = SIZE * (this.split.has(street.id) ? 1 : APART), places: number[] = []; let seen = false;
    for (const b of street.buildings) {
      // One beside or behind the eye is out of sight, and near.
      if (!this.project(b)) continue;
      const { x, y } = this.at; seen ||= this.inView();
      for (let i = 0; i < places.length; i += 2) if (Math.abs(places[i]! - x) < room && Math.abs(places[i + 1]! - y) < room) return false;
      places.push(x, y);
    }
    return seen;
  }
  /** A single building's sign is known by its place, a group's by its first street. */
  private put(key: string | number, of: readonly Building[]): void {
    const goal = of.length === 1 ? of[0]! : middle(of); if (of.length === 1) key = of[0]!.key;
    let s = this.all.get(key); if (!s) this.all.set(key, s = { x: goal.x, y: goal.y, z: goal.z, goal, count: 1, reach: 0, alpha: 0, stays: true, sx: 0, sy: 0, depth: 0 });
    s.goal = goal; s.count = of.length; s.stays = true; s.reach = 0; for (const b of of) s.reach = Math.max(s.reach, Math.hypot(b.x - goal.x, b.y - goal.y, b.z - goal.z));
  }

  /** Fades and moves them, and finds them on the screen. True when any but the camera changed something. */
  step(seconds: number): boolean {
    let moves = false; const k = 1 - Math.exp(-seconds / (FADE_S * 0.4)); this.seen.length = 0;
    for (const [key, s] of this.all) {
      const { goal } = s, alpha = s.stays ? Math.min(s.alpha + seconds / FADE_S, 1) : Math.max(s.alpha - seconds / FADE_S, 0); if (alpha !== s.alpha) { s.alpha = alpha; moves = true; }
      if (s.x !== goal.x || s.y !== goal.y || s.z !== goal.z) { moves = true; s.x += (goal.x - s.x) * k; s.y += (goal.y - s.y) * k; s.z += (goal.z - s.z) * k; if (Math.hypot(s.x - goal.x, s.y - goal.y, s.z - goal.z) < 0.1) { s.x = goal.x; s.y = goal.y; s.z = goal.z; } }
      if (!alpha && !s.stays) { this.all.delete(key); continue; }
      if (this.project(s)) { s.sx = this.at.x; s.sy = this.at.y - (s.count > 1 ? plate : 0); s.depth = this.at.depth; this.seen.push(s); }
    }
    this.seen.sort(farFirst); return moves;
  }
  /** The nearest sign at a point of the screen, in pixels. */
  under(x: number, y: number): Sign | undefined { for (let i = this.seen.length - 1; i >= 0; i--) { const s = this.seen[i]!; if (s.stays && Math.abs(x - s.sx) <= SIZE / 2 && y >= s.sy - SIZE && y <= s.sy + (s.count > 1 ? plate : 0)) return s; } return undefined; }
}
const farFirst = (a: Sign, b: Sign) => b.depth - a.depth;

/** Draws them over the city and under every window. */
export class SignBoard {
  private readonly signs = new Signs(); private readonly canvas = document.createElement('canvas'); private readonly pen = this.canvas.getContext('2d')!; private readonly icon = new Image();
  /** The symbol in the light of now, with its shade. */ private readonly symbol = document.createElement('canvas'); private yellow = ''; private light = 1; private lit = NaN; private fine = 0;
  private since = Infinity; private grouped = 0; private asking = false; private readonly was = new Float64Array(16); private drawn = 0;
  private readonly sim: Pick<Sim, 'ask'>;
  /** What a click does: opens a building's card, or goes to a group. */ private readonly open: (x: number, z: number) => void; private readonly go: (x: number, z: number, around: number) => void;
  constructor(sim: Pick<Sim, 'ask'>, picture: HTMLElement, open: (x: number, z: number) => void, go: (x: number, z: number, around: number) => void) {
    this.sim = sim; this.open = open; this.go = go; this.icon.src = '/ui/icons/bin_overfull.svg'; this.canvas.style.pointerEvents = 'none'; this.canvas.style.display = 'none'; picture.after(this.canvas);
  }
  /** Whether a click at a point of the screen, in pixels, would do something. */
  over(x: number, y: number): boolean { return this.drawn > 0 && this.signs.under(x, y) !== undefined; }
  click(x: number, y: number): boolean {
    const s = this.drawn > 0 ? this.signs.under(x, y) : undefined; if (!s) return false;
    if (s.count === 1) this.open(s.goal.x, s.goal.z); else this.go(s.goal.x, s.goal.z, Math.min(Math.max(s.reach, LEAST), MOST)); return true;
  }

  private ask(): void { this.since = 0; this.asking = true; this.sim.ask<number[]>('get_building_signs', MIN_DAYS).then(rows => this.signs.set(rows)).catch((e: unknown) => console.error(e)).finally(() => { this.asking = false; }); }
  /** Once a frame. `view`: the camera's projection times its view; `sun`: its height in degrees. */
  follow(shown: boolean, seconds: number, view: ArrayLike<number>, sun: number): void {
    if (!shown) { if (this.drawn) { this.canvas.style.display = 'none'; this.drawn = 0; } this.since = Infinity; return; }
    if ((this.since += seconds) >= ASK_S && !this.asking) this.ask();
    const { signs, was, canvas } = this, wide = innerWidth, high = innerHeight; signs.look(view, wide, high);
    if ((this.grouped += seconds) >= GROUP_S) { this.grouped = 0; signs.group(); }
    let moves = signs.step(seconds) || signs.seen.length !== this.drawn; for (let i = 0; i < 16; i++) if (was[i] !== view[i]) { was[i] = view[i]!; moves = true; }
    const fine = Math.min(devicePixelRatio, 3), t = Math.min(Math.max((sun - DARK) / (DUSK - DARK), 0), 1); this.light = Math.round((NIGHT + (1 - NIGHT) * t * t * (3 - 2 * t)) * 50) / 50;
    if (canvas.width !== Math.round(wide * fine) || canvas.height !== Math.round(high * fine)) { canvas.width = Math.round(wide * fine); canvas.height = Math.round(high * fine); moves = true; }
    if ((this.light !== this.lit || fine !== this.fine) && this.icon.complete && this.icon.naturalWidth) { this.paint(fine); moves = true; }
    if (moves) this.draw(fine);
  }
  private paint(fine: number): void {
    this.lit = this.light; this.fine = fine; this.yellow = `rgb(${YELLOW.map(c => c * this.light).join()})`; const { symbol, icon } = this, edge = 4, side = SIZE + edge * 2, p = symbol.getContext('2d')!; symbol.width = symbol.height = Math.round(side * fine); p.scale(fine, fine);
    p.drawImage(icon, edge, edge, SIZE, SIZE); p.globalCompositeOperation = 'source-atop'; p.fillStyle = `rgba(0,0,0,${1 - this.light})`; p.fillRect(0, 0, side, side);
    const own = document.createElement('canvas'); own.width = own.height = symbol.width; const o = own.getContext('2d')!; o.drawImage(symbol, 0, 0);
    p.fillStyle = '#000'; p.fillRect(0, 0, side, side); const dark = document.createElement('canvas'); dark.width = dark.height = symbol.width; dark.getContext('2d')!.drawImage(symbol, 0, 0);
    p.globalCompositeOperation = 'source-over'; p.clearRect(0, 0, side, side); p.globalAlpha = 0.16; for (const grow of [0, LINE]) p.drawImage(dark, -grow, LINE - grow, side + grow * 2, side + grow * 2);
    p.globalAlpha = 1; p.drawImage(own, 0, 0, side, side);
  }
  private draw(fine: number): void {
    const { pen, canvas, signs: { seen }, symbol } = this, edge = 4;
    if (seen.length && !this.drawn) canvas.style.display = ''; else if (!seen.length && this.drawn) canvas.style.display = 'none'; this.drawn = seen.length; if (!seen.length) return;
    pen.setTransform(fine, 0, 0, fine, 0, 0); pen.clearRect(0, 0, canvas.width, canvas.height); pen.font = `700 ${NUMBER}px Menu, sans-serif`; pen.textAlign = 'center'; pen.textBaseline = 'alphabetic'; pen.lineWidth = LINE;
    for (const { sx, sy, alpha, count } of seen) {
      const x = Math.round((sx - SIZE / 2) * fine) / fine, y = Math.round((sy - SIZE) * fine) / fine; pen.globalAlpha = alpha; pen.drawImage(symbol, x - edge, y - edge, SIZE + edge * 2, SIZE + edge * 2); if (count === 1) continue;
      const text = String(count), wide = Math.ceil(pen.measureText(text).width + plate * 0.6), left = Math.round((x + SIZE / 2 - wide / 2) * fine) / fine, top = y + SIZE;
      pen.beginPath(); pen.roundRect(left + LINE / 2, top + LINE / 2, wide - LINE, plate - LINE, 4 - LINE / 2); pen.fillStyle = this.yellow; pen.fill(); pen.strokeStyle = INK; pen.stroke();
      pen.fillStyle = INK; pen.fillText(text, left + wide / 2, top + plate / 2 + NUMBER * 0.36);
    }
  }
}
