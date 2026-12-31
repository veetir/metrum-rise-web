// SPDX-License-Identifier: GPL-3.0-or-later
/** What the car's own body is heard doing: springs that take a bump and let go, creaks as it twists, a floor that strikes or drags. It changes nothing in the drive. */
import { clamp, smoothstep } from './sums.ts';

/** A bump this deep on the springs is heard, and this deep is a firm one; `FULL` is as deep as they go, metres. */
const SOFT = 0.018, FIRM = 0.06, FULL = 0.11, STRIKES = 0.5, SPRING_REST = 0.16, CREAK_REST = 1.1, CREAKS_FROM = 0.035;
export type Heard = (what: string, strength: number) => void;

export class Frame {
  /** How hard the floor drags over the ground, 0 to 1. */ rub = 0;
  private y = 0; private pitch = 0; private lean = 0; private vy = 0; private vp = 0; private vl = 0;
  private springRest = 0; private creakRest = 0; private stopped = false; private deep = 0;
  private readonly say: Heard;
  constructor(say: Heard) { this.say = say; }
  reset(): void { this.rub = this.y = this.pitch = this.lean = this.vy = this.vp = this.vl = this.springRest = this.creakRest = this.deep = 0; this.stopped = false; }

  /** The body's height, pitch and lean on its springs, how deep the ground reaches into its floor in metres, and the pace. */
  advance(seconds: number, y: number, pitch: number, lean: number, buried: number, pace: number): void {
    this.springRest = Math.max(this.springRest - seconds, 0); this.creakRest = Math.max(this.creakRest - seconds, 0);
    const vy = (y - this.y) / seconds, vp = (pitch - this.pitch) / seconds, vl = (lean - this.lean) / seconds, atStop = y <= -FULL + 0.002;
    if (atStop && !this.stopped && -vy > STRIKES) this.say('body_bottom_out', clamp(-vy / 2.5, 0.3, 1));
    this.stopped = atStop;
    // The springs turn at the bottom of a bump, and at the top after a deep one.
    if (this.vy < 0 && vy >= 0) {
      const deep = -this.y;
      if (deep > SOFT && this.springRest === 0) { this.springRest = SPRING_REST; this.say(deep > FIRM ? 'body_spring_firm' : 'body_spring_soft', clamp(deep / (deep > FIRM ? FULL : FIRM), 0.2, 1)); }
      this.deep = Math.max(deep, 0);
    } else if (this.vy > 0 && vy <= 0) { if (this.deep > FIRM) this.say('body_rebound', clamp(this.deep / FULL, 0.3, 1)); this.deep = 0; }
    if (this.creakRest === 0) {
      const far = Math.max(this.vp * vp < 0 ? Math.abs(this.pitch) : 0, this.vl * vl < 0 ? Math.abs(this.lean) : 0);
      if (far > CREAKS_FROM) { this.creakRest = CREAK_REST; this.say('body_creak', clamp(far / 0.1, 0.3, 1)); }
    }
    this.rub = smoothstep(0.01, 0.06, buried) * smoothstep(0.4, 7, pace);
    this.y = y; this.pitch = pitch; this.lean = lean; this.vy = vy; this.vp = vp; this.vl = vl;
  }
}
