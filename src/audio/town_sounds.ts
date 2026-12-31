// SPDX-License-Identifier: GPL-3.0-or-later
/** The city as it is heard: engines of the cars near by, steps, the hum of homes, shops and industry, and what people do at home. */
import type { Moves } from '../render/moves.ts';
import type { Stood } from '../sim/pieces.ts';
import { MODELS } from '../buildings/site.ts';
import { smooth } from './heard.ts';

export interface Player { play(id: string, level?: number, side?: number): void; hold(id: string, level: number, pitch?: number, ease?: number): void; voice(slot: number, id: string, level: number, pitch: number, side: number): void }
/** Where the city is heard from. `right`: the way to the right of the eye. */
export interface Ear { x: number; y: number; z: number; right: readonly [number, number, number]; /** Metres to what is looked at. */ far: number; /** Metres over the ground, and over what is looked at. */ high: number; over: number }
export interface Walkers { readonly moves: Moves; phase(id: number): number }
type Built = Pick<Stood, 'model' | 'x' | 'y' | 'z' | 'yaw' | 'takes' | 'deserted'>;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t, clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
/** How loud something is `d` metres off that is heard in full from `unit`, and no farther than `most`. */
export const heardAt = (d: number, unit: number, most: number): number => Math.min(1, unit / Math.max(d, 0.001)) * Math.max(1 - d / most, 0);
/** How much of a sound's way to the side is heard. */
const SIDE = 0.6;
const side = (e: Ear, x: number, y: number, z: number, d: number) => (d < 0.5 ? 0 : clamp(((x - e.x) * e.right[0] + (y - e.y) * e.right[1] + (z - e.z) * e.right[2]) / d, -1, 1) * SIDE);

/** The nearest few of those that move, by their distance; nothing is made anew. */
class Nearest {
  readonly ids: Int32Array; readonly far: Float64Array; count = 0;
  constructor(most: number) { this.ids = new Int32Array(most); this.far = new Float64Array(most); }
  find({ ids, count, at, there }: Moves, e: Ear, reach: number): void {
    const { ids: mine, far } = this; this.count = 0;
    for (let n = 0; n < count; n++) {
      const id = ids[n]!, k = id * 3, dx = at[k]! - e.x, dy = at[k + 1]! - e.y, dz = at[k + 2]! - e.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > reach || there[id]! <= 0 || this.count === mine.length && d >= far[this.count - 1]!) continue;
      let i = this.count < mine.length ? this.count++ : this.count - 1; for (; i > 0 && far[i - 1]! > d; i--) { far[i] = far[i - 1]!; mine[i] = mine[i - 1]!; } far[i] = d; mine[i] = id;
    }
  }
}

/** Engines: so many at once, and seconds between two looks round. */
const VOICES = 8, ENGINES_S = 0.05, ENGINE_M = 12, HIGH = [350, 800] as const, TOP = 22, FADE_S = 0.35;
export interface Voice { id: number; lorry: boolean; speed: number; gain: number }
export class Engines {
  readonly voices: Voice[] = Array.from({ length: VOICES }, () => ({ id: -1, lorry: false, speed: 0, gain: 0 })); private readonly near = new Nearest(VOICES); private readonly player: Player; private readonly lorries: readonly boolean[];
  constructor(player: Player, lorries: readonly boolean[]) { this.player = player; this.lorries = lorries; }
  /** `pace`: how fast the city's clock goes, 0 when it stands. */
  step(seconds: number, e: Ear, cars: Moves, pace: number): void {
    const { voices, near } = this, audible = pace > 0 ? 1 - smooth(HIGH[0], HIGH[1], e.far) : 0; near.count = 0;
    if (audible > 0) near.find(cars, e, Math.hypot(e.far, clamp(e.far * 0.8, 60, 250)));
    for (const v of voices) { let is = false; for (let n = 0; n < near.count; n++) if (near.ids[n] === v.id) { is = true; near.ids[n] = -1; } if (!is) v.id = -1; }
    for (let n = 0; n < near.count; n++) {
      const id = near.ids[n]!; if (id < 0) continue;
      // The quietest of those that are free.
      let free: Voice | undefined; for (const v of voices) if (v.id < 0 && (!free || v.gain < free.gain)) free = v; if (!free) break;
      free.id = id; free.lorry = this.lorries[cars.kind[id]!] ?? false; free.speed = TOP * 0.4; free.gain = 0;
    }
    for (let i = 0; i < VOICES; i++) {
      const v = voices[i]!, id = v.id, blend = 1 - Math.exp(-seconds / FADE_S);
      if (id >= 0) v.speed = lerp(v.speed, cars.speed[id]! * pace, 0.5);
      const share = clamp(v.speed / TOP, 0, 1); v.gain = lerp(v.gain, id >= 0 ? lerp(0.35, 1, share) * audible : 0, blend); if (id < 0 && v.gain < 0.002) v.gain = 0;
      if (id >= 0) { const k = id * 3, x = cars.at[k]!, y = cars.at[k + 1]!, z = cars.at[k + 2]!, d = Math.hypot(x - e.x, y - e.y, z - e.z); this.level[i] = heardAt(d, ENGINE_M, HIGH[1]); this.sides[i] = side(e, x, y, z, d); }
      this.player.voice(i, v.lorry ? 'world.truck' : 'world.car', v.gain * this.level[i]!, lerp(0.8, 1.5, share), this.sides[i]!);
    }
  }
  private readonly level = new Float64Array(VOICES); private readonly sides = new Float64Array(VOICES);
}

/** Steps: of so many people, between these metres. */
const WALKERS = 10, STEPS_S = 1 / 30, NEAR = [12, 45] as const, SKIP = 0.45;
export class Steps {
  private readonly near = new Nearest(WALKERS); private readonly player: Player; private readonly sound: (x: number, y: number, z: number) => string;
  private was = new Map<number, number>(); private is = new Map<number, number>();
  /** `sound`: which one a foot makes at a place. */
  constructor(player: Player, sound: (x: number, y: number, z: number) => string) { this.player = player; this.sound = sound; }
  step(e: Ear, people: Walkers, runs: boolean): void {
    const { near, was, is } = this; is.clear();
    if (runs && e.over < NEAR[1]) {
      near.find(people.moves, e, NEAR[1]);
      for (let n = 0; n < near.count; n++) {
        const id = near.ids[n]!, phase = people.phase(id), before = was.get(id); is.set(id, phase); if (before === undefined) continue;
        const moved = (phase - before + 1) % 1; if (moved > SKIP || Math.floor((before + moved) * 2) === Math.floor(before * 2)) continue;
        const { at } = people.moves, x = at[id * 3]!, y = at[id * 3 + 1]!, z = at[id * 3 + 2]!, d = near.far[n]!;
        const level = (1 - smooth(NEAR[0], NEAR[1], Math.max(e.over, d))) * heardAt(d, NEAR[0], 200); if (level > 0.001) this.player.play(this.sound(x, y, z), level, side(e, x, y, z, d));
      }
    }
    this.was = is; this.is = was;
  }
}

export const HUMS = ['ambience.homes.near', 'ambience.shops.near', 'ambience.industry.near'] as const;
const HOME = 0, SHOP = 1, INDUSTRY = 2, SILENT = -1;
/** What a building is heard as; schools, churches, car parks and the city's own yards are silent. */
export function useOf(type: string): number {
  const kind = MODELS[type]?.use ?? '';
  if (kind.startsWith('home') || /^(house|rowhouse|apartment)_/.test(type)) return HOME;
  if (kind.startsWith('shop')) return SHOP;
  return kind === 'industrial' || /(mill|mine|farm|plant|works|landing|hall|factory)_\d+$/.test(type) ? INDUSTRY : SILENT;
}
/** Hours at which each may be heard, by the clock. */
const HOURS = { dog: [6, 23], door: [6, 23.5], chores: [9, 20], mower: [10, 19], yard: [7, 22], magpie: [5, 20] } as const;
type Deed = keyof typeof HOURS;
export const deedsAt = (hour: number): Deed[] => (Object.keys(HOURS) as Deed[]).filter(d => hour >= HOURS[d][0] && hour < HOURS[d][1]);
const HUM_S = 0.125, WALLS = [6, 36] as const, UP = 2, REACH = 90, FULL = 14, TOO_HIGH = 80, REST = [7, 20] as const, MANY = 6, ALONE = 3, RETRY = 2;

/** What is heard of the buildings by which stand there. */
export class Houses {
  private stood: readonly Built[] | undefined; private known = 0; private readonly rows: { x: number; y: number; z: number; c: number; s: number; wide: number; deep: number; use: number }[] = [];
  readonly hums = [0, 0, 0]; private rest: number = REST[0]; private last: Deed | undefined; private readonly player: Player; private readonly chance: () => number;
  constructor(player: Player, chance: () => number = Math.random) { this.player = player; this.chance = chance; }
  /** Takes up the buildings when they have changed. */
  take(stood: readonly Built[], models: readonly string[]): void {
    if (stood === this.stood && models.length === this.known) return; this.stood = stood; this.known = models.length; this.rows.length = 0;
    for (const b of stood) {
      const type = models[b.model], m = type ? MODELS[type] : undefined, use = type ? useOf(type) : SILENT; if (!m || use === SILENT || b.deserted || b.takes > 0) continue;
      this.rows.push({ x: b.x, y: b.y, z: b.z, c: Math.cos(b.yaw), s: Math.sin(b.yaw), wide: m.wide / 2, deep: m.deep / 2, use });
    }
  }
  /** The hum is as loud as the nearest of each kind is close. */
  hum(e: Ear, share: number): void {
    const { hums } = this; hums.fill(0);
    if (share > 0) for (const { x, y, z, c, s, wide, deep, use } of this.rows) {
      const dx = e.x - x, dz = e.z - z; if (Math.abs(dx) > 200 || Math.abs(dz) > 200) continue;
      const u = Math.max(Math.abs(dx * c - dz * s) - wide, 0), v = Math.max(Math.abs(dx * s + dz * c) - deep, 0), level = 1 - smooth(WALLS[0], WALLS[1], Math.hypot(u, v, e.y - y - UP)); if (level > hums[use]!) hums[use] = level;
    }
    const all = Math.max(Math.hypot(hums[0]!, hums[1]!, hums[2]!), 1); for (let i = 0; i < 3; i++) this.player.hold(HUMS[i]!, hums[i]! / all * share, 1, 0.18);
  }
  /** Now and then something is done at one of the homes round about. */
  live(seconds: number, e: Ear, hour: number, runs: boolean): void {
    this.rest -= seconds; if (this.rest > 0) return; this.rest = RETRY; if (!runs || e.high > TOO_HIGH) return;
    const deeds = deedsAt(hour).filter(d => d !== this.last), homes = this.rows.filter(b => b.use === HOME && Math.hypot(b.x - e.x, b.z - e.z) < REACH); if (!deeds.length || !homes.length) return;
    const pick = <T>(list: readonly T[]) => list[Math.min(Math.floor(this.chance() * list.length), list.length - 1)]!, { x, y, z } = pick(homes), d = Math.hypot(x - e.x, y - e.y, z - e.z);
    this.last = pick(deeds); this.player.play(`world.home.${this.last}`, heardAt(d, FULL, 200), side(e, x, y, z, d));
    this.rest = lerp(REST[0], REST[1], this.chance()) * lerp(ALONE, 1, Math.min(homes.length / MANY, 1));
  }
}

export class TownSounds {
  private readonly engines: Engines; private readonly steps: Steps; private readonly houses: Houses; private engine = 0; private foot = 0; private hum = 0;
  constructor(player: Player, lorries: readonly boolean[], foot: (x: number, y: number, z: number) => string) { this.engines = new Engines(player, lorries); this.steps = new Steps(player, foot); this.houses = new Houses(player); }
  /** One frame. `hush`: what a rotor leaves of the hum and of what is done at home. */
  step(seconds: number, e: Ear, cars: Moves, people: Walkers, town: { stood: readonly Built[]; models: readonly string[] }, hour: number, pace: number, hush: number): void {
    const runs = pace > 0;
    if ((this.engine += seconds) >= ENGINES_S) { this.engines.step(this.engine, e, cars, pace); this.engine = 0; }
    if ((this.foot += seconds) >= STEPS_S) { this.steps.step(e, people, runs); this.foot = 0; }
    if ((this.hum += seconds) >= HUM_S) { this.hum = 0; this.houses.take(town.stood, town.models); this.houses.hum(e, runs ? hush : 0); }
    this.houses.live(seconds, e, hour, runs && hush >= 0.5);
  }
}
