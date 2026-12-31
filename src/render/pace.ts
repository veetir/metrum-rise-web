// SPDX-License-Identifier: GPL-3.0-or-later
/** How sharp a picture the graphics card has time for. It goes by how long the card is at a frame, for a phone that saves its battery shows half the frames however easy they are. */
const STEPS = [1, 0.8] as const;
/** Milliseconds: a phone tells of a finished frame about one frame late, so 16 to 22 of them are none too many. */
const SLOW = 26, EASY = 22;

export class Pace {
  /** Of the full sharpness, across. */
  share: number = STEPS[0]; private step = 0; private slow = 0; private easy = 0; private patience = 8;
  /** A frame came and the card was at it so many milliseconds; true if the sharpness is another from now on. */
  told(took: number, seconds: number): boolean {
    this.slow = Math.max(this.slow + (took > SLOW ? seconds : -seconds), 0); this.easy = took < EASY ? this.easy + seconds : Math.max(this.easy - 4 * seconds, 0);
    let to = this.step;
    // Each time it was too much after all, it waits twice as long before it tries again.
    if (this.slow > 0.7 && to < STEPS.length - 1) { to++; this.patience *= 2; } else if (this.easy > this.patience && to > 0) to--;
    if (to === this.step) return false;
    this.step = to; this.slow = this.easy = 0; this.share = STEPS[to]!; return true;
  }
}
