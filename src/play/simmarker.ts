// SPDX-License-Identifier: GPL-3.0-or-later
/** What is set on a road with one click: zebra crossings, roundabouts and turning circles. The simulation says what a click would do. */
import { Newest } from '../sim/newest.ts';
import type { Sim } from '../sim/sim.ts';
import type { RoadId } from '../roads/kinds.ts';
import { kindBy } from '../roads/own.ts';
import type { P2 } from '../roads/path.ts';
import type { Overlook } from './overlook.ts';
import { band, filled, finer } from './simbuild.ts';
import type { Tape } from './tape.ts';

export type MarkKind = 'zebra' | 'roundabout';
/** A diameter and its range, metres, and the lanes round it: none for a turning circle. */
interface Size { diameter: number; min: number; max: number; lanes: number }
interface Mark { done: boolean; bad: boolean; say: string; lines: P2[][]; half: number; lots: P2[][]; size: Size | null }
/** Metres that one step changes a diameter by, and the narrowest line that is seen, as a share of the distance. */
const STEP = 2, THIN = 0.002;
/** States of the simulation between two questions about the same place. */
const AGAIN = 15;

export class SimMarker {
  /** What the player did, for its sound. */ deed: (sound: string) => void = () => {};
  /** The size under the pointer is another now. */ sized: () => void = () => {};
  /** The road type drawn last: its lanes are what a ring on empty ground gets. */ road: RoadId = 'street';
  size: Size = { diameter: 36, min: 0, max: 0, lanes: 1 };
  private kind: MarkKind | undefined; private pointer: [number, number] | undefined; private stale = true; private seen = ''; private count = -1; private busy = false; /** Just built: nothing is said of the same place until the pointer moves. */ private rest = false;
  /** Diameters chosen for turning circles and for rings of one and two lanes; 0 is what the place suggests. */ private readonly chosen = [0, 0, 0];
  private readonly sim: Sim; private readonly view: Overlook; private readonly tape: Tape; private readonly near: Newest<P2, Mark>;
  constructor(sim: Sim, view: Overlook, tape: Tape) {
    this.sim = sim; this.view = view; this.tape = tape;
    this.near = new Newest(at => sim.ask<Mark>('mark_at', ...this.question(at)), mark => this.show(mark));
  }
  get on(): boolean { return Boolean(this.kind); }
  take(kind: MarkKind | undefined): void { if (this.kind) { this.near.forget(); this.tape.clear(); } this.kind = kind; this.rest = false; this.stale = true; }
  move(to: [number, number] | undefined): void { if (to?.[0] !== this.pointer?.[0] || to?.[1] !== this.pointer?.[1]) this.rest = false; this.pointer = to; this.stale = true; }
  change(): void { this.rest = false; this.stale = true; }
  /** Makes the ring larger or smaller, within what fits. */
  widen(steps: number): void {
    if (this.kind !== 'roundabout') return;
    const { size } = this, to = size.diameter + steps * STEP; this.chosen[size.lanes] = size.max > 0 ? Math.min(Math.max(to, size.min), size.max) : to; size.diameter = this.chosen[size.lanes]!; this.stale = true; this.sized();
  }
  async click(): Promise<void> {
    const at = this.aim(); if (!this.kind || !at || this.busy) return;
    this.near.forget(); this.busy = true;
    try {
      const { kind } = this, mark = await this.sim.order<Mark>('mark_click', ...this.question(at)); if (this.kind !== kind) return;
      this.rest = mark.done && kind === 'roundabout'; if (this.rest) this.tape.clear(); else this.show(mark); this.stale = true; this.deed(!mark.done ? 'ui.error' : kind === 'zebra' ? 'world.road_snap' : 'world.road_place');
    } finally { this.busy = false; }
  }
  update(): void {
    const { seen } = this.view, { count } = this.sim;
    if (!this.kind || this.busy || this.rest || (!this.stale && seen === this.seen && Math.abs(count - this.count) < AGAIN)) return;
    this.stale = false; this.seen = seen; this.count = count;
    const at = this.aim(); if (at) this.near.ask(at); else { this.near.forget(); this.tape.clear(); }
  }
  private question([x, z]: P2): (string | number)[] { return [this.kind!, x, this.height, z, Math.min(Math.max(...(kindBy(this.road)?.lanes ?? [1])), 2), ...this.chosen]; }
  private height = 0;
  private aim(): P2 | undefined { const hit = this.pointer && this.view.pick(...this.pointer); if (hit) this.height = hit.y; return hit && [hit.x, hit.z]; }
  private show(mark: Mark): void {
    if (!this.kind) return;
    const { tape } = this; tape.begin();
    for (const line of mark.lines) tape.strip(band(finer(line), Math.max(mark.half, tape.far * THIN)), 3.5);
    for (const lot of mark.lots) tape.strip(filled(lot), 1.5);
    tape.end(mark.bad); tape.say(mark.say, this.pointer, mark.bad);
    if (mark.size) { const { size } = this, now = mark.size; if (size.diameter !== now.diameter || size.lanes !== now.lanes || size.max !== now.max || size.min !== now.min) { this.size = now; this.sized(); } }
  }
}
