// SPDX-License-Identifier: GPL-3.0-or-later
/** The terrain brush in the simulation's city: it alone moves the ground, and says what the brush leaves alone. */
import { Newest } from '../sim/newest.ts';
import type { Sim } from '../sim/sim.ts';
import { SHAPES, type Press } from '../world/terrain.ts';
import type { World } from '../world/world.ts';
import type { Digs } from './shaper.ts';

/** What the brush meets at a place. `kept`: a digit for each sample of a window of the map, 0 where the ground may move; only when it is another than `seen`. */
interface Met { level: number; moved: number; seen: number; kept?: { at: [i: number, j: number]; side: number; samples: string } }
type Place = readonly [x: number, z: number, radius: number, follow: boolean];

export class SimLand implements Digs {
  private readonly mask: Uint8Array; private window: { at: [number, number]; side: number } | undefined; private seen = -1; private level: number | undefined; private lifted = 0;
  private held: { radius: number } | undefined; private busy = false; private spent = 0; private to: readonly [number, number] = [0, 0]; private asked = ''; private count = 0;
  private readonly hover: Newest<Place, Met>; private readonly sim: Sim; private readonly world: World;
  constructor(sim: Sim, world: World) {
    this.sim = sim; this.world = world; this.mask = new Uint8Array(world.header.samples ** 2);
    this.hover = new Newest(q => sim.ask<Met>('land_at', ...q, this.seen), met => this.take(met));
  }

  aim(x: number, z: number, radius: number, follow: boolean): void {
    const at = `${x.toFixed(1)},${z.toFixed(1)},${radius},${follow}`, { count } = this.sim;
    if (this.held || (at === this.asked && Math.abs(count - this.count) < AGAIN)) return;
    this.asked = at; this.count = count; this.hover.ask([x, z, radius, follow]);
  }
  kept(): Uint8Array { return this.mask; }
  /** The height that Flatten takes. */
  yard(): number | undefined { return this.level; }
  moved(): number { return this.lifted; }

  press({ shape, radius, strength, x, z, ramp }: Press, follow: boolean): void {
    this.hover.forget(); this.held = { radius }; this.spent = this.lifted = 0; this.to = [x, z];
    void this.sim.order('land_press', x, z, radius, SHAPES.indexOf(shape), strength, follow, ...(ramp ?? []).flatMap(end => [end.x, end.y, end.z]));
  }
  work(x: number, z: number, seconds: number): void { this.spent += seconds; this.to = [x, z]; if (!this.busy) void this.dig(); }
  /** One piece of work is on its way at a time; what the hand does meanwhile is the next one. */
  private async dig(): Promise<void> {
    const { held, spent, to } = this; if (!held || spent <= 0) return;
    this.busy = true; this.spent = 0; const met = await this.sim.order<Met>('land_work', ...to, held.radius, spent, this.seen); this.busy = false;
    if (this.held === held) this.take(met);
  }
  async release(): Promise<string | undefined> {
    const { held, spent, to, sim } = this; if (!held) return undefined;
    this.held = undefined; this.asked = ''; if (spent > 0) void sim.order('land_work', ...to, held.radius, spent, this.seen);
    return (await sim.order<{ why: string | null }>('land_release')).why ?? undefined;
  }

  private take({ level, moved, seen, kept }: Met): void {
    this.level = level; this.lifted = moved; this.seen = seen; if (!kept) return;
    const { mask, window } = this; if (window) this.over(window, k => { mask[k] = 0; });
    this.window = kept; this.over(kept, (k, at) => { mask[k] = parseInt(kept.samples[at]!, 16); });
  }
  private over({ at: [i0, j0], side }: { at: [number, number]; side: number }, each: (k: number, at: number) => void): void {
    const n = this.world.header.samples;
    for (let j = Math.max(-j0, 0); j < side && j0 + j < n; j++) for (let i = Math.max(-i0, 0); i < side && i0 + i < n; i++) each((j0 + j) * n + i0 + i, j * side + i);
  }
}
/** States of the simulation between two questions about the same place. */
const AGAIN = 15;
