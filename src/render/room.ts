// SPDX-License-Identifier: GPL-3.0-or-later
/** Free stretches of a buffer, in order. */
export class Room {
  private free: [number, number][] = []; private all = 0;
  reset(all: number): void { this.all = all; this.free = [[0, all]]; }
  /** Past the last number in use. */
  get end(): number { const last = this.free[this.free.length - 1]; return last && last[0] + last[1] === this.all ? last[0] : this.all; }
  take(many: number): number | undefined {
    const k = this.free.findIndex(f => f[1] >= many), f = this.free[k]; if (!f) return undefined;
    const at = f[0]; f[0] += many; f[1] -= many; if (!f[1]) this.free.splice(k, 1); return at;
  }
  give(at: number, many: number): void {
    let k = this.free.findIndex(f => f[0] > at); if (k < 0) k = this.free.length;
    const before = this.free[k - 1], after = this.free[k];
    if (before && before[0] + before[1] === at) { before[1] += many; if (after && after[0] === at + many) { before[1] += after[1]; this.free.splice(k, 1); } }
    else if (after && after[0] === at + many) { after[0] = at; after[1] += many; } else this.free.splice(k, 0, [at, many]);
  }
}
