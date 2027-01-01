// SPDX-License-Identifier: GPL-3.0-or-later
/** Fills the border of `city.ts` from the simulation's city as the page has it. The only file here that knows of roads, buildings, plants and traffic. */
import { MODELS, THINGS, toLocal, toWorld, type Building, type Model } from '../buildings/site.ts';
import type { SimCity } from '../play/simcity.ts';
import { VERTEX, ZONE } from '../roads/corners.ts';
import type { Mesh } from '../sim/pieces.ts';
import { MOST, PARKED } from '../life/moving.ts';
import { LOW, NUMBERS, read, SQUARE, squareAt, squaresIn, TREES } from '../world/plants.ts';
import { WATER } from '../world/types.ts';
import type { World } from '../world/world.ts';
import type { Yard } from './yard_bins.ts';
import { Block } from './block.ts';
import { WALL_REACH, type City, type Ground, type Near, type Player, type Solid } from './city.ts';
import { shapeOf, type Triangles } from './model.ts';

const BIOMES: readonly Ground[] = ['mesic_forest', 'herb_rich_forest', 'dry_heath_forest', 'rocky_forest', 'spruce_mire', 'pine_mire', 'open_mire', 'lakeshore', 'meadow', 'esker', 'clearcut', 'water', 'lawn', 'kept_lawn', 'beach'];
/** What the triangles of a surface are, by number. */
const ON: readonly Ground[] = ['road', 'gravel', 'yard', 'verge'], ROAD = 0, GRAVEL = 1, YARD = 2, VERGE = 3;
/** A square is cut into cells of this size, `ACROSS` a side. */
const CELL = 4, ACROSS = SQUARE / CELL, TRIANGLE = 10;
/** Paving is as high as the ground it lies on, give or take this much. */
const LAID = 0.05;
/** Walls stop a bumper this high over the yard: a canopy or a low step is open. */
const BUMPER = 0.6;
const TRUNK = 0.22, ROCK = 0.5, LOWEST = 0.35, STUMP = 0.24, STEM = 0.12, HEDGE_HALF = 0.45, FALLEN = [[4.7, 0.14], [3.5, 0.15], [2.5, 0.11]] as const;
const FIRST = { hedge: TREES.length + LOW.indexOf('hedge_0'), rock: TREES.length + LOW.indexOf('rock_0'), stump: TREES.length + LOW.indexOf('stump_0'), trunk: TREES.length + LOW.indexOf('trunk_0') };
/** Buildings and squares this far from the player are read ahead of need, and those further than `FORGET` are forgotten. */
const AHEAD = 160, FORGET = 400;
/** Metres over the water beside it from which sand is dry. */
const DRY = 0.25;
/** Metres that ground was moved for a road or a yard from which on it is a bank. */
const GRADED = 0.05;
/** How far over the edge of its square a thing may reach. */
const AROUND = 7;

type Box = readonly [number, number, number, number];
interface Square { x: number; z: number; tops: Float32Array[]; walls: Float32Array[]; /** Upright concrete: from x, z to x, z, its foot and its top. */ faces: Float32Array; solids: Solid[][]; woods: Solid[]; /** Something here has changed since. */ stale: boolean; /** Model files that had come, when some that are needed had not; else -1. */ lacks: number }
/** Cars as they are drawn: lists by id, and the ids that count. */
export interface Drawn { ids: Uint16Array; count: number; kind: Uint8Array; at: Float32Array; heading: Float32Array; speed: Float32Array; there: Float32Array }
export interface Measures { long: number; wide: number; high: number }

const meets = (a: Box, b: Box) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
/** A face of concrete is a wall from this height, metres. */
const TALL = 1.2, concrete = (zone: number) => Math.abs(zone - ZONE.concrete) < 0.5;
/** The triangles of a surface by the squares they reach into. */
const sorted = new WeakMap<Mesh, Map<number, number[]>>();
export function trianglesIn(own: Mesh, square: number): readonly number[] {
  let lists = sorted.get(own);
  if (!lists) {
    const { vertices: v, index } = own;
    sorted.set(own, lists = new Map());
    for (let k = 0; k < index.length; k += 3) {
      const a = index[k]! * VERTEX, b = index[k + 1]! * VERTEX, c = index[k + 2]! * VERTEX, ax = v[a]!, az = v[a + 2]!, bx = v[b]!, bz = v[b + 2]!, cx = v[c]!, cz = v[c + 2]!;
      // What stands upright carries nobody, but tall concrete is a wall.
      if (Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) < 1e-5 && !(concrete(v[a + 10]!) && Math.max(v[a + 1]!, v[b + 1]!, v[c + 1]!) - Math.min(v[a + 1]!, v[b + 1]!, v[c + 1]!) > TALL)) continue;
      const i1 = Math.floor(Math.max(ax, bx, cx) / SQUARE), j1 = Math.floor(Math.max(az, bz, cz) / SQUARE);
      for (let i = Math.floor(Math.min(ax, bx, cx) / SQUARE); i <= i1; i++) for (let j = Math.floor(Math.min(az, bz, cz) / SQUARE); j <= j1; j++) { const key = squareAt((i + 0.5) * SQUARE, (j + 0.5) * SQUARE), list = lists.get(key); if (list) list.push(k); else lists.set(key, [k]); }
    }
  }
  return lists.get(square) ?? [];
}
const on = (zone: number, road: boolean) => (zone === ZONE.lawn ? road ? VERGE : YARD : zone === ZONE.gravel ? GRAVEL : ROAD);
const NONE = new Float32Array(0), cells = <T>(make: () => T) => Array.from({ length: ACROSS * ACROSS }, make);

export class Town implements City {
  readonly half: number; readonly bins: Yard;
  private readonly world: World; private readonly town: SimCity; private readonly told: (players: readonly Player[]) => void; private readonly drawn: Drawn; private readonly makes: readonly Measures[];
  private readonly squares = new Map<number, Square>(); private last: Square | undefined;
  /** Buildings with the walls that their parts have at the bumper, or their files that are still coming. */
  private readonly files = new Map<string, Triangles | 'coming'>(); private readonly cuts = new Map<string, Float32Array>();
  private readonly near: Near[] = []; private readonly pool: Near[] = []; private readonly found: Solid[] = [];
  /** Buildings around the player, and the shapes of their parts by file. */
  private readonly close: Building[] = []; private readonly blocks = new Map<string, Block>();
  /** Model files that have come. */ private came = 0; private y = 0; private on = 0;

  /** Hears of every change too. */ moved: (area: Box) => void = () => {};

  /** `told` hears where the player is, for the traffic. */
  constructor(world: World, town: SimCity, told: (players: readonly Player[]) => void, drawn: Drawn, makes: readonly Measures[], bins: Yard) {
    this.bins = bins; this.world = world; this.half = world.half; this.town = town; this.told = told; this.drawn = drawn; this.makes = makes;
    // What was read serves until `ready` comes to read it anew.
    town.touched = area => { for (const s of this.squares.values()) if (meets([area[0] - AROUND, area[1] - AROUND, area[2] + AROUND, area[3] + AROUND], [s.x, s.z, s.x + SQUARE, s.z + SQUARE])) s.stale = true; this.moved(area); };
  }

  height(x: number, z: number, below: number): number { this.find(x, z, below); return this.y; }
  ground(x: number, z: number, below: number): Ground { this.find(x, z, below); return this.on >= 0 ? ON[this.on]! : this.world.gradedAt(x, z) && Math.abs(this.world.ground(x, z) - this.world.land(x, z)) > GRADED ? 'verge' : this.biome(x, z); }
  /** Sand that is dry: some way over the water beside it. */
  sand(x: number, z: number): boolean { const { world } = this; return this.ground(x, z, Infinity) === 'beach' && world.ground(x, z) >= Math.max(world.water[this.sample(x, z)]!, world.header.lake) + DRY; }
  water(x: number, z: number): number {
    const { world } = this, k = this.sample(x, z), level = Math.max(world.water[k]!, world.header.lake);
    return level > world.ground(x, z) + 0.02 ? level : -Infinity;
  }
  walls(x: number, z: number): Float32Array { const s = this.square(x, z); return s.walls[cell(s, x, z)]!; }
  solids(x: number, z: number): readonly Solid[] { const s = this.square(x, z); return s.solids[cell(s, x, z)]!; }
  trees(x: number, z: number): number { return this.square(x, z).woods.length; }
  wash(x: number, z: number, reach: number): Building | undefined {
    let found: Building | undefined;
    for (const b of this.town.buildings) { if (b.type !== 'autopesu' || this.town.sites.has(b.uid)) continue; const [u, v] = toLocal(b, x, z), far = Math.hypot(u - 4, v + 6.4); if (far < reach) { reach = far; found = b; } }
    return found;
  }
  crowns(x: number, z: number, reach: number): readonly Solid[] {
    const { found } = this, last = (v: number) => Math.floor((v + reach) / SQUARE); found.length = 0;
    for (let i = Math.floor((x - reach) / SQUARE); i <= last(x); i++) for (let j = Math.floor((z - reach) / SQUARE); j <= last(z); j++) for (const t of this.square((i + 0.5) * SQUARE, (j + 0.5) * SQUARE).woods) if ((t.x - x) ** 2 + (t.z - z) ** 2 < reach * reach) found.push(t);
    return found;
  }
  here(players: readonly Player[]): void { this.told(players); }
  clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
    let least = 1;
    for (const b of this.close) {
      const { wide, deep, parts } = MODELS[b.type]!, far = Math.hypot(wide, deep) / 2 + 5; if (Math.min(ax, bx) > b.x + far || Math.max(ax, bx) < b.x - far || Math.min(az, bz) > b.z + far || Math.max(az, bz) < b.z - far) continue;
      const g = Math.cos(b.yaw), h = Math.sin(b.yaw), px = (ax - b.x) * g - (az - b.z) * h, pz = (ax - b.x) * h + (az - b.z) * g, qx = (bx - b.x) * g - (bz - b.z) * h, qz = (bx - b.x) * h + (bz - b.z) * g;
      for (const part of parts) {
        const block = this.blocks.get((part.lods[1] ?? part.lods[0]!).file); if (!block) continue;
        const c = Math.cos(part.turn), s = Math.sin(part.turn), ox = part.at[0]!, oy = part.at[1]!, oz = part.at[2]!, u = px - ox, v = pz - oz, m = qx - ox, n = qz - oz;
        least = block.meet(u * c - v * s, ay - b.level - oy, u * s + v * c, m * c - n * s, by - b.level - oy, m * s + n * c, least);
      }
    }
    for (const { x, z, faces } of this.squares.values()) if (Math.min(ax, bx) <= x + SQUARE && Math.max(ax, bx) >= x && Math.min(az, bz) <= z + SQUARE && Math.max(az, bz) >= z) least = first(faces, ax, ay, az, bx, by, bz, least);
    return least;
  }

  cars(x: number, z: number, reach: number): readonly Near[] {
    const { near, drawn: { ids, count, at: p, heading, speed, kind, there }, town } = this; near.length = 0;
    for (let n = 0; n < count; n++) {
      const id = ids[n]!; if (there[id]! < 0.5 || (p[id * 3]! - x) ** 2 + (p[id * 3 + 2]! - z) ** 2 > reach * reach) continue;
      this.car(id, p[id * 3]!, p[id * 3 + 1]!, p[id * 3 + 2]!, heading[id]!, speed[id]!, kind[id]!);
    }
    let id = MOST; for (const lot of town.parked.values()) for (let k = 0; k < lot.length; k += PARKED, id++) if ((lot[k]! - x) ** 2 + (lot[k + 2]! - z) ** 2 < reach * reach) this.car(id, lot[k]!, lot[k + 1]!, lot[k + 2]!, lot[k + 3]!, 0, lot[k + 5]!, lot, k);
    return near;
  }
  private car(id: number, x: number, y: number, z: number, h: number, speed: number, kind: number, lot?: Float32Array, row = 0): void {
    const { near, pool } = this, make = this.makes[kind]; if (!make) return;
    const c = pool[near.length] ??= { id: 0, made: 'metal', x: 0, z: 0, y: 0, reach: 0, points: new Float32Array(8), tall: 0, heading: 0, vx: 0, vz: 0, long: 0, wide: 0, high: 0 }, { long, wide, high } = make, s = Math.sin(h), k = Math.cos(h), a = long / 2, b = wide / 2, q = c.points!;
    c.id = id; c.lot = lot; c.row = row; c.x = x; c.y = y; c.z = z; c.reach = Math.hypot(a, b); c.heading = h + Math.PI; c.vx = s * speed; c.vz = k * speed; c.long = long; c.wide = wide; c.high = high;
    for (let i = 0; i < 4; i++) { const u = i === 0 || i === 3 ? -a : a, v = i < 2 ? -b : b; q[i * 2] = x + s * u + k * v; q[i * 2 + 1] = z + k * u - s * v; }
    near.push(c);
  }

  road(x: number, z: number, reach: number) {
    let best = reach, found: { x: number; z: number; dx: number; dz: number; wide: number; kerbed: boolean } | undefined;
    for (const { road, box, mesh: { vertices: v, index } } of this.town.floors.values()) {
      if (!road || x < box[0] - best || x > box[2] + best || z < box[1] - best || z > box[3] + best) continue;
      for (let k = 0; k < index.length; k += 3) {
        // Only the carriageway knows its own half width; across it runs lane 6, along it lane 7.
        const a = index[k]! * VERTEX, half = v[a + 9]!; if (!half || half > 100) continue;
        const b = index[k + 1]! * VERTEX, c = index[k + 2]! * VERTEX, ax = v[a]!, az = v[a + 2]!, ux = v[b]! - ax, uz = v[b + 2]! - az, wx = v[c]! - ax, wz = v[c + 2]! - az, d = ux * wz - uz * wx; if (Math.abs(d) < 1e-5) continue;
        const [px, pz] = onto(x, z, ax, az, ax + ux, az + uz, ax + wx, az + wz), off = Math.hypot(px - x, pz - z); if (off >= best) continue;
        const lane = (n: number) => { const p = v[b + n]! - v[a + n]!, q = v[c + n]! - v[a + n]!; return [(p * wz - q * uz) / d, (q * ux - p * wx) / d] as const; }, [gx, gz] = lane(6), [sx, sz] = lane(7), long = Math.hypot(sx, sz), steep = gx * gx + gz * gz; if (!long || !steep) continue;
        const across = v[a + 6]! + gx * (px - ax) + gz * (pz - az); best = off; found = { x: px - gx / steep * across, z: pz - gz / steep * across, dx: sx / long, dz: sz / long, wide: half * 2, kerbed: Math.abs(v[a + 11]! - 3) > 0.5 };
      }
    }
    return found;
  }

  /** Reads one square a call, the nearest first, and asks for the walls of buildings that come close. */
  ready(x: number, z: number): void {
    this.close.length = 0;
    for (const b of this.town.buildings) if (Math.abs(b.x - x) < AHEAD && Math.abs(b.z - z) < AHEAD && !this.town.sites.has(b.uid)) { this.walled(b, MODELS[b.type]!); this.close.push(b); }
    for (let ring = 0; ring <= 2; ring++) for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
      const u = x + i * SQUARE, v = z + j * SQUARE, had = this.squares.get(squareAt(u, v)); if (had && !had.stale && (had.lacks < 0 || had.lacks === this.came)) continue;
      this.squares.set(squareAt(u, v), this.build(Math.floor(u / SQUARE) * SQUARE, Math.floor(v / SQUARE) * SQUARE)); this.last = undefined; return;
    }
    if (this.squares.size > 400) for (const [key, s] of this.squares) if (Math.abs(s.x - x) > FORGET || Math.abs(s.z - z) > FORGET) this.squares.delete(key);
  }

  /** The highest surface under a height, and what it is; -1 for the ground itself. */
  private find(x: number, z: number, below: number): void {
    const s = this.square(x, z), t = s.tops[cell(s, x, z)]!, soil = this.world.ground(x, z), top = this.world.top(x, z); let y = -Infinity, on = -1;
    for (let i = 0; i < t.length; i += TRIANGLE) {
      const ax = t[i]!, az = t[i + 2]!, ux = t[i + 3]! - ax, uz = t[i + 5]! - az, vx = t[i + 6]! - ax, vz = t[i + 8]! - az, px = x - ax, pz = z - az, d = ux * vz - uz * vx;
      const a = (px * vz - pz * vx) / d, b = (ux * pz - uz * px) / d; if (!(a >= -1e-4 && b >= -1e-4 && a + b <= 1.0001)) continue;
      const ay = t[i + 1]!, up = ay + a * (t[i + 4]! - ay) + b * (t[i + 7]! - ay); if (up <= below && up > y) { y = up; on = t[i + 9]!; }
    }
    if (on >= 0 ? soil <= below && soil > y + LAID : top <= below) { y = on >= 0 ? soil : top; on = -1; }
    this.y = y; this.on = on;
  }
  private sample(x: number, z: number): number { const { cell: c, samples: n } = this.world.header, at = (v: number) => Math.min(Math.max(Math.round((v + this.half) / c), 0), n - 1); return at(z) * n + at(x); }
  private biome(x: number, z: number): Ground { const type = this.world.biome[this.sample(x, z)]! & 15; return type === WATER || this.world.rock.over(x, z) <= 0 ? BIOMES[type] ?? 'meadow' : 'rocky_forest'; }

  private square(x: number, z: number): Square {
    const l = this.last; if (l && x >= l.x && x < l.x + SQUARE && z >= l.z && z < l.z + SQUARE) return l;
    const key = squareAt(x, z); let s = this.squares.get(key);
    if (!s) this.squares.set(key, s = this.build(Math.floor(x / SQUARE) * SQUARE, Math.floor(z / SQUARE) * SQUARE));
    return this.last = s;
  }
  private build(x: number, z: number): Square {
    const tops = cells<number[]>(() => []), walls = cells<number[]>(() => []), solids = cells<Solid[]>(() => []), faces: number[] = [], box: Box = [x, z, x + SQUARE, z + SQUARE];
    const into = <T>(lists: T[], x0: number, z0: number, x1: number, z1: number, by: number, put: (list: T) => void) => {
      const low = (v: number, from: number) => Math.max(Math.floor((v - by - from) / CELL), 0), high = (v: number, from: number) => Math.min(Math.floor((v + by - from) / CELL), ACROSS - 1);
      for (let j = low(z0, z); j <= high(z1, z); j++) for (let i = low(x0, x); i <= high(x1, x); i++) put(lists[j * ACROSS + i]!);
    };
    for (const { mesh, box: b, road } of this.town.floors.values()) {
      if (!meets(b, box)) continue;
      const { vertices: v, index } = mesh;
      for (const k of trianglesIn(mesh, squareAt(x + 1, z + 1))) {
        const a = index[k]! * VERTEX, b = index[k + 1]! * VERTEX, c = index[k + 2]! * VERTEX, ax = v[a]!, az = v[a + 2]!, bx = v[b]!, bz = v[b + 2]!, cx = v[c]!, cz = v[c + 2]!, kind = on(v[a + 10]!, road);
        // Upright concrete: a retaining wall, or the side of a tunnel. Both triangles of a face say the same.
        if (concrete(v[a + 10]!) && Math.abs(v[a + 4]!) < 0.01) {
          const low = Math.min(v[a + 1]!, v[b + 1]!, v[c + 1]!), high = Math.max(v[a + 1]!, v[b + 1]!, v[c + 1]!), [px, pz, qx, qz] = Math.hypot(bx - ax, bz - az) > Math.hypot(cx - ax, cz - az) ? [ax, az, bx, bz] : [ax, az, cx, cz];
          if (high - low > TALL && Math.hypot(qx - px, qz - pz) > 0.01) { faces.push(px, pz, qx, qz, low, high); into(walls, Math.min(px, qx), Math.min(pz, qz), Math.max(px, qx), Math.max(pz, qz), WALL_REACH, list => list.push(px, pz, qx, qz, low)); }
          continue;
        }
        into(tops, Math.min(ax, bx, cx), Math.min(az, bz, cz), Math.max(ax, bx, cx), Math.max(az, bz, cz), 0.01, list => list.push(ax, v[a + 1]!, az, bx, v[b + 1]!, bz, cx, v[c + 1]!, cz, kind));
      }
    }
    let waits = false; const woods: Solid[] = [];
    const stand = (b: Building, model: Model, y: number, stretch = 1) => {
      const lines = this.walled(b, model, stretch); if (!lines) { waits = true; return; }
      for (let i = 0; i < lines.length; i += 4) { const ax = lines[i]!, az = lines[i + 1]!, bx = lines[i + 2]!, bz = lines[i + 3]!; into(walls, Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), WALL_REACH, list => list.push(ax, az, bx, bz, y)); }
    };
    for (const b of this.town.buildings) { if (this.town.sites.has(b.uid)) continue; const m = MODELS[b.type]!, far = Math.hypot(m.wide, m.deep) / 2 + 5; if (meets([b.x - far, b.z - far, b.x + far, b.z + far], box)) stand(b, m, this.world.ground(b.x, b.z)); }
    for (const { site: { x: sx, y, z: sz, yaw }, box: [u, v, wide, deep] } of this.town.sites.walls(x + SQUARE / 2, z + SQUARE / 2, SQUARE)) {
      const c = Math.cos(yaw), s = Math.sin(yaw), corner = (i: number, j: number) => { const a = u! + i * wide!, b = v! + j * deep!; return [sx + a * c + b * s, sz - a * s + b * c]; }, [px, pz] = corner(0, 0) as [number, number];
      const solid: Solid = { made: 'metal', x: px, z: pz, y, reach: Math.hypot(wide!, deep!), points: new Float32Array([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)].flat()), tall: 0 };
      into(solids, px, pz, px, pz, solid.reach + WALL_REACH, list => list.push(solid));
    }
    for (const b of this.town.props) {
      if (b.x < x - AROUND || b.x > x + SQUARE + AROUND || b.z < z - AROUND || b.z > z + SQUARE + AROUND || b.type.startsWith('punaherukka')) continue;
      // A garden's apple trees are stems; all else is as it looks.
      if (b.type.startsWith('omenapuu')) { const solid: Solid = { made: 'wood', x: b.x, z: b.z, y: b.level, reach: STEM, points: undefined, tall: 0 }; into(solids, b.x, b.z, b.x, b.z, STEM + WALL_REACH, list => list.push(solid)); continue; }
      const m = THINGS[b.type]; if (m) stand(b, m, b.level, Math.abs(b.stretch));
    }
    this.town.posts.within([x - WALL_REACH, z - WALL_REACH, x + SQUARE + WALL_REACH, z + SQUARE + WALL_REACH], s => into(solids, s.x, s.z, s.x, s.z, s.reach + WALL_REACH, list => list.push(s)), this.gone);
    const around: [number, number, number, number] = [x - AROUND, z - AROUND, x + SQUARE + AROUND, z + SQUARE + AROUND], { stands } = this.town;
    for (const key of squaresIn(around)) {
      const stand = stands.get(key); if (!stand) continue;
      for (let k = 0; k < stand.length; k += NUMBERS) {
        const p = read(key, stand, k); if (p.x < around[0] || p.x > around[2] || p.z < around[1] || p.z > around[3] || (p.model >= TREES.length && p.model < FIRST.hedge)) continue;
        const y = this.world.ground(p.x, p.z), box = (made: Solid['made'], long: number, wide: number): Solid => { const c = Math.cos(p.yaw), s = -Math.sin(p.yaw), corner = (i: number, j: number) => [p.x + c * i * long - s * j * wide, p.z + s * i * long + c * j * wide]; return { made, x: p.x, z: p.z, y, reach: Math.hypot(long, wide), points: new Float32Array([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)].flat()), tall: 0 }; };
        let s: Solid | undefined;
        if (p.model < TREES.length) { s = { made: 'wood', x: p.x, z: p.z, y, reach: TRUNK * p.width, points: undefined, tall: 14 * p.height }; if (p.x >= x && p.x < x + SQUARE && p.z >= z && p.z < z + SQUARE) woods.push(s); }
        else if (p.model < FIRST.rock) s = box('hedge', 0.5 * p.width, HEDGE_HALF);
        else if (p.model < FIRST.stump) { const reach = ROCK * p.width; if (reach >= LOWEST) s = { made: 'rock', x: p.x, z: p.z, y, reach, points: undefined, tall: 0 }; }
        else if (p.model < FIRST.trunk) s = { made: 'wood', x: p.x, z: p.z, y, reach: STUMP, points: undefined, tall: 0 };
        else { const [long, wide] = FALLEN[p.model - FIRST.trunk]!; s = box('wood', long, wide); }
        const solid = s; if (solid) into(solids, solid.x, solid.z, solid.x, solid.z, solid.reach + WALL_REACH, list => list.push(solid));
      }
    }
    return { x, z, stale: false, lacks: waits ? this.came : -1, tops: tops.map(l => (l.length ? new Float32Array(l) : NONE)), walls: walls.map(l => (l.length ? new Float32Array(l) : NONE)), faces: faces.length ? new Float32Array(faces) : NONE, solids, woods };
  }
  /** A sign that fell is out of the way, in the squares beside it too. */
  private readonly gone = ({ x, z }: Solid): void => {
    for (const s of this.squares.values()) if (meets([x - WALL_REACH, z - WALL_REACH, x + WALL_REACH, z + WALL_REACH], [s.x, s.z, s.x + SQUARE, s.z + SQUARE])) for (const list of s.solids) { const i = list.findIndex(t => t.made === 'sign' && t.x === x && t.z === z); if (i >= 0) list.splice(i, 1); }
  };
  private readonly stood = new WeakMap<Building, Float32Array>();
  /** The walls of a building at the bumper, x, z to x, z; nothing while its files are on their way. */
  private walled(b: Building, model: Model, stretch = 1): Float32Array | undefined {
    const had = this.stood.get(b); if (had) return had;
    const out: number[] = []; let coming = false;
    for (const part of model.parts) {
      const { file } = part.lods[1] ?? part.lods[0]!, shape = this.files.get(file);
      if (!shape) { this.files.set(file, 'coming'); void shapeOf(`/buildings/${file}`).then(m => { this.came++; this.files.set(file, m); this.blocks.set(file, new Block(m)); }); }
      if (!shape || shape === 'coming') { coming = true; continue; }
      const height = BUMPER - part.at[1]!, name = `${file} ${height.toFixed(2)}`; let lines = this.cuts.get(name); if (!lines) this.cuts.set(name, lines = cut(shape, height));
      const c = Math.cos(part.turn), s = Math.sin(part.turn);
      for (let i = 0; i < lines.length; i += 2) { const x = lines[i]!, z = lines[i + 1]!; out.push(...toWorld(b, (part.at[0]! + x * c + z * s) * stretch, part.at[2]! - x * s + z * c)); }
    }
    if (coming) return undefined;
    const lines = new Float32Array(out); this.stood.set(b, lines); return lines;
  }
}
const cell = (s: Square, x: number, z: number) => Math.min(Math.max(Math.floor((z - s.z) / CELL), 0), ACROSS - 1) * ACROSS + Math.min(Math.max(Math.floor((x - s.x) / CELL), 0), ACROSS - 1);

/** The share of a way before the first of such faces, or `least` if none comes sooner. */
export function first(faces: Float32Array, ax: number, ay: number, az: number, bx: number, by: number, bz: number, least: number): number {
  const dx = bx - ax, dz = bz - az;
  for (let i = 0; i < faces.length; i += 6) {
    const px = faces[i]!, pz = faces[i + 1]!, ex = faces[i + 2]! - px, ez = faces[i + 3]! - pz, over = dx * ez - dz * ex; if (Math.abs(over) < 1e-9) continue;
    const t = ((px - ax) * ez - (pz - az) * ex) / over, u = ((px - ax) * dz - (pz - az) * dx) / over; if (t < 0 || t >= least || u < 0 || u > 1) continue;
    const y = ay + (by - ay) * t; if (y >= faces[i + 4]! && y <= faces[i + 5]!) least = t;
  }
  return least;
}

/** Where triangles cross a height: pairs of places x, z. */
export function cut(t: Triangles, height: number): Float32Array {
  const out: number[] = [];
  for (let i = 0; i < t.length; i += 9) for (let k = 0; k < 3; k++) {
    const a = i + k * 3, b = i + (k + 1) % 3 * 3, ay = t[a + 1]!, by = t[b + 1]!; if (ay > height === by > height) continue;
    const s = (height - ay) / (by - ay); out.push(t[a]! + (t[b]! - t[a]!) * s, t[a + 2]! + (t[b + 2]! - t[a + 2]!) * s);
  }
  return new Float32Array(out);
}

const at: [number, number] = [0, 0];
/** The place of a triangle that is nearest to a point; the same pair every time. */
function onto(x: number, z: number, ax: number, az: number, bx: number, bz: number, cx: number, cz: number): readonly [number, number] {
  const side = (px: number, pz: number, qx: number, qz: number) => (qx - px) * (z - pz) - (qz - pz) * (x - px), u = side(ax, az, bx, bz), v = side(bx, bz, cx, cz), w = side(cx, cz, ax, az);
  at[0] = x; at[1] = z; if ((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0)) return at;
  let best = Infinity;
  for (let k = 0; k < 3; k++) {
    const px = k === 0 ? ax : k === 1 ? bx : cx, pz = k === 0 ? az : k === 1 ? bz : cz, dx = (k === 0 ? bx : k === 1 ? cx : ax) - px, dz = (k === 0 ? bz : k === 1 ? cz : az) - pz, l = dx * dx + dz * dz, t = l ? Math.min(Math.max(((x - px) * dx + (z - pz) * dz) / l, 0), 1) : 0;
    const ex = px + dx * t, ez = pz + dz * t, off = (ex - x) ** 2 + (ez - z) ** 2; if (off < best) { best = off; at[0] = ex; at[1] = ez; }
  }
  return at;
}
