// SPDX-License-Identifier: GPL-3.0-or-later
/** A standing junction of the simulation, for its card: how it is shown on the map, and changes to its turn pockets, turns and crossings. */
import type { P2 } from '../roads/path.ts';
import type { Sim } from '../sim/sim.ts';
import type { JunctionHost, JunctionLook } from '../ui/cards/junction_card.ts';
import type { Attempt } from '../ui/cards/road_card.ts';
import type { Arm, Crossing, Lengths, Turns } from '../ui/cards/turns.ts';
import { draw, idOf, is, isOpen, offered, under, type Lane, type LaneId, type Turn } from './lanes.ts';
import { band, filled, finer } from './simbuild.ts';
import type { At, Tape } from './tape.ts';

/** A junction as the simulation tells of it. */
export interface Meeting { junction: number; at: P2; outline: P2[]; arms: (Arm & { line: P2[]; wide: number })[]; lengths: Lengths; lanes: Lane[]; turns: Turn[]; /** The player has set its turns. */ ruled: boolean; crossings: Crossing[] }
type Answer = Attempt & { done: boolean; lots?: P2[][] };
type Seen = (at: At) => readonly [number, number] | undefined;

/** Metres of a road shown when it is only pointed at. */
const POINTED = 40;
/** The first `long` metres of a line. */
export function start(line: readonly P2[], long: number): P2[] {
  const out: P2[] = [line[0]!]; let left = long;
  for (let i = 1; i < line.length && left > 0; i++) { const [a, b] = [line[i - 1]!, line[i]!], step = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!step) continue; const t = Math.min(left / step, 1); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); left -= step; }
  return out;
}

export class SimJunction implements JunctionHost {
  meeting: Meeting; /** Its roads have changed. */ told: (look: JunctionLook) => void = () => {}; /** What the player did, for its sound. */ deed: (sound: string) => void = () => {};
  private readonly sim: Sim; private readonly tape: Tape; private round = 0;
  /** The lane into the junction whose turns are being changed, and the one pointed at. */ private from: LaneId | undefined; private hover: LaneId | undefined; private size = 1; private last: Promise<unknown> = Promise.resolve();
  private shown: { arm?: Arm | undefined; to?: Turns | undefined; lots?: P2[][] | undefined; bad?: boolean } = {};
  constructor(sim: Sim, tape: Tape, meeting: Meeting) { this.sim = sim; this.tape = tape; this.meeting = meeting; this.mark(); }

  async attempt(arm: Arm, to: Turns): Promise<Attempt> {
    const round = ++this.round; this.mark(arm, to); const answer = await this.sim.ask<Answer>('junction_try', ...told(arm, to));
    if (round === this.round) this.mark(arm, to, answer.lots, Boolean(answer.why ?? answer.gone)); return answer;
  }
  async accept(arm: Arm, to: Turns): Promise<string | undefined> {
    this.round++; const answer = await this.sim.order<Answer>('junction_change', ...told(arm, to)); this.deed(answer.done ? 'world.road_place' : 'ui.error');
    if (!answer.done) return answer.why ?? 'No turn pocket fits here';
    await this.refresh(); return undefined;
  }
  point(arm?: Arm): void { this.mark(arm, arm && { left: arm.left, right: arm.right, long: Math.max(arm.long ?? 0, POINTED) }); }
  forget(): void { this.round++; this.mark(); }
  /** Asks again what comes together here; false when it is no more. */
  async refresh(): Promise<boolean> {
    const was = this.meeting, now = await this.sim.ask<Meeting | null>('junction_told', was.junction); if (this.meeting !== was) return true;
    if (!now || Math.hypot(now.at[0] - was.at[0], now.at[1] - was.at[1]) > 1) return false;
    if (JSON.stringify(now) !== JSON.stringify(was)) { this.meeting = now; this.told(now); this.mark(); }
    return true;
  }
  /** A click on a lane at a point of the screen: one that comes in is chosen, one that goes out is opened or closed to it. Beside them it lets go of the chosen one; false when there was none. */
  tap(seen: Seen, x: number, y: number, reach: number): boolean {
    const { meeting, from } = this, lane = under(offered(meeting, from), seen, x, y, reach); if (!lane) return this.drop();
    if (lane.in) { this.from = is(lane, from) ? undefined : idOf(lane); this.redraw(); return true; }
    const to = idOf(lane); void this.change(() => ['junction_turn', this.meeting.junction, ...from!, ...to, !isOpen(this.meeting, from!, to)]); return true;
  }
  /** Lets go of the chosen lane; false when there is none. */
  drop(): boolean { if (!this.from) return false; this.from = this.hover = undefined; this.redraw(); return true; }
  /** The pointer is there, or nowhere; whether it is on a lane. */
  over(seen: Seen, x: number, y: number, reach: number): boolean {
    const lane = under(offered(this.meeting, this.from), seen, x, y, reach);
    if (lane ? !is(lane, this.hover) : this.hover) { this.hover = lane && idOf(lane); this.redraw(); }
    return Boolean(lane);
  }
  /** Draws the arrows so many times larger, for a camera farther away. */
  scale(by: number): void { if (Math.abs(by - this.size) > 0.08) { this.size = by; this.redraw(); } }
  reset(): void { void this.change(() => ['junction_reset', this.meeting.junction]); }
  cross(edge: number, on: boolean): void { void this.change(() => ['junction_crossing', this.meeting.junction, edge, on]); }
  /** One change after the other, each asked of the junction as the one before left it. */
  private change(question: () => readonly [string, ...unknown[]]): Promise<unknown> {
    return this.last = this.last.then(async () => {
      const { done, why } = await this.sim.order<Answer>(...question()); this.deed(done ? 'world.road_place' : 'ui.error'); this.refused = done ? undefined : why;
      await this.refresh(); this.told(this.meeting);
    }).catch((e: unknown) => { console.error(e); this.refused = 'The simulation did not answer'; this.told(this.meeting); });
  }
  /** Why the last change was not made. */ refused: string | undefined;

  private mark(arm?: Arm, to?: Turns, lots: P2[][] = [], bad = false): void { this.shown = { arm, to, lots, bad }; this.redraw(); }
  private redraw(): void {
    const { tape, meeting, shown: { arm, to, lots = [], bad = false } } = this, { outline, arms } = meeting, on = arms.find(a => a === arm);
    if (this.from && !meeting.lanes.some(l => l.in && is(l, this.from))) this.from = undefined;
    tape.begin(); if (outline.length) tape.strip(band(finer([...outline, outline[0]!]), 0.35), 1.2);
    if (on) tape.strip(band(finer(start(on.line, to!.long)), on.wide / 2), 1.2); for (const lot of lots) tape.strip(filled(lot), 1.5);
    draw(tape, meeting, this.from, this.hover, this.size); tape.end(bad);
  }
}
const told = (arm: Arm, to: Turns) => [arm.edge, arm.end, to.left, to.right, to.long] as const;
