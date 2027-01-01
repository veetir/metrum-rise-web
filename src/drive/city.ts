// SPDX-License-Identifier: GPL-3.0-or-later
/** All that the player's vehicles and the person on foot ask of the city. One file fills it from the world; nothing else here knows of roads, buildings or traffic. */
import type { Bay } from './wash.ts';
import type { Yard } from './yard_bins.ts';

/** What lies under a wheel or a foot; a forest's name is that of its soil, in the open too. */
export type Ground = 'road' | 'gravel' | 'yard' | 'verge' | 'kept_lawn' | 'lawn' | 'meadow' | 'beach' | 'clearcut' | 'mesic_forest' | 'herb_rich_forest' | 'dry_heath_forest'
  | 'rocky_forest' | 'esker' | 'lakeshore' | 'spruce_mire' | 'pine_mire' | 'open_mire' | 'water';

/** Something that does not give way: a circle without `points`, else the outline x, z after x, z. */
export interface Solid {
  made: 'wood' | 'rock' | 'hedge' | 'fence' | 'metal' | 'wall' | 'pole' | 'sign' | 'bin' | 'person';
  x: number; z: number; /** Metres from the middle to the farthest of it. */ reach: number; /** The ground it stands on. */ y: number;
  points: Float32Array | undefined; /** Height of a tree, 0 for all else. */ tall: number;
}
/** A road sign or a marker post: whatever drives into it knocks it over, and people walk past it. */
export interface Sign extends Solid { made: 'sign'; high: number; /** Knocks it over this way. */ fall(dx: number, dz: number): void }
export const isSign = (s: Solid): s is Sign => s.made === 'sign';
/** A car of the traffic, or one that is parked. */
export interface Near extends Solid { id: number; lot?: Float32Array | undefined; row?: number; heading: number; vx: number; vz: number; long: number; wide: number; high: number }

/** The player as the traffic sees them. */
export interface Player { x: number; y: number; z: number; /** 0 looks along -z and grows to the left. */ heading: number; /** Metres from the middle to an end and to a side. */ long: number; wide: number; speed: number; siren: boolean }

export interface City {
  /** Metres from the middle of the map to its edge. */
  readonly half: number;
  /** Height of the highest surface at a place that is not over `below`; -Infinity where none is. */
  height(x: number, z: number, below: number): number;
  ground(x: number, z: number, below: number): Ground;
  /** Height of the water over a place, -Infinity on dry land. */
  water(x: number, z: number): number;
  /** Walls that a circle of up to `WALL_REACH` here can touch, five numbers each: x, z, x, z and the ground they stand on. */
  walls(x: number, z: number): Float32Array;
  /** The other things that stand still and that such a circle can touch. */
  solids(x: number, z: number): readonly Solid[];
  /** The share of a way before the first building: 1 for none. */
  clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number;
  /** Trees whose stems are within `reach` of a place; the list is the same one every time. */
  crowns(x: number, z: number, reach: number): readonly Solid[];
  /** Trees in the 32 m square of a place. */
  trees(x: number, z: number): number;
  /** Cars around a place; the list is the same one every time. */
  cars(x: number, z: number, reach: number): readonly Near[];
  /** The road nearest to a place within `reach`, for a car set down there. */
  road(x: number, z: number, reach: number): { x: number; z: number; dx: number; dz: number; wide: number } | undefined;
  /** Reads what stands around a place ahead of need, a little in each call. */
  ready(x: number, z: number): void;
  /** The garbage bins in the yards. */
  readonly bins: Yard;
  /** The nearest car wash whose bay is within `reach`. */
  wash(x: number, z: number, reach: number): Bay | undefined;
  /** Where the player and what they left standing are; the traffic waits for them. */
  here(players: readonly Player[]): void;
}
export const WALL_REACH = 1.6;
/** A surface this far over the feet is a deck overhead, not a kerb to climb. */
export const STEP_UP = 1;
/** How near the map's edge anything gets. */
const EDGE = 5;

export function height(city: City, x: number, z: number, from: number): number { const y = city.height(x, z, from + STEP_UP); return y === -Infinity ? from : y; }
/** Turns tried past what is in the way, radians. */
export const WAYS = [0, 0.1, -0.1, 0.3, -0.3, 0.6, -0.6, 1, -1, 1.4, -1.4] as const;
/** Whether a step to a place leaves the map; a way back in is free. */
export const leaves = (city: City, x: number, z: number, dx: number, dz: number): boolean => (Math.abs(x) > city.half - EDGE && x * dx > 0) || (Math.abs(z) > city.half - EDGE && z * dz > 0);
