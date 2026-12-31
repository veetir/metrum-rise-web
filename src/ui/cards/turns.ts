// SPDX-License-Identifier: GPL-3.0-or-later
/** The lanes for turning on one road into a junction, as the player is changing them. */

/** One road into the junction. */
export interface Arm { edge: number; /** It ends at the junction, rather than begins there. */ end: boolean; /** Where it comes from, degrees clockwise from north. */ bearing: number; name: string; left: boolean; right: boolean; /** Metres of its pocket, if it has one. */ long: number | null; /** Why it can have none. */ no_left: string | null; no_right: string | null }
/** A road at the junction that can have a crossing, and whether it has. */
export interface Crossing { edge: number; bearing: number; name: string; on: boolean }
/** Metres: least, most, a step, and what a new one gets. */
export type Lengths = readonly [number, number, number, number];
export interface Turns { left: boolean; right: boolean; long: number }

const SIDES = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;
export const from = (bearing: number): string => `From ${SIDES[((Math.round(bearing / 45) % 8) + 8) % 8]}`;

export const standing = (arm: Arm, lengths: Lengths): Turns => ({ left: arm.left, right: arm.right, long: arm.long ?? lengths[3] });
/** Whether something would be another than it is; the length of none is no change. */
export function changed(arm: Arm, to: Turns, lengths: Lengths): boolean {
  const is = standing(arm, lengths); return to.left !== is.left || to.right !== is.right || ((to.left || to.right) && Math.round(to.long) !== Math.round(is.long));
}
/** One step longer or shorter, on the simulation's steps; nothing past an end. */
export function stepped(long: number, way: 1 | -1, [least, most, step]: Lengths): number | undefined {
  const to = (way > 0 ? Math.floor(long / step + 1e-6) + 1 : Math.ceil(long / step - 1e-6) - 1) * step; return to < least || to > most ? undefined : to;
}
/** Why a side cannot be pressed; one that is there can always be taken away. */
export const barred = (arm: Arm, side: 'left' | 'right'): string | undefined => (arm[side] ? undefined : arm[`no_${side}`] ?? undefined);

/** The roads at a junction clockwise from north, each with what can be changed on it. */
export function rows(arms: readonly Arm[], crossings: readonly Crossing[]): { arm?: Arm; crossing?: Crossing; bearing: number; name: string }[] {
  const left = [...crossings], all = arms.map(arm => { const i = left.findIndex(c => c.edge === arm.edge); return { arm, bearing: arm.bearing, name: arm.name, ...(i >= 0 ? { crossing: left.splice(i, 1)[0]! } : {}) }; });
  return [...all, ...left.map(crossing => ({ crossing, bearing: crossing.bearing, name: crossing.name }))].sort((a, b) => a.bearing - b.bearing);
}
/** What is said of lanes that lead nowhere. */
export const stranded = (n: number): string | undefined => (n ? `${n} lane${n === 1 ? ' has' : 's have'} no turn` : undefined);
