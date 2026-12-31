// SPDX-License-Identifier: GPL-3.0-or-later
/** The player on the e-scooter: what they ask of it, what is heard, and the eye behind them. It waits on its stand where they step off. */
import type { EScooterView } from '../render/e_scooter_view';
import type { Figure } from '../render/figure';
import type { City, Near } from './city';
import { RideEars, type Speaker } from './ears';
import { EScooter, LONG, TOP, WIDE, type Asked } from './e_scooter';
import type { FootEye } from './foot_eye';
import { lerp, wrap } from './sums';

export const SCOOTER = { name: 'E-scooter', paints: [] };
/** One steps on from this near; how far off the eye is, standing and at full pace; it is stood still under the second pace, braked over the first. */
export const STEP_ON = 1; const OUT = [1.1, 1.5] as const, BRAKED = 0.3, STILL = 0.4;

export class OnScooter {
  readonly scooter: EScooter; readonly ears: RideEars; /** It stands where the player left it. */ waits = false; /** The player wants off: it brakes first. */ stepping = false;
  readonly asked: Asked = { pedal: 0, turn: 0, lean: 0, hand: false, boost: false, hop: false }; private readonly view: EScooterView;
  constructor(city: City, speaker: Speaker, view: EScooterView) { this.view = view; this.ears = new RideEars(speaker); this.scooter = new EScooter(city, (what, by) => { if (what === 'kerb') this.ears.kerb(by); else if (what === 'sign') this.ears.sign(by); else this.ears.fell(); }); }

  begin(x: number, y: number, z: number, heading: number): void { this.waits = this.stepping = false; this.view.hide(); this.scooter.begin(x, y, z, heading); this.ears.prepare(); }
  park(): void { this.scooter.park(); this.waits = true; this.stepping = false; this.ears.end(); }
  drop(): void { if (this.scooter.ridden) this.scooter.park(); this.waits = this.stepping = false; this.view.hide(); this.ears.end(); }
  /** One frame; true once it stands still for a player who wants off. */
  ride(seconds: number, eye: FootEye, bell: boolean, cars: readonly Near[]): boolean {
    const { scooter: s, asked } = this;
    if (this.stepping) { asked.pedal = s.speed > BRAKED ? -1 : 0; asked.hop = false; if (Math.abs(s.speed) < STILL && !s.down && !s.airborne) return true; }
    const before = s.heading; asked.boost &&= asked.pedal > 0; s.advance(seconds, asked, cars); this.ears.follow(s, asked.pedal, bell);
    eye.carry(seconds, s.x, s.y, s.z, s.heading, wrap(s.heading - before), lerp(OUT[0], OUT[1], Math.min(Math.abs(s.speed) / TOP, 1.5))); return false;
  }
  draw(figure: Figure): void { if (this.scooter.ridden) this.view.update(this.scooter, figure); else if (this.waits) this.view.update(this.scooter, undefined); }
}
export const SIZE = [WIDE, LONG] as const;
