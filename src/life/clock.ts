// SPDX-License-Identifier: GPL-3.0-or-later
/** The city's clock, as in the game: at 1x a second is a minute. Sun, growth, cars and people go by it; water, wind and the camera do not. */
export const SPEEDS = [0, 0.5, 1, 2, 4, 8, 16, 32] as const;
const DAY = 1440, START = 7.5 * 60;

export class Clock {
  /** Minutes since the first day began. A new city waits at half past seven. */
  minutes: number; speed = 0;
  constructor(minutes = START) { this.minutes = Number.isFinite(minutes) && minutes >= 0 ? minutes : START; }
  get hour(): number { return (this.minutes % DAY) / 60; }
  /** Turns the clock to an hour of the same day. */
  set hour(h: number) { this.minutes = Math.floor(this.minutes / DAY) * DAY + (((h % 24) + 24) % 24) * 60; }
  /** Goes on by real seconds and gives the city's own, which are 0 while it is paused. */
  step(seconds: number): number { const on = seconds * this.speed; this.minutes += on; return on; }
  toggle(): void { this.speed = this.speed > 0 ? 0 : 1; }
  /** To the next speed, up (1) or down (-1). */
  change(by: 1 | -1): void { this.speed = SPEEDS[Math.min(Math.max(SPEEDS.indexOf(this.speed as 1) + by, 0), SPEEDS.length - 1)]!; }
  /** "Day 1 07:30" */
  get text(): string { const m = Math.floor(this.minutes + 0.01), two = (n: number) => String(n).padStart(2, '0'); return `Day ${Math.floor(m / DAY) + 1} ${two(Math.floor(m / 60) % 24)}:${two(m % 60)}`; }
  get pace(): string { return this.speed ? `${this.speed}x` : 'Paused'; }
}
