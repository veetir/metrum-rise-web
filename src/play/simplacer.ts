// SPDX-License-Identifier: GPL-3.0-or-later
/** Placing a building in the simulation's city: it says where the building would stand and why not, and it alone places it. */
import { Newest } from '../sim/newest.ts';
import type { Sim } from '../sim/sim.ts';
import { MODELS, modelOf, type Building } from '../buildings/site.ts';
import type { P2 } from '../roads/path.ts';
import type { Overlook } from './overlook.ts';
import type { Pending } from './simfields.ts';
import { lot } from './tape.ts';
import { apart, filled } from './simbuild.ts';
import type { Tape } from './tape.ts';

/** Where it would stand; without a place when no road is near. `notes`: what the place lacks, which refuses nothing. */
interface Would { good: boolean; why: string | null; price: number; x?: number; y?: number; z?: number; yaw?: number; takes?: number; lots?: P2[][]; notes?: string[] }

export class SimPlacer {
  /** The building in hand, by the simulation's name. */
  type: string | undefined; loose = false;
  /** What the player did, for its sound. */
  deed: (sound: string) => void = () => {};
  /** Shows the building where it would stand, or none. */
  show: (b: Building | undefined) => void = () => {};
  /** What was placed needs land of its own. */
  needs: (area: Pending) => void = () => {};
  /** Fingers work it: a tap says where it would stand, and only a word places it. */
  touch = false; private finger: P2 | undefined; private parked: P2 | undefined; private grip: P2 | undefined; private stands: P2 | undefined; private good = false;
  private pointer: P2 | undefined; private stale = true; private seen = ''; private count = 0; private busy = false;
  /** Where the pointer was at a click: until it leaves, nothing is said of the next one. */
  private after: P2 | undefined;
  private readonly spot: Newest<{ type: string; at: P2 }, Would>;
  private readonly sim: Sim; private readonly view: Overlook; private readonly tape: Tape;
  constructor(sim: Sim, view: Overlook, tape: Tape) {
    this.sim = sim; this.view = view; this.tape = tape;
    this.spot = new Newest(({ type, at }) => sim.ask<Would>('building_at', type, ...at), (would, { type }) => { if (type === this.type && !this.after) this.mark(type, would); });
  }

  move(to: P2 | undefined): void {
    if (this.touch) { this.finger = to ?? this.finger; if (to && this.grip) { const at = this.view.pick(to[0] + this.grip[0], to[1] + this.grip[1]); if (at) this.park([at.x, at.z]); } return; }
    this.pointer = to; this.stale = true;
  }
  private park(at: P2 | undefined): void { this.parked = at; this.good = false; this.stale = true; }
  /** What a word would do now. */
  get waits(): 'Build' | '' { return this.type && this.parked && this.good && !this.busy ? 'Build' : ''; }
  build(): void { if (this.waits) void this.place(this.type!, this.parked!); }
  /** Lets go of the place; false if there was none. */
  cancel(): boolean { if (!this.touch || !this.parked) return false; this.park(undefined); this.clear(); return true; }
  /** Whether a finger there takes hold of the building, and does not move the map. */
  grips(at: P2): boolean { return Boolean(this.type && this.parked && this.stands) && apart(this.view.project(...this.stands!), at) < HOLD; }
  press(): void { const { finger } = this; if (!this.touch || !finger || !this.grips(finger)) return; const p = this.view.project(...this.parked!); if (p) this.grip = [p[0] - finger[0], p[1] - finger[1]]; }
  change(): void { this.stale = true; }
  /** Puts down what is in hand. */
  finish(): void { if (this.type) { this.type = this.after = this.parked = this.grip = undefined; this.good = false; this.clear(); } }
  private clear(): void { this.stands = undefined; this.spot.forget(); this.show(undefined); this.tape.clear(); }
  private aim(): P2 | undefined { if (this.touch) return this.parked; const hit = this.pointer && this.view.pick(...this.pointer); return hit && [hit.x, hit.z]; }

  click(): void {
    if (this.touch) { if (this.grip) this.grip = undefined; else { const hit = this.finger && this.view.pick(...this.finger); if (hit && this.type && !this.busy) this.park([hit.x, hit.z]); } return; }
    const at = this.aim(); if (at && this.type && !this.busy) void this.place(this.type, at);
  }
  private async place(type: string, at: P2): Promise<void> {
    this.busy = true; this.spot.forget();
    const { placed, why, area } = await this.sim.order<{ placed: boolean; why: string | null; area?: Pending | null }>('building_place', type, ...at);
    this.busy = false; this.stale = true; this.deed(placed ? 'world.building_place' : 'ui.error');
    if (type !== this.type) { if (area) void this.sim.order('area_drop', area.id); return; }
    if (placed) { if (this.touch) this.parked = undefined; else this.after = this.pointer; this.good = false; this.clear(); if (area) this.needs(area); } else this.tape.say(sentence(why ?? ''), this.pointer, true);
  }

  update(): void {
    const { type, after, pointer } = this, { seen } = this.view, { count } = this.sim;
    if (!type || this.busy || (!this.stale && seen === this.seen && count - this.count < AGAIN)) return;
    if (this.touch) this.pointer = this.parked && this.view.project(...this.parked);
    this.stale = false; this.seen = seen; this.count = count;
    if (after && pointer && Math.hypot((pointer[0] - after[0]) * innerWidth, (pointer[1] - after[1]) * innerHeight) > 24) this.after = undefined;
    const at = this.aim();
    if (at && !this.after) this.spot.ask({ type, at }); else this.clear();
  }

  private mark(type: string, { good, why, price, x, y, z, yaw, takes = 0, lots = [], notes = [] }: Would): void {
    const { tape } = this, own = modelOf(type), b: Building | undefined = x !== undefined && MODELS[own] ? { uid: 0, type: own, x, z: z!, yaw: yaw!, level: y!, look: 0 } : undefined;
    this.stands = b && [b.x, b.z]; this.good = good; this.show(b); tape.begin(); if (b) lot(tape, b); if (good) for (const one of lots) tape.strip(filled(one), 1);
    tape.end(!good);
    tape.say(good ? [`$${Math.round(price).toLocaleString('en-US')}`, ...(takes ? [`Demolishes ${takes} building${takes === 1 ? '' : 's'}`] : []), ...notes.map(sentence)].join('\n') : sentence(why ?? ''), this.pointer, !good);
  }
}

const sentence = (words: string): string => words && words[0]!.toUpperCase() + words.slice(1);
/** States of the simulation between two questions about the same place. */
const AGAIN = 15;
/** So near, in pixels, a finger takes hold of the building. */
const HOLD = 64;
