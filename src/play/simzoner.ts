// SPDX-License-Identifier: GPL-3.0-or-later
/** The zoning hand in the simulation's city: the game's own rules say what a drag or a click would give, and the plots shown are the ones it cuts. */
import { Newest } from '../sim/newest.ts';
import type { Sim } from '../sim/sim.ts';
import type { P2 } from '../roads/path.ts';
import type { Chunked } from '../sim/plots.ts';
import type { Zoned } from '../render/zoned.ts';
import type { Use } from '../zoning/uses.ts';
import type { Overlook } from './overlook.ts';
import type { Tape } from './tape.ts';

/** The game's numbers of what can be zoned. */
export const VALUE: Readonly<Record<Use | 'erase', number>> = { erase: 0, home_low: 1, home_medium: 2, home_high: 3, shop_low: 4, shop_medium: 5, industrial: 7, keep_empty: 10 };
/** What a click or a drag would do; `chunks` only when they are others than those of the number asked with. */
interface Would { drag: boolean; good: boolean; say: string; lines: [look: number, points: P2[]][]; cut: number; chunks?: Chunked[] | null }
interface Done { written: boolean; click: boolean; reason: string | null; say: string; parcels: number }
type Question = readonly [block: boolean, value: number, x: number, z: number];

export class SimZoner {
  use: Use | 'erase' | undefined; by: 'street' | 'block' = 'street'; whole = false;
  /** What the player did, for its sound. */ deed: (sound: string) => void = () => {};
  private pointer: [number, number] | undefined; private stale = false; private seen = ''; private block = false; private count = 0; private held = false; private cut = 0; private why = ''; /** Its plots stay until the city has them itself. */ private waits = 0;
  private readonly hover: Newest<Question, Would | null>;
  private readonly sim: Sim; private readonly view: Overlook; private readonly tape: Tape; private readonly zoned: Zoned; private readonly settled: () => boolean;
  constructor(sim: Sim, view: Overlook, tape: Tape, zoned: Zoned, settled: () => boolean) {
    this.sim = sim; this.view = view; this.tape = tape; this.zoned = zoned; this.settled = settled;
    this.hover = new Newest(q => sim.ask<Would | null>('zone_at', ...q, this.cut), would => this.show(would));
  }

  open(on: boolean): void { this.zoned.show(on); }
  take(use: Use | 'erase' | undefined): void { if (this.use) this.stop(); this.use = use; this.stale = true; }
  move(to: [number, number] | undefined): void { if (to?.[0] !== this.pointer?.[0] || to?.[1] !== this.pointer?.[1]) this.why = ''; this.pointer = to; this.stale = true; }
  change(): void { this.stale = true; }

  press(): void {
    const q = this.question(); if (!q) return;
    this.held = true; this.waits = 0; this.hover.forget(); void this.sim.ask<Would | null>('zone_press', ...q, this.cut).then(would => { if (this.held) this.show(would); });
  }
  /** Puts a drag under way down; true when there was one. */
  cancel(): boolean { const had = this.held; if (had) this.stop(); return had; }
  release(): void { if (this.held) void this.write(); }

  private stop(): void { this.held = false; this.waits = 0; this.hover.forget(); this.clear(); void this.sim.ask('zone_stop'); this.stale = true; }
  private clear(): void { this.zoned.attempt(null); this.zoned.hold([], 0); this.cut = 0; this.tape.say('', undefined); }
  private aim(): P2 | undefined { const hit = this.pointer && this.view.pick(...this.pointer); return hit && [hit.x, hit.z]; }
  private question(): Question | undefined { const at = this.aim(); return at && this.use ? [this.by === 'block' || this.whole, VALUE[this.use], ...at] : undefined; }

  private async write(): Promise<void> {
    const at = this.aim(); this.held = false; if (!at) return this.stop();
    this.hover.forget(); const { written, reason, say } = await this.sim.order<Done>('zone_release', ...at);
    this.zoned.hold([], 0); this.stale = true;
    if (written) { this.waits = performance.now() + PATIENCE; this.deed('world.zone_paint'); } else { this.clear(); if (reason) { this.why = say || reason; this.deed('ui.error'); this.tape.say(this.why, this.pointer, true); } }
  }

  update(): void {
    if (this.waits && (this.settled() || performance.now() > this.waits)) { this.waits = 0; this.zoned.attempt(null); this.cut = 0; this.stale = true; }
    if (!this.use || this.waits) return;
    const { seen } = this.view, { count } = this.sim, block = this.by === 'block' || this.whole;
    if (!this.stale && seen === this.seen && block === this.block && Math.abs(count - this.count) < AGAIN) return;
    this.stale = false; this.seen = seen; this.count = count; this.block = block;
    const q = this.question(); if (q) this.hover.ask(q); else if (!this.held) { this.hover.forget(); this.clear(); }
  }
  private show(would: Would | null): void {
    if (!would || !this.use || this.waits) return;
    const { say, lines, cut, chunks, good } = would; if (chunks !== undefined) this.zoned.attempt(chunks); this.cut = cut;
    this.zoned.hold(lines, VALUE[this.use]); if (!this.why) this.tape.say(say.replace(' · ', ', '), this.pointer, !good);
  }
}
/** States of the simulation between two questions about the same place. */
const AGAIN = 15;
/** Milliseconds until its plots go whether or not the city has them. */
const PATIENCE = 3000;
