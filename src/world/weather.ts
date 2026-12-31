// SPDX-License-Identifier: GPL-3.0-or-later
/** What the weather makes of the air, the light and the ground. The simulation says what weather it is; how the ground soaks and dries is looks alone, by the game's own times (godot/scripts/core/scene_lighting.gd). Knows of no drawing. */
import type { Sky } from '../sim/state.ts';

/** After how many metres the simulation's clouds begin anew, and after how many seconds its wind clock does. */
const PERIOD_M = 65536, PERIOD_S = 16384;
/** Seconds of the wind clock: rain soaks the ground, a soaked ground dries, hollows fill and empty; and how long the clouds stand open after a shower. */
const SOAK_S = 30, DRY_S = 240, FILL_S = 150, EMPTY_S = 480, CLEARING_S = 180, BOW_FADE_S = 20;
/** Rain from which the ground ends up wholly wet. */
const SOAKING = 0.35;
/** A weather the player picks comes over this many seconds of theirs, paused or not. */
const EASE_S = 1.1;
export const smooth = (a: number, b: number, x: number): number => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t, towards = (a: number, b: number, by: number) => a < b ? Math.min(a + by, b) : Math.max(a - by, b);
/** From `a` to `b` the short way round. */
const round = (a: number, b: number, period: number) => { const d = (b - a) % period; return d > period / 2 ? d - period : d < -period / 2 ? d + period : d; };

export class Weather {
  /** Share of the sky the clouds take, how thick they are, and the share of the high ice. */ coverage = 0.47; depth = 1.05; ice = 0.2;
  /** 0 dry, 1 a downpour. */ rain = 0;
  /** How wet the ground is, and how full its hollows are. */ wet = 0; pools = 0;
  /** How far a rainbow could be out. */ bow = 0;
  /** Metres added to a place before looking up the clouds, and the ice; they never begin anew, as what is drawn has periods of its own. */
  readonly clouds: [number, number] = [0, 0]; readonly high: [number, number] = [0, 0];
  /** Where the wind blows, times its speed over a fair day's; and the metres it has gone. */
  readonly wind: [number, number] = [1, 0]; readonly blown: [number, number] = [0, 0];
  /** Seconds the wind went on in this frame, and whether the light is other than before it. */ passed = 0; changed = true;
  /** The wind's own seconds, from 0 to `PERIOD_S`. */ clock = 0;
  private readonly from = [0, 0, 0, 0]; private opened = Infinity; private showery = false; private begun = false;

  /** The sky is a closed roof from 0 to 1. */ get deck(): number { return smooth(0.8, 1, this.coverage); }
  /** A roof as thick as a storm's. */ get storm(): number { return smooth(2.5, 4, this.depth); }
  /** The wind's speed over a fair day's. */ get gale(): number { return Math.hypot(this.wind[0], this.wind[1]); }

  /** Takes up the last two states of the simulation, `share` of the way from one to the other, `seconds` of the player's after the last time. */
  step(before: Sky, now: Sky, share: number, seconds: number): void {
    const fresh = !this.begun, lit = this.coverage + this.depth * 3 + this.rain * 7; this.begun = true;
    const at = (k: 'cloudsX' | 'cloudsZ' | 'highX' | 'highZ') => before[k] + round(before[k], now[k], PERIOD_M) * share, { from } = this, places = [at('cloudsX'), at('cloudsZ'), at('highX'), at('highZ')] as const;
    for (let i = 0; i < 4; i++) { const to = i < 2 ? this.clouds : this.high, axis = i & 1, by = fresh ? places[i]! : round(from[i]!, places[i]!, PERIOD_M); to[axis] = to[axis]! + by; if (i < 2 && !fresh) this.blown[axis] = this.blown[axis]! - by / 2; from[i] = places[i]!; }
    const clock = before.clock + round(before.clock, now.clock, PERIOD_S) * share, went = round(this.clock, clock, PERIOD_S), jumped = fresh || went < 0 || went > 5; this.clock = clock; this.passed = jumped ? 0 : went;
    this.shower(now, jumped);
    // The deck alone opens after a scheduled shower; the next one still comes as the schedule has it.
    const open = now.after ? 1 : this.opened < CLEARING_S ? smooth(0, BOW_FADE_S, this.opened) * (1 - smooth(CLEARING_S - BOW_FADE_S, CLEARING_S, this.opened)) : 0, ease = fresh ? 1 : 1 - Math.exp(-seconds / EASE_S);
    const to = (v: number, goal: number) => { const next = mix(v, goal, ease); return Math.abs(next - goal) < 1e-4 ? goal : next; };
    this.coverage = to(this.coverage, mix(now.coverage, Math.min(now.coverage, 0.53), open)); this.depth = to(this.depth, mix(now.depth, Math.min(now.depth, 1.35), open));
    this.ice = to(this.ice, now.ice); this.rain = to(this.rain, now.rain); this.wind[0] = to(this.wind[0], now.windX); this.wind[1] = to(this.wind[1], now.windZ);
    this.changed = fresh || lit !== this.coverage + this.depth * 3 + this.rain * 7;
    const soaked = smooth(0, SOAKING, now.rain), { passed } = this;
    if (now.after) this.wet = this.pools = 1;
    else if (jumped) this.wet = this.pools = soaked;
    else { this.wet = towards(this.wet, soaked, passed / (soaked > this.wet ? SOAK_S : DRY_S)); this.pools = towards(this.pools, soaked, passed / (soaked > this.pools ? FILL_S : EMPTY_S)); }
  }
  /** Follows how long ago a shower of the schedule's ended. */
  private shower(now: Sky, jumped: boolean): void {
    const automatic = now.chosen < 0;
    if (!automatic || now.rain > 0 || jumped) this.opened = Infinity; else if (this.showery) this.opened = 0; else this.opened += this.passed;
    this.showery = automatic && now.rain > 0;
    this.bow = jumped && !now.after ? 0 : towards(this.bow, now.after || this.opened < CLEARING_S - BOW_FADE_S ? 1 : 0, this.passed / BOW_FADE_S);
  }
}
