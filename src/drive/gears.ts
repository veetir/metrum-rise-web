// SPDX-License-Identifier: GPL-3.0-or-later
/** The engine and its automatic gears: what pulls the car, what the gauge shows and what the engine sounds like. Each gear has a speed at which the engine reaches its red line, and a change takes a moment without any pull. */
import { clamp, eased, lerp, towards } from './sums.ts';

/** Speed at the red line in each gear, m/s; the revs; and how long a change takes. */
const CAR = { tops: [13, 20.5, 28.5, 37, 46, 56], idle: 950, red: 7200, shift: 0.17 }, TRUCK = { tops: [4.5, 7.5, 11.5, 16, 21, 27], idle: 600, red: 2400, shift: 0.4 };
const FIRST_PULL = 1.2, LAST_PULL = 0.9;
/** Up at these shares of the red line, and down when the gear below would turn slower than these, pulling hard and hardly at all. */
const UP_HARD = 0.97, UP_SOFT = 0.55, DOWN_HARD = 0.78, DOWN_SOFT = 0.42, PAUSE_S = 0.35;
/** The clutch slips up to this share of the revs when the car starts to move. */
const CLUTCH = 0.42;
/** How fast the revs follow the wheels, and rise with nothing to pull, 1/s. */
const REV_RATE = 16, FREE_RATE = 5;

export class Gears {
  /** 1 and up; 0 is reverse. */ gear = 1;
  rpm = CAR.idle;
  /** How hard the engine pulls, 0 to 1. */ load = 0;
  /** Changes so far: the sound follows it. */ changes = 0;
  private kind = CAR; private shifting = 0; private pause = 0;
  get idle() { return this.kind.idle; }
  get red() { return this.kind.red; }

  fit(truck: boolean): void { this.kind = truck ? TRUCK : CAR; this.reset(); }
  reset(): void { this.gear = 1; this.rpm = this.idle; this.load = this.shifting = this.pause = 0; }

  /** One step; `slide` lets the driven wheels spin faster than the road, the handbrake opens the clutch. The pull is about 1 in the middle gears with the pedal down. */
  advance(seconds: number, speed: number, pedal: number, slide: number, handbrake: boolean): number {
    this.shifting = Math.max(this.shifting - seconds, 0); this.pause = Math.max(this.pause - seconds, 0);
    const pace = Math.abs(speed), { idle, red, tops } = this.kind;
    // Backwards from a standstill the brake is the accelerator.
    let gas = speed > -0.1 ? Math.max(pedal, 0) : 0;
    if (speed < -0.1 || (pedal < 0 && speed <= 0)) { this.gear = 0; gas = Math.max(-pedal, 0); } else if (this.gear === 0) this.gear = 1;
    this.choose(pace, gas, slide);
    let turning = pace / this.top(this.gear) * red * (1 + 0.22 * slide * gas), rate = REV_RATE;
    if (this.gear <= 1) turning = Math.max(turning, idle + (red - idle) * CLUTCH * gas);
    if (handbrake && slide < 0.5) { turning = idle + (red * 0.9 - idle) * gas; rate = FREE_RATE; }
    this.rpm = lerp(this.rpm, clamp(turning, idle, red), eased(rate, seconds));
    this.load = towards(this.load, this.shifting > 0 ? 0 : gas, seconds * 7);
    if (this.shifting > 0) return 0;
    const share = clamp(this.rpm / red, 0, 1) - 0.66;
    // Weak low down, strongest at two thirds of the revs.
    return this.load * lerp(FIRST_PULL, LAST_PULL, (Math.max(this.gear, 1) - 1) / (tops.length - 1)) * (1 - 1.1 * share * share);
  }
  private top(gear: number): number { return this.kind.tops[Math.max(gear, 1) - 1]!; }
  private choose(pace: number, gas: number, slide: number): void {
    if (this.gear < 1 || this.shifting > 0 || this.pause > 0) return;
    // A slide keeps its gear until the red line.
    const up = this.top(this.gear) * (slide > 0.5 ? UP_HARD : lerp(UP_SOFT, UP_HARD, gas));
    if (this.gear < this.kind.tops.length && pace > up && (gas > 0 || slide < 0.5)) this.shift(this.gear + 1);
    else if (this.gear > 1 && pace < this.top(this.gear - 1) * lerp(DOWN_SOFT, DOWN_HARD, gas)) this.shift(this.gear - 1);
  }
  private shift(to: number): void {
    const up = to > this.gear;
    this.gear = to; this.shifting = this.kind.shift; this.pause = this.kind.shift + PAUSE_S * (up ? 1 : 0.3); this.changes++;
  }
}
