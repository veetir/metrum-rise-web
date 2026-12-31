// SPDX-License-Identifier: GPL-3.0-or-later
/** A vehicle tipping over its outer wheels: on the level the tyres let go first; a slope to that side, or a bank its wheels catch on as it slides, can take it past its balance. It lies on its side a while and rocks back. */
import { clamp, smoothstep } from './sums.ts';

const GRAVITY = 9.81;
/** The weight's height, a share of the vehicle's; and the share of what would tip it on the level that the tyres pull at most. */
const WEIGHT_UP = 0.42, TYRES_TIP = 0.8;
/** Wheels sliding this fast catch on ground this much steeper than what they stood on; at the second steepness they stop dead. Tipped by `LEFT` they are off the ground. */
const TRIPS = 5, SLOPE = [0.07, 0.2] as const, LEFT = 0.2, HELPLESS = 0.35;
const LIES_S = 1.6, RIGHTS = 3.2, RIGHTS_MOST = 2.2;
export interface Size { long: number; wide: number; high: number }

export class Tip {
  /** Radians it is tipped, to its right over zero. */ angle = 0;
  rate = 0;
  /** How fast the last fall ended, m/s. */ fell = 0;
  private side = 1; private lies = 0; private rights = false;

  reset(): void { this.angle = this.rate = this.lies = 0; this.rights = false; }
  /** Too far over to be driven. */
  get helpless() { return Math.abs(this.angle) > HELPLESS; }

  /** The wheels, sliding to the right, meet ground that rises `slope` more to the right than what they stand on. */
  trip(size: Size, track: number, slides: number, slope: number): void {
    const way = Math.sign(slides), rises = slope * way;
    if (Math.abs(slides) < TRIPS || rises < SLOPE[0] || Math.abs(this.angle) > LEFT || (this.angle !== 0 && Math.sign(this.angle) !== way)) return;
    this.side = way;
    const caught = Math.abs(slides) * size.high * WEIGHT_UP / inertia(size, track) * clamp((rises - SLOPE[0]) / (SLOPE[1] - SLOPE[0]), 0, 1);
    this.rate = Math.max(this.rate * way, caught) * way;
  }

  /** `lean` is the ground's to the right, `pull` the tyres' to the left in m/s². Says when it lands on its side or its wheels. */
  advance(seconds: number, size: Size, track: number, lean: number, pull: number, speed: number): 'side' | 'wheels' | undefined {
    const up = size.high * WEIGHT_UP, out = track / 2;
    if (this.angle === 0 && this.rate === 0) this.side = pull >= 0 ? 1 : -1;
    let tipped = this.angle * this.side, turning = this.rate * this.side;
    const over = tipped + lean * this.side;
    if (tipped >= Math.PI / 2 && !this.rights) { this.lies += seconds; this.rights = this.lies > LIES_S && Math.abs(speed) < 0.5; return undefined; }
    const most = TYRES_TIP * GRAVITY * out / up, push = clamp(pull * this.side, -most, most) * (1 - smoothstep(0.3, 0.8, tipped));
    let gains = (push * (up * Math.cos(over) + out * Math.sin(over)) - GRAVITY * (out * Math.cos(over) - up * Math.sin(over))) / inertia(size, track);
    if (this.rights && over > Math.atan2(out, up)) gains = -RIGHTS;
    turning += gains * seconds;
    if (this.rights) turning = Math.max(turning, -RIGHTS_MOST);
    tipped += turning * seconds;
    if (tipped <= 0) { this.fell = -turning * track; const was = this.angle; this.reset(); return was !== 0 ? 'wheels' : undefined; }
    let now: 'side' | undefined;
    if (tipped >= Math.PI / 2 && !this.rights) { tipped = Math.PI / 2; this.fell = turning * up * 2; turning = 0; this.lies = 0; now = 'side'; }
    this.angle = tipped * this.side; this.rate = turning * this.side;
    return now;
  }
}
/** What turning it over its outer wheels takes, for each kg. */
const inertia = (s: Size, track: number) => { const up = s.high * WEIGHT_UP; return up * up + track * track * 0.25 + (s.wide * s.wide + s.high * s.high) / 12; };
