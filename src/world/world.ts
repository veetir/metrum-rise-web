// SPDX-License-Identifier: GPL-3.0-or-later
import { forest, type Stands } from './plants.ts';
import { Bedrock } from './bedrock.ts';

/** The map as plain numbers. Knows nothing of drawing. */
export interface Road { a: number; b: number; kind: 'street' | 'country' | 'gravel'; points: number[] }
export interface Header {
  size: number; cell: number; samples: number; low: number; high: number; lake: number;
  start: { x: number; z: number; heading: number };
  trees: number; roads: Road[]; home: [number, number, number, number, number, number];
}
/** Floats of one tree: x, ground, z, yaw, width, height, model, tint. */
export const TREE_FLOATS = 8;

/** The exact heights of a graded square, every half metre: `low` and so many `step`s. */
export interface Fine { low: number; step: number; steps: Uint16Array }
/** Metres of such a square, and heights along its side. */
const FINE = 64, SIDE = FINE * 2 + 1;

/** The files of a map. */
function files(id: string): { get(file: string): Promise<Response>; bytes(file: string): Promise<ArrayBuffer> } {
  const get = async (file: string) => { const answer = await fetch(`/world/${id}/${file}`); if (!answer.ok) throw new Error(`The map file ${file} did not load (${answer.status}).`); return answer; };
  return { get, bytes: async file => new Response((await get(file)).body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() };
}

export class World {
  readonly half: number;
  /** The simulation's graded squares, counted from the middle of the map. */
  private readonly graded = new Map<number, Fine>();
  /** How far below the graded ground the wide mesh is drawn, for each sample; only where there is such ground. */ sunk: Float32Array | undefined;
  /** Where granite comes through the soil. */
  readonly rock: Bedrock;
  /** The ground as it is now, shaped by the roads; `natural` is the land under them. */
  readonly height: Float32Array;
  /** The land as the map came, before anyone shaped it. */
  readonly made: Float32Array;
  /** Land types as the map came; `biome` has them as painted since. */
  readonly types: Uint8Array;
  readonly id: string;
  readonly header: Header;
  readonly natural: Float32Array;
  readonly water: Float32Array;
  readonly biome: Uint8Array;
  readonly trees: Stands;
  readonly beds: Uint8Array | undefined;
  private constructor(id: string, header: Header, natural: Float32Array, water: Float32Array, biome: Uint8Array, trees: Stands, survey?: Uint8Array) {
    this.id = id; this.header = header; this.natural = natural; this.water = water; this.biome = biome; this.trees = trees;
    this.half = header.size / 2; this.height = natural.slice(); this.made = natural.slice(); this.types = biome.slice();
    this.rock = new Bedrock(this, survey?.subarray(0, natural.length));
    this.beds = survey?.subarray(natural.length);
  }

  static of(header: Header, height: Float32Array, water: Float32Array, biome: Uint8Array): World { const world = new World('sim', header, height, water, biome, new Map()); world.sunk = new Float32Array(height.length); return world; }
  /** Takes the exact heights of a square of 64 m, or gives them up. */
  grade(x: number, z: number, fine?: Fine): void { const key = (z + 512) * 1024 + x + 512; if (fine) this.graded.set(key, fine); else this.graded.delete(key); }
  gradedAt(x: number, z: number): boolean { return this.graded.has((Math.floor(z / FINE) + 512) * 1024 + Math.floor(x / FINE) + 512); }
  /** The exact height where the simulation graded the ground, else nothing. O(1). */
  fine(x: number, z: number): number | undefined {
    if (!this.graded.size) return undefined;
    const a = Math.floor(x / FINE), b = Math.floor(z / FINE), of = this.graded.get((b + 512) * 1024 + a + 512);
    if (!of) return undefined;
    const u = (x - a * FINE) * 2, v = (z - b * FINE) * 2, i = Math.min(Math.floor(u), SIDE - 2), j = Math.min(Math.floor(v), SIDE - 2), s = u - i, t = v - j, k = j * SIDE + i, h = of.steps;
    if (!s && !t) return of.low + of.step * h[k]!;
    return of.low + of.step * ((h[k]! * (1 - s) + h[k + 1]! * s) * (1 - t) + (h[k + SIDE]! * (1 - s) + h[k + SIDE + 1]! * s) * t);
  }

  /** What a map says of itself before anyone has touched it: its plants, and where the view and the jet ski begin. */
  static async wild(id: string): Promise<Pick<Header, 'home' | 'start'> & { plants: Stands }> {
    const { get, bytes } = files(id), [{ size, trees, home, start }, all] = await Promise.all([get('world.json').then(a => a.json() as Promise<Header>), bytes('plants.bin')]); return { home, start, plants: forest(all, size, trees) };
  }
  /** Loads one of the maps that `maps.ts` lists, for the tools. */
  static async load(id: string, survey = true): Promise<World> {
    const { get, bytes } = files(id);
    const [header, raw, trees, field] = await Promise.all([
      get('world.json').then(a => a.json() as Promise<Header>), bytes('ground.bin'), bytes('plants.bin'), survey ? bytes('survey.bin') : undefined]);
    const n = header.samples ** 2;
    if (header.cell * (header.samples - 1) !== header.size || (field && field.byteLength !== n * 3) || raw.byteLength !== n * 5 || header.home.length !== 6 ||
      ![header.start.x, header.start.z, header.start.heading, header.lake, ...header.home].every(Number.isFinite)) throw new Error('Invalid map data for ' + id);
    const height = new Float32Array(n), water = new Float32Array(n), step = (header.high - header.low) / 65535;
    const differences = new Uint8Array(raw), levels = new Uint16Array(raw, n * 2, n);
    for (let i = 0, h = 0; i < n; i++) {
      h = (h + differences[i]! + differences[i + n]! * 256) & 65535;
      height[i] = header.low + h * step;
      water[i] = levels[i] ? header.low + levels[i]! * step : -Infinity;
    }
    return new World(id, header, height, water, new Uint8Array(raw, n * 4).slice(), forest(trees, header.size, header.trees), field && new Uint8Array(field));
  }

  /** Height of the ground, metres. O(1). */
  ground(x: number, z: number): number { return this.fine(x, z) ?? this.sample(this.height, x, z); }

  /** Height of the land before any road. */
  land(x: number, z: number): number { return this.sample(this.natural, x, z); }

  /** The lake continues under dry land. Higher ponds have their own surface. */
  level(x: number, z: number): number {
    const { cell, samples: n } = this.header, i = Math.min(Math.max(Math.round((x + this.half) / cell), 0), n - 1), j = Math.min(Math.max(Math.round((z + this.half) / cell), 0), n - 1);
    return Math.max(this.water[j * n + i]!, this.header.lake);
  }

  wet(x: number, z: number): boolean {
    return this.level(x, z) > this.land(x, z) + 0.02;
  }

  private sample(h: Float32Array, x: number, z: number): number {
    const { cell, samples: n } = this.header;
    const fx = Math.min(Math.max((x + this.half) / cell, 0), n - 1.001);
    const fz = Math.min(Math.max((z + this.half) / cell, 0), n - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, at = j * n + i;
    return (h[at]! * (1 - tx) + h[at + 1]! * tx) * (1 - tz) + (h[at + n]! * (1 - tx) + h[at + n + 1]! * tx) * tz;
  }

  /** Height of what one would stand on: the ground, or the rock over it. */
  top(x: number, z: number): number { return this.ground(x, z) + this.rock.over(x, z); }

  /** Depth of the lake over the bed or its rocks, metres; 0 or less on land and off the map. O(1). */
  lakeDepth(x: number, z: number): number {
    if (Math.abs(x) >= this.half || Math.abs(z) >= this.half) return 0;
    return this.level(x, z) - this.top(x, z);
  }
}
