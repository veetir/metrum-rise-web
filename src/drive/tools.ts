// SPDX-License-Identifier: GPL-3.0-or-later
/** What the special vehicles do besides driving: brushes that are let down and turn, and a siren with its blue lights. */
import { eased, lerp, smoothstep, towards } from './sums.ts';

/** The brushes' turning, rad/s, how fast they come up to it and are let down, 1/s; how high they hang, and from where they sweep, metres. */
const TURN = 11, SPIN_UP = 3, LOWER = 5;
export const HANG = 0.2, SWEEPS = 0.03;
/** A beacon's turns a second. */
const BEAT = 1.5;

export class Tools {
  brushes = false; siren = false; /** The brushes are let down, or the siren is on. */ on = false;
  /** How fast the brushes turn, 0 to 1, how far they have turned, and how high they hang. */ turning = 0; angle = 0; lift = HANG; /** How much dirt the brushes meet, 0 to 1. */ meets = 0; private clock = 0;
  fit(brushes: boolean, siren: boolean): void { this.brushes = brushes; this.siren = siren; this.rest(); }
  /** Lifts and silences all at once, for a machine that nobody drives any more. */
  rest(): void { this.on = false; this.turning = 0; this.lift = HANG; }
  toggle(): void { this.on = !this.on; }
  /** Whether the brushes are on the ground. */
  get sweeping(): boolean { return this.brushes && this.on && this.lift < SWEEPS; }
  advance(seconds: number): void {
    this.clock = (this.clock + seconds * BEAT) % 1; if (!this.brushes) return;
    this.turning = towards(this.turning, this.on ? 1 : 0, SPIN_UP * seconds); this.angle = (this.angle + TURN * this.turning * seconds) % (Math.PI * 2); this.lift = lerp(this.lift, this.on ? 0 : HANG, eased(LOWER, seconds));
  }
  /** How brightly the beacons of a side, left 0 and right 1, shine: a quick rise and a softer fall, in turn. */
  flash(side: 0 | 1): number { if (!this.on) return 0; const t = (this.clock + side / 2) % 1; return smoothstep(0, 0.06, t) * (1 - smoothstep(0.2, 0.42, t)); }
}
