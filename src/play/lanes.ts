// SPDX-License-Identifier: GPL-3.0-or-later
/** The lanes of a junction and the turns between them, as they lie on the road to be chosen. */
import { band, finer } from './simbuild.ts';
import type { At, Ink, Tape } from './tape.ts';

/** A place on the road, at its height. */
type Spot = readonly [x: number, z: number, y: number];
/** A lane by its road and its number there. */
export type LaneId = readonly [edge: number, lane: number];
export interface Lane { edge: number; lane: number; /** It comes into the junction. */ in: boolean; /** Where it meets the junction, and the way it is driven. */ at: Spot; way: readonly [number, number]; /** The player's turns leave it none. */ stuck: boolean }
export interface Turn { from: LaneId; to: LaneId; line: At[] }
export interface Lanes { lanes: readonly Lane[]; turns: readonly Turn[] }

const CHOSEN: Ink = [1, 1, 1], OPEN: Ink = [0.12, 0.6, 0.75], STUCK: Ink = [1, 0.3, 0], SHUT: Ink = [0.06, 0.08, 0.09];
/** Metres from the junction to the middle of a lane's arrow, half its length and half its width. */
const BACK = 3.2, LONG = 2.1, WIDE = 1.25;

export const is = (lane: Lane, id: LaneId | undefined): boolean => id !== undefined && lane.edge === id[0] && lane.lane === id[1];
export const idOf = (lane: Lane): LaneId => [lane.edge, lane.lane];
const same = (a: LaneId, b: LaneId) => a[0] === b[0] && a[1] === b[1];
export const isOpen = ({ turns }: Lanes, from: LaneId, to: LaneId): boolean => turns.some(t => same(t.from, from) && same(t.to, to));
/** The middle of a lane's arrow: on the lane, just outside the junction. */
export function middle({ at: [x, z, y], way: [dx, dz], in: comes }: Lane): Spot { const by = comes ? -BACK : BACK; return [x + dx * by, z + dz * by, y]; }
/** The lanes that can be chosen now: those that come in, and with one of them chosen those it may lead to. */
export const offered = ({ lanes }: Lanes, from: LaneId | undefined): Lane[] => lanes.filter(l => l.in || from !== undefined);

/** The lane nearest to a point of the screen within `reach` of it; `seen` puts a place on the screen. */
export function under(lanes: readonly Lane[], seen: (at: At) => readonly [number, number] | undefined, x: number, y: number, reach: number): Lane | undefined {
  let found: Lane | undefined, least = reach;
  for (const lane of lanes) { const p = seen(middle(lane)); if (!p) continue; const far = Math.hypot(p[0] - x, p[1] - y); if (far < least) { least = far; found = lane; } }
  return found;
}

/** An arrow lying on its lane, `by` times its size. */
function arrow(tape: Tape, lane: Lane, by: number, ink: Ink, strength: number): void {
  const [x, z, y] = middle(lane), [dx, dz] = lane.way, at = (along: number, side: number): At => [x + dx * along * by - dz * side * by, z + dz * along * by + dx * side * by, y];
  tape.strip([[at(-LONG, -WIDE * 0.36), at(-LONG, WIDE * 0.36)], [at(0, -WIDE * 0.36), at(0, WIDE * 0.36)]], strength, ink); tape.strip([[at(0, -WIDE), at(0, WIDE)], [at(LONG, 0), at(LONG, 0)]], strength, ink);
}
const way = (tape: Tape, line: readonly At[], half: number, ink: Ink, strength: number) => tape.strip(band(finer(line, 1.5), half), strength, ink);

/** Draws the lanes on offer and the turns that are open, those of `from` alone when it is chosen. `hover` is the lane pointed at, `by` the arrows' size. */
export function draw(tape: Tape, all: Lanes, from: LaneId | undefined, hover: LaneId | undefined, by: number): void {
  for (const t of all.turns) if (!from || same(t.from, from)) way(tape, t.line, from ? 0.4 : 0.14, OPEN, from || hover && same(t.from, hover) ? 0.95 : 0.6);
  for (const lane of offered(all, from)) {
    const on = is(lane, hover), chosen = is(lane, from), open = lane.in ? !from : isOpen(all, from!, idOf(lane));
    // A dark rim, so that it is seen on snow as well as on asphalt.
    arrow(tape, lane, by * (on ? 1.4 : 1.22), chosen || on ? CHOSEN : SHUT, 0.8);
    arrow(tape, lane, by, chosen ? CHOSEN : lane.stuck ? STUCK : open ? OPEN : SHUT, lane.in && from && !chosen ? 0.45 : 0.95);
  }
}
