// SPDX-License-Identifier: GPL-3.0-or-later
/** Puts the simulation's city in place piece by piece: its ground and roads, yards, buildings and plants. */
import * as THREE from 'three/webgpu';
import makes from '../../made/makes.json' with { type: 'json' };
import type { Bores } from '../render/bores.ts';
import { HOLE } from '../render/terrain.ts';
import type { Street } from '../render/street';
import type { Lake } from '../render/water';
import type { Building } from '../buildings/site.ts';
import { MODELS, THINGS } from '../buildings/site.ts';
import { Blocks } from '../render/blocks.ts';
import { modelOf, type BuildingsView, type Leaning } from '../render/buildings.ts';
import { PARKED } from '../life/moving.ts';
import type { CarsView } from '../render/cars.ts';
import { FLOOD, FLOODS, type Rising, type Sites } from './simsites.ts';
import type { Cover } from '../render/cover.ts';
import type { Land } from '../render/ground.ts';
import type { Low } from '../render/low.ts';
import type { Trees } from '../render/trees.ts';
import { VERTEX } from '../roads/corners.ts';
import { buildingsOf, gardenName, GROVE, groundOf, meshOf, namesOf, plantsOf, roadsideOf, shapeOf, thingsOf, TILE, type Mesh, type Piece, type Stood, type Thing } from '../sim/pieces.ts';
import type { Worked } from '../render/worked.ts';
import type { Smoke } from '../render/smoke.ts';
import type { Zoned } from '../render/zoned.ts';
import type { Sim } from '../sim/sim.ts';
import { add, squareAt, type Plant, type Stand, type Stands } from '../world/plants.ts';
import { Posts } from '../drive/posts.ts';
import type { World } from '../world/world.ts';

type Rect = [number, number, number, number];
export interface Floor { mesh: Mesh; box: Rect; road: boolean }
export interface Shown { roadside: Street; bores: Bores; ground: Land; cover: Cover; lake: Lake; /** The land between these places has changed for good. */ mist(x0: number, z0: number, x1: number, z1: number): void; trees: Trees; low: Low; buildings: BuildingsView; things: BuildingsView; sites: Sites; cars: CarsView; zoned: Zoned; smoke: Smoke; worked: Worked; paved: THREE.Material; /** The shadows have to be drawn anew. */ stir(): void }
/** Milliseconds of a frame that putting pieces in place may take: once the city stands, and until then. */
const TIME = 1.5, FIRST = 8;
/** How far the wide ground stays below the exact one. */
const UNDER = 0.3;
/** Frames that the garden things wait while pieces keep coming: at first, and once the city stands. */
const WAIT = 90, SOON = 4;
/** Frames without a change after which shaped land is at rest. */
const REST = 12;
/** Kerbs and lines are drawn so many metres away. */
const THIN = 600;
/** Metres of a square of fences and garden things. */
const YARDS = 512;

/** A number that says whether two lists of words are the same. */
export function sumOf(words: Uint32Array): number { let sum = 0x811c9dc5 ^ words.length; for (let i = 0; i < words.length; i++) sum = Math.imul(sum ^ words[i]!, 0x01000193); return sum; }

export class SimCity {
  readonly group = new THREE.Group(); stood: Stood[] = []; models: string[] = [];
  /** Those of a known model, as the page draws them. */ buildings: Building[] = [];
  private readonly bare: Blocks; private readonly dressed: Blocks; /** Kerbs and painted lines, too thin to be seen from afar. */ private readonly fine: Blocks; readonly stands: Map<number, Stand>; private readonly groves = new Map<string, Rect>(); private readonly missing = new Set<string>();
  /** What wheels and feet are on, by piece: the roads, and the paving of the lots. */ readonly floors = new Map<string, Floor>(); /** Parked cars by lot, `PARKED` numbers each. */ readonly parked = new Map<string, Float32Array>(); /** Fences, garden things and graves. */ props: readonly Leaning[] = [];
  /** Lamp posts and signs, as what drives there meets them. */ readonly posts = new Posts((name, x, z, dx, dz) => this.shown.roadside.fall(name, x, z, dx, dz, this.shown.stir));
  /** Hears where something that stands or lies has changed, metres. */ touched: (area: Rect) => void = () => {}; private readonly tended = new Map<string, Rect>();
  private readonly things = new Map<string, Thing[]>(); private readonly lots = new Map<string, Uint32Array>(); private kinds = new Map<number, string>(); private furnished = true;
  /** The sums of the plants' pieces: the game tells of many that are as they were. */ private readonly grown = new Map<string, number>();
  /** Graded squares that the wide ground has yet to follow. */ private readonly risen = new Map<string, Rect>(); private waited = 0; settled = false; private tried: readonly Plant[] = [];
  /** Samples that were shaped since the land last rested, and the frames since. */ private dug: Rect | undefined; private still = 0;
  private readonly sim: Sim; private readonly world: World; private readonly shown: Shown;
  /** `first`: the map's own plants, which stand until the simulation tells of its own; they come nearest first, and there are many. */
  constructor(sim: Sim, world: World, shown: Shown, first: Stands) {
    this.sim = sim; this.stands = new Map(first); this.world = world; this.shown = shown;
    this.bare = new Blocks(shown.ground.bare(), 6, [['position', 3, 0], ['normal', 3, 3]], Infinity, shown.ground.coats());
    const laid = [['position', 3, 0], ['normal', 3, 3], ['lie', 4, 6], ['make', 4, 10]] as const;
    this.dressed = new Blocks(shown.paved, VERTEX, laid); this.fine = new Blocks(shown.paved, VERTEX, laid, THIN);
    this.bare.covers = shown.worked.meets;
    this.group.add(shown.roadside.group, this.bare.group, this.dressed.group, this.fine.group); shown.ground.mesh.renderOrder = 1;
    shown.sites.parked = this.parked; shown.sites.touched = area => { this.touched(area); };
    this.plant([-world.half, -world.half, world.half, world.half]);
  }
  /** Those that are being built. */ get sites(): Sites { return this.shown.sites; }
  /** Whether all of the city that there is stands. */
  /** What worked land is drawn on. */ get coated(): THREE.Mesh[] { return this.bare.coated(); }
  get whole(): boolean { return this.sim.whole && !this.sim.pieces.length && !this.groves.size && this.bare.whole && this.dressed.whole && this.fine.whole && !this.risen.size && !this.dug && this.furnished; }

  /** Pieces come nearest first. Every 128 m square sends plants, even an empty one. */
  nearby(x: number, z: number): boolean {
    const edge = Math.ceil(this.world.half / GROVE), at = (m: number) => Math.floor(m / GROVE);
    for (let j = Math.max(-edge, at(z) - 4); j <= Math.min(edge - 1, at(z) + 4); j++)
      for (let i = Math.max(-edge, at(x) - 4); i <= Math.min(edge - 1, at(x) + 4); i++)
        if (!this.grown.has(`plants,${i},${j}`)) return false;
    return true;
  }

  /** A frame's share of the work, or with `all` everything that has come. */
  step({ x, z }: { x: number; z: number }, all = false, loading = false): void {
    const end = performance.now() + (all ? Infinity : loading ? FIRST : TIME);
    do { const piece = this.sim.next(); if (!piece) break; this.put(piece); } while (performance.now() < end);
    for (const some of [this.bare, this.dressed, this.fine]) some.follow(x, z);
    while (this.bare.step(x, z, all) || this.dressed.step(x, z, all) || this.fine.step(x, z, all)) if (!all && (!loading || performance.now() > end)) return;
    for (const [key, area] of this.groves) { this.groves.delete(key); this.plant(area); if (performance.now() > end) return; }
    if (this.risen.size) { for (const [key, rect] of this.risen) { this.risen.delete(key); this.follow(rect); if (performance.now() > end) break; } this.shown.stir(); if (this.risen.size) return; }
    if (this.dug && ++this.still > REST) { this.rest(); return; }
    if (!this.furnished && (all || ++this.waited > (this.settled ? SOON : WAIT) || this.sim.whole && !this.sim.pieces.length)) { this.waited = 0; this.furnish(); return; }
    if (this.whole) this.settled = true;
  }

  private put({ kind, x, z, words }: Piece): void {
    const name = `${kind},${x},${z}`;
    if (kind === 'roads' || kind === 'yards') { const mesh = words.length ? meshOf(words) : undefined; this[kind === 'roads' ? 'dressed' : 'fine'].put(name, mesh); if (kind === 'roads') { this.lay(name, mesh, true); this.opened(`bore ${name}`, this.shown.bores.tunnel(name, mesh)); } }
    else if (kind === 'roadside') { const rows = roadsideOf(words); this.shown.roadside.road(name, rows); for (const area of this.posts.put(name, rows)) this.touched([...area]); this.shown.stir(); }
    else if (kind === 'ground') this.grade(name, x, z, words);
    else if (kind === 'plants') { const sum = sumOf(words); if (this.grown.get(name) === sum) return; this.grown.set(name, sum); const { stands, garden } = plantsOf({ x, z, words }), kept = `garden ${name}`; if (garden.length) this.things.set(kept, garden); if (garden.length || this.things.delete(kept)) { this.furnished = false; this.tended.set(name, [x * GROVE, z * GROVE, (x + 1) * GROVE, (z + 1) * GROVE]); } for (const [key, stand] of stands) if (stand) this.stands.set(key, stand); else this.stands.delete(key); this.grove(x, z); }
    else if (kind === 'things') { this.shown.roadside.grid.put(name, new Float32Array(words.buffer, words.byteOffset, words.length), true); if (words.length) this.things.set(name, thingsOf(words)); else this.things.delete(name); this.furnished = false; this.tended.set(name, [x * YARDS, z * YARDS, (x + 1) * YARDS, (z + 1) * YARDS]); }
    else if (kind === 'shape') this.reshape(words);
    else if (kind === 'worked' || kind === 'felled') { for (const area of kind === 'worked' ? this.shown.worked.put(words) : this.shown.worked.fell(words)) this.shown.cover.stir(this.samples(area)); }
    else if (kind === 'deposits') this.shown.worked.lies(words);
    else if (kind === 'smoke') this.shown.smoke.chimneys.put(name, words);
    else if (kind === 'plots') this.shown.zoned.put(x, z, words);
    else if (kind === 'parked') { this.lots.set(name, words); this.park(name, words); }
    else if (kind === 'names') {
      const { models, cars, things, lamps } = namesOf(words), made = makes.makes.map(make => make.name); this.models = models; this.kinds = things; this.shown.roadside.grid.lamps = lamps.set(FLOOD, FLOODS); this.build();
      // A lorry with a box stands for one there is no model of.
      cars.forEach((car, look) => { const make = made.indexOf(car); this.sim.looks[look] = make < 0 ? made.indexOf('rigid_box_18t') : make; if (make < 0) this.miss('car', car); });
      for (const [lot, stood] of this.lots) this.park(lot, stood); this.furnished = false;
    } else if (kind === 'buildings') { this.stood = buildingsOf(words); this.build(); }
  }
  /** The samples of the land in a rectangle of metres, and those around it. */
  private samples(area: Rect): Rect { const { half, header: { cell, samples: n } } = this.world; return area.map((v, k) => Math.min(Math.max(k < 2 ? Math.floor((v + half) / cell) : Math.ceil((v + half) / cell), 0), n - 1)) as Rect; }
  private lay(name: string, mesh: Mesh | undefined, road: boolean): void {
    const had = this.floors.get(name); if (had) this.touched(had.box);
    if (!mesh?.index.length) { this.floors.delete(name); return; }
    const { vertices: v } = mesh, box: Rect = [Infinity, Infinity, -Infinity, -Infinity]; for (let i = 0; i < v.length; i += VERTEX) { const x = v[i]!, z = v[i + 2]!; if (x < box[0]) box[0] = x; if (x > box[2]) box[2] = x; if (z < box[1]) box[1] = z; if (z > box[3]) box[3] = z; }
    this.floors.set(name, { mesh, box, road }); this.touched(box);
  }
  private park(name: string, words: Uint32Array): void {
    const cars = new Float32Array(words.buffer.slice(words.byteOffset, words.byteOffset + words.byteLength));
    for (let k = 5; k < cars.length; k += PARKED) { cars[k] = this.sim.looks[words[k]!]!; cars[k + 1] = words[k + 1]!; } this.shown.cars.park(name, cars); if (cars.length) this.parked.set(name, cars); else this.parked.delete(name);
  }
  private furnish(): void {
    const all: Leaning[] = []; let uid = 0; this.furnished = true;
    for (const some of this.things.values()) for (const { number, variant, x, y, z, yaw, rise, stretch } of some) {
      const type = gardenName(number) ?? this.kinds.get(number); if (!type) continue; if (!THINGS[type]) this.miss('thing', type);
      all.push({ uid: uid++, type, x, z, yaw, level: number < 0 ? this.world.ground(x, z) : y, look: THINGS[type]?.looks?.[variant] ? variant : 0, rise, stretch });
    }
    this.shown.things.show(all); this.props = all; for (const area of this.tended.values()) this.touched(area); this.tended.clear();
  }
  private miss(what: string, name: string): void { if (!this.missing.has(name)) { this.missing.add(name); console.info(`No model of the ${what} ${name}.`); } }
  private grove(x: number, z: number): void { this.groves.set(`${x},${z}`, [x * GROVE, z * GROVE, (x + 1) * GROVE - 0.01, (z + 1) * GROVE - 0.01]); }

  private grade(name: string, x: number, z: number, words: Uint32Array): void {
    const { world, shown } = this, { fine, taken, bare, dressed } = groundOf(words), { cell, samples: n } = world.header;
    world.grade(x, z, fine); this.bare.put(name, bare); this.dressed.put(name, dressed); this.lay(name, dressed, false);
    const x0 = x * TILE, z0 = z * TILE, at = (v: number) => (v + world.half) / cell, inside = (v: number) => Math.min(Math.max(v, 0), n - 1), rect: Rect = [inside(Math.ceil(at(x0))), inside(Math.ceil(at(z0))), inside(Math.floor(at(x0 + TILE))), inside(Math.floor(at(z0 + TILE)))];
    shown.cover.roots.take(x0, z0, TILE, taken); this.grove(Math.floor(x0 / GROVE), Math.floor(z0 / GROVE));
    this.risen.set(name, rect); this.opened(`wall ${name}`, shown.bores.wall(name, dressed));
  }

  /** The wide ground opens where a tunnel or a wall has come, and closes where one has gone. */
  private opened(name: string, area: readonly [number, number, number, number] | undefined): void {
    if (!area) return;
    const { half, header: { cell, samples: n } } = this.world, at = (v: number, by: number) => Math.min(Math.max(Math.round((v + half) / cell) + by, 0), n - 1);
    this.risen.set(name, [at(area[0], -2), at(area[1], -2), at(area[2], 2), at(area[3], 2)]);
  }

  /** The wide ground and what is drawn by it take up the exact heights: it lies a little below them, and meets them at their border. */
  private follow(rect: Rect): void {
    const { world, shown } = this, { cell, samples: n } = world.header, sunk = world.sunk!, q = cell / 4, m = (v: number) => v * cell - world.half;
    const blocked = shown.bores.near(m(rect[0]), m(rect[1]), m(rect[2]), m(rect[3]), cell * 1.5);
    for (let j = rect[1]; j <= rect[3]; j++) for (let i = rect[0]; i <= rect[2]; i++) {
      const x = m(i), z = m(j), k = j * n + i, own = world.fine(x, z) ?? world.fine(x - 0.01, z) ?? world.fine(x, z - 0.01) ?? world.fine(x - 0.01, z - 0.01); if (own === undefined) continue;
      world.height[k] = own; let lowest = own;
      if (world.gradedAt(x - q, z - q) && world.gradedAt(x + q, z - q) && world.gradedAt(x - q, z + q) && world.gradedAt(x + q, z + q)) {
        for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) lowest = Math.min(lowest, world.fine(x + a * q, z + b * q) ?? lowest);
        // Beside its own square the exact ground has to be there to fill the hole.
        const filled = world.gradedAt(x - cell, z - cell) && world.gradedAt(x + cell, z - cell) && world.gradedAt(x - cell, z + cell) && world.gradedAt(x + cell, z + cell);
        sunk[k] = filled && blocked(x, lowest - UNDER, z) ? HOLE : own - lowest + UNDER;
      } else sunk[k] = 0;
    }
    shown.ground.refresh(rect); shown.lake.dug(rect); world.rock.graded(rect); shown.cover.stir(rect);
  }

  /** Land that a brush or a step back has changed. How it lies counts at once, what grows on it when the hand rests. */
  private reshape(words: Uint32Array): void {
    const { world, shown } = this, { samples: n, cell } = world.header, { i: i0, j: j0, wide, tall, heights, types } = shapeOf(words), { height, natural, biome } = world;
    let moved: Rect | undefined, painted: Rect | undefined; const grow = (to: Rect | undefined, i: number, j: number): Rect => { if (!to) return [i, j, i, j]; to[0] = Math.min(to[0], i); to[1] = Math.min(to[1], j); to[2] = Math.max(to[2], i); to[3] = Math.max(to[3], j); return to; };
    for (let j = 0; j < tall; j++) for (let i = 0; i < wide; i++) {
      const at = j * wide + i, k = (j0 + j) * n + i0 + i;
      if (natural[k] !== heights[at]) { const bare = !world.sunk![k] && world.fine((i0 + i) * cell - world.half, (j0 + j) * cell - world.half) === undefined; natural[k] = heights[at]!; if (bare) height[k] = heights[at]!; moved = grow(moved, i0 + i, j0 + j); }
      if (biome[k] !== types[at]) { biome[k] = types[at]!; painted = grow(painted, i0 + i, j0 + j); }
    }
    if (painted) { world.rock.retyped(painted); shown.ground.types(painted); shown.cover.stir(painted); shown.stir(); }
    if (!moved) return;
    world.rock.graded(moved); shown.ground.refresh(moved); shown.lake.dug(moved); shown.cover.shaped(moved);
    const m = (v: number) => v * cell - world.half; this.plant([m(moved[0]) - cell, m(moved[1]) - cell, m(moved[2]) + cell, m(moved[3]) + cell]);
    if (this.dug) { const d = this.dug; this.dug = [Math.min(d[0], moved[0]), Math.min(d[1], moved[1]), Math.max(d[2], moved[2]), Math.max(d[3], moved[3])]; } else this.dug = moved;
    this.still = 0;
  }
  /** The land has come to rest: rock and land types follow it. */
  private rest(): void { const m = (v: number) => v * this.world.header.cell - this.world.half, [a, b, c, d] = this.dug!; this.shown.mist(m(a), m(b), m(c), m(d)); const area = this.world.rock.reach(this.dug!); this.world.rock.reshaped(this.dug!); this.dug = undefined; this.shown.ground.types(area); this.shown.cover.stir(area); this.shown.stir(); }

  /** Shows plants where they would stand, besides those that do. */
  trial(plants: readonly Plant[]): void {
    const was = this.tried; if (!plants.length && !was.length) return;
    this.tried = plants; const stands = plants.length ? add(this.stands, plants) : this.stands, { trees, low, stir } = this.shown, squares = new Map([...was, ...plants].map(p => [squareAt(p.x, p.z), p])); let changed = false;
    for (const { x, z } of squares.values()) for (const some of [trees, low]) if (some.settle(stands, [x, z, x, z], (a, b) => this.world.ground(a, b), () => false)) changed = true;
    if (changed) stir();
  }

  private plant(area: Rect): void {
    const { trees, low, stir } = this.shown; let changed = false;
    for (const some of [trees, low]) if (some.settle(this.stands, area, (x, z) => this.world.ground(x, z), () => false)) changed = true;
    if (changed) stir(); this.touched(area);
  }

  private build(): void {
    // The names of new models come right after the buildings.
    if (this.stood.some(b => b.model >= this.models.length)) return;
    const all = this.stood.map(({ handle, model, x, y, z, yaw, look }): Building => {
      const type = this.models[model]!; if (!MODELS[type]) this.miss('building', type);
      return { uid: handle[1] * 2 ** 32 + handle[0], type, x, z, yaw, level: y, look: MODELS[type]?.looks?.[look] ? look : 0 };
    });
    const before = new Map(this.buildings.map(b => [b.uid, b])); this.buildings = all.filter(b => MODELS[b.type]);
    // One that is being built is part of its site until it is finished; what it is drawn with is fetched ahead of that.
    const { buildings, sites } = this.shown, done: Building[] = [], rising: Rising[] = [], told = this.sim.hours;
    all.forEach((b, i) => { const { worked, takes, form } = this.stood[i]!; if (takes && MODELS[b.type]) { rising.push({ ...b, worked, takes, told, form }); void buildings.fetch(b.type, b.look); } else done.push(b); });
    buildings.show(done); sites.show(rising, modelOf);
    const near = (b: Building) => { const { wide, deep } = modelOf(b.type), far = Math.hypot(wide, deep) / 2; this.touched([b.x - far, b.z - far, b.x + far, b.z + far]); };
    for (const b of this.buildings) { const had = before.get(b.uid); if (!had || had.x !== b.x || had.z !== b.z || had.yaw !== b.yaw || had.type !== b.type) { near(b); if (had) near(had); } before.delete(b.uid); }
    for (const b of before.values()) near(b);
  }
}
