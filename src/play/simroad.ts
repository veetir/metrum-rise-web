// SPDX-License-Identifier: GPL-3.0-or-later
/** A standing road of the simulation, for its card: how it is shown on the map, and its change to another type. */
import type { Kind, RoadId } from '../roads/kinds.ts';
import { kindBy, roadIds } from '../roads/own.ts';
import type { P2 } from '../roads/path.ts';
import type { Sim } from '../sim/sim.ts';
import type { Attempt, RoadHost, RoadLook } from '../ui/cards/road_card.ts';
import { band, filled, finer, typed } from './simbuild.ts';
import type { Tape } from './tape.ts';

/** A road as the simulation tells of it. */
export interface Told { edge: number; type: string | null; name: string; lanes: [number, number]; /** Of the carriageway. */ width: number; walk: number; wide: number; gravel: boolean; speed: number; long: number; line: P2[] }
type Answer = Attempt & { done: boolean; lots?: P2[][] };

export function lookOf(road: Told): RoadLook {
  const kind = roadIds().find(k => typed(k) === road.type), { lanes, width, walk, gravel, name } = road;
  const look: Kind = kind ? kindBy(kind)! : { name, half: width / 2, walk, shoulder: walk ? 0 : 0.75, gravel, paint: lanes[0] + lanes[1] > 2 ? 4 : 2, least: 0, lanes, price: 0 };
  return { kind, look, wide: road.wide, long: road.long, speed: road.speed };
}
/** The point halfway along. */
export function middle(line: readonly P2[]): P2 {
  const long = (i: number) => Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]); let left = 0; for (let i = 1; i < line.length; i++) left += long(i) / 2;
  for (let i = 1; i < line.length; i++) { const step = long(i); if (left <= step && step > 0) { const [a, b] = [line[i - 1]!, line[i]!], t = left / step; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; } left -= step; }
  return line[0]!;
}
/** Metres a road's middle may be off and the road still be the same one: numbers are given again after a road has gone. */
const SAME = 1;

export class SimRoad implements RoadHost {
  road: Told; /** The road has become another. */ told: (road: RoadLook) => void = () => {}; /** What the player did, for its sound. */ deed: (sound: string) => void = () => {};
  private readonly sim: Sim; private readonly tape: Tape; private round = 0;
  constructor(sim: Sim, tape: Tape, road: Told) { this.sim = sim; this.tape = tape; this.road = road; this.mark(); }

  /** Whether the road goes from the far side to the near one, seen with `yaw`. */
  against(yaw: number): boolean { const { line } = this.road, [a, b] = [line[0]!, line.at(-1)!]; return (b[0] - a[0]) * Math.sin(yaw) + (b[1] - a[1]) * Math.cos(yaw) > 0; }
  async attempt(kind: RoadId): Promise<Attempt> {
    const { road } = this, round = ++this.round, answer = await this.sim.ask<Answer>('edge_try', road.edge, typed(kind));
    if (round === this.round && road === this.road) this.mark(answer.lots, Boolean(answer.why ?? answer.gone)); return answer;
  }
  async accept(kind: RoadId): Promise<string | undefined> {
    this.round++; const answer = await this.sim.order<Answer>('edge_change', this.road.edge, typed(kind)); this.deed(answer.done ? 'world.road_place' : 'ui.error');
    if (!answer.done) return answer.why ?? 'This road cannot change its type';
    await this.refresh(); return undefined;
  }
  forget(): void { this.round++; this.mark(); }
  /** Asks again what the road is; false when it is no more. */
  async refresh(): Promise<boolean> {
    const was = this.road, now = await this.sim.ask<Told | null>('edge_told', was.edge); if (this.road !== was) return true;
    if (!now) return false;
    const [a, b] = [middle(was.line), middle(now.line)]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) > SAME) return false;
    if (now.type !== was.type || now.wide !== was.wide || now.speed !== was.speed || Math.abs(now.long - was.long) > 0.5) { this.road = now; this.mark(); this.told(lookOf(now)); }
    return true;
  }
  private mark(lots: P2[][] = [], bad = false): void {
    const { tape, road } = this; tape.begin(); tape.strip(band(finer(road.line), road.wide / 2), 1.2); for (const lot of lots) tape.strip(filled(lot), 1.5); tape.end(bad);
  }
}
