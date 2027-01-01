// SPDX-License-Identifier: GPL-3.0-or-later
/** How sharp a picture the graphics card has time for, and how many: a phone kept at work slows down by more than half, and then loses its card. An even 30 a second is work it can go on with. It goes by how long the card is at a frame, for a phone that saves its battery shows half the frames however easy they are. */
const STEPS = [{ share: 1, half: false }, { share: 0.8, half: false }, { share: 0.8, half: true }] as const;
/** Milliseconds: a phone tells of a finished frame about one frame late, so 16 to 22 of them are none too many. */
const SLOW = 26, EASY = 22;

export class Pace {
  /** Of the full sharpness, across. */
  share: number = STEPS[0].share; /** Every other frame is left out. */ half = false; private step = 0; private slow = 0; private easy = 0; private patience = 8;
  /** A frame came and the card was at it so many milliseconds; true if the sharpness is another from now on. */
  told(took: number, seconds: number): boolean {
    this.slow = Math.max(this.slow + (took > SLOW ? seconds : -seconds), 0); this.easy = took < EASY ? this.easy + seconds : Math.max(this.easy - 4 * seconds, 0);
    let to = this.step;
    // Each time it was too much after all, it waits twice as long before it tries again.
    if (this.slow > 0.7 && to < STEPS.length - 1) { to++; this.patience *= 2; } else if (this.easy > this.patience && to > 0) to--;
    if (to === this.step) return false;
    const was = this.share; this.step = to; this.slow = this.easy = 0; ({ share: this.share, half: this.half } = STEPS[to]!); return this.share !== was;
  }
}
