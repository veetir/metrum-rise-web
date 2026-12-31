// SPDX-License-Identifier: GPL-3.0-or-later
/** Questions that follow the hand: one is on its way at a time, and of those that come meanwhile only the newest is asked. */
export class Newest<Q, A> {
  private under = false; private next: { q: Q } | undefined; private round = 0;
  private readonly put: (q: Q) => Promise<A>; private readonly told: (answer: A, q: Q) => void;
  constructor(put: (q: Q) => Promise<A>, told: (answer: A, q: Q) => void) { this.put = put; this.told = told; }
  ask(q: Q): void { if (this.under) this.next = { q }; else void this.go(q); }
  /** What is still on its way is not wanted any more. */
  forget(): void { this.round++; this.next = undefined; }
  private async go(q: Q): Promise<void> {
    const { round } = this; this.under = true;
    try { const answer = await this.put(q); if (round === this.round) this.told(answer, q); } finally {
      this.under = false; const { next } = this; this.next = undefined; if (next) void this.go(next.q);
    }
  }
}
