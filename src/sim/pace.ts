// SPDX-License-Identifier: GPL-3.0-or-later
/** How many frames of the simulation are due, sixty to a second. One that cannot keep up falls behind its clock and never rushes to catch up. */
export const FRAME = 1000 / 60;
const LATE = 6;

export class Pace {
  private next: number;
  constructor(now: number) { this.next = now + FRAME; }
  /** Whether a frame is due, and counts it as run. */
  due(now: number): boolean {
    if (now < this.next) return false;
    this.next = Math.max(this.next + FRAME, now - LATE * FRAME); return true;
  }
  /** Milliseconds until the next. */
  wait(now: number): number { return Math.max(this.next - now, 0); }
}
