// SPDX-License-Identifier: GPL-3.0-or-later
/** A value the player sets and the simulation keeps, whose answers come later. */
let moments = 0;
/** A mark in time: later ones are larger. */
export const moment = () => ++moments;

export class Wish {
  /** While the player holds the slider, the simulation's value waits. */
  held = false; shown = NaN;
  private known = NaN; private next: number | undefined; private asking = false; private settled = 0;
  private readonly send: (value: number) => Promise<boolean>; private readonly show: (value: number) => void; private readonly refused: (why: string) => void;
  constructor(send: (value: number) => Promise<boolean>, show: (value: number) => void, refused: (why: string) => void) { this.send = send; this.show = show; this.refused = refused; }

  /** The simulation's value, from an answer asked for at `asked`; one asked for before the last change was settled is out of date. */
  follow(value: number, asked: number): void {
    if (this.asking || asked < this.settled) return;
    this.known = value;
    if (!this.held) this.put(value);
  }
  /** The player's value. Only the newest is sent once the last answer is there. */
  set(value: number): void { this.put(value); this.next = value; if (!this.asking) void this.settle(); }

  private put(value: number): void { if (value !== this.shown) this.show(this.shown = value); }
  private async settle(): Promise<void> {
    this.asking = true;
    while (this.next !== undefined) {
      const value = this.next; this.next = undefined;
      const why = await this.send(value).then(done => (done ? '' : 'The city did not accept this change'), () => 'The city did not answer');
      if (!why) this.known = value; else if (this.next === undefined) { this.put(this.known); this.refused(why); }
    }
    this.asking = false; this.settled = moment();
  }
}
