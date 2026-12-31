// SPDX-License-Identifier: GPL-3.0-or-later
/** The kinds of road the menu has, as in the game. */
/** A strip of a road seen the way it is drawn. A `split` one is walked and cycled, the walking on its left when `ahead`. */
export interface Part { kind: 'walk' | 'lane' | 'shoulder' | 'path' | 'split' | 'median' | 'parking'; wide: number; ahead?: boolean; style?: 1 | 2 | 3; kerbed?: true }
export interface Kind { name: string; half: number; walk: number; shoulder: number; gravel: boolean; /** Lines on the asphalt: 0 none, 2 lanes parted by dashes, 3 edge lines too, 4 four lanes. */ paint: number; least: number;
  /** Its parts from left to right, where the numbers do not say all of it. */ parts?: readonly Part[];
  /** Lanes with the way it was drawn, and against it; none of either is a walkway. */ lanes: readonly [number, number]; /** Dollars a metre. */ price: number }
export const KINDS = {
  walkway: { name: 'Walkway', half: 1, walk: 0, shoulder: 0.1, gravel: false, paint: 0, least: 5, lanes: [0, 0], price: 3.75 },
  street: { name: '2-Lane Road', half: 3.5, walk: 2, shoulder: 0, gravel: false, paint: 2, least: 16, lanes: [1, 1], price: 15 },
  avenue: { name: '4-Lane Road', half: 7, walk: 3, shoulder: 0, gravel: false, paint: 4, least: 28, lanes: [2, 2], price: 27 },
  oneway: { name: 'One-Way 1L', half: 1.75, walk: 2, shoulder: 0, gravel: false, paint: 0, least: 14, lanes: [1, 0], price: 9 },
  oneway2: { name: 'One-Way 2L', half: 3.5, walk: 2.5, shoulder: 0, gravel: false, paint: 2, least: 16, lanes: [2, 0], price: 15 },
  gravel: { name: 'Gravel Road', half: 2.75, walk: 0, shoulder: 0.5, gravel: true, paint: 0, least: 14, lanes: [1, 1], price: 2.52 },
  country: { name: 'Country Road', half: 3.5, walk: 0, shoulder: 0.75, gravel: false, paint: 3, least: 28, lanes: [1, 1], price: 19.2 },
} satisfies Record<string, Kind>;
export const footpath = (k: Kind): boolean => k.lanes[0] + k.lanes[1] === 0;
export type KindId = keyof typeof KINDS;
/** One of the player's own. */
export type OwnId = `own:${number}`;
export type RoadId = KindId | OwnId;
export const outer = (k: Kind): number => k.half + k.walk + k.shoulder;
