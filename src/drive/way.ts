// SPDX-License-Identifier: GPL-3.0-or-later
/** The way that a job leads along: its points, close together and round at the corners, and how far along it the car is. */
export type Spot = readonly [x: number, y: number, z: number];
/** Metres between two points; how often each is drawn towards its neighbours. */
const STEP = 1.5, PASSES = 4, /** Points looked at around the last nearest one. */ NEAR = 40;
/** The most points there is room for: over 12 km. */
export const ROOM = 8192;

export class Way {
  /** x, y, z of each point. */ readonly points = new Float32Array(ROOM * 3); n = 0;
  /** Changes with every new way. */ round = 0;
  private near = 0;
  get length(): number { return Math.max(this.n - 1, 0) * this.step; } /** Metres between its points. */ step = STEP;
  /** Metres along it to the car. */ get done(): number { return this.near * this.step; }
  get left(): number { return this.length - this.done; }

  clear(): void { if (this.n) this.round++; this.n = this.near = 0; }
  lay(corners: readonly Spot[]): void {
    this.clear(); let whole = 0;
    for (let i = 1; i < corners.length; i++) whole += Math.hypot(corners[i]![0] - corners[i - 1]![0], corners[i]![2] - corners[i - 1]![2]);
    if (whole < 0.5) return;
    const { points: p } = this, n = this.n = Math.min(Math.max(Math.round(whole / STEP) + 1, 2), ROOM); this.step = whole / (n - 1); this.round++;
    let at = 0, from = 0, long = 0;
    for (let i = 0; i < n; i++) {
      const goal = Math.min(i * this.step, whole);
      while (at < corners.length - 1 && (long = Math.hypot(corners[at + 1]![0] - corners[at]![0], corners[at + 1]![2] - corners[at]![2])) + from < goal - 1e-4) { from += long; at++; }
      const a = corners[Math.min(at, corners.length - 1)]!, b = corners[Math.min(at + 1, corners.length - 1)]!, s = long > 0 ? Math.min((goal - from) / long, 1) : 0;
      for (let k = 0; k < 3; k++) p[i * 3 + k] = a[k]! + (b[k]! - a[k]!) * s;
    }
    for (let pass = 0; pass < PASSES; pass++) { let x = p[0]!, z = p[2]!; for (let i = 1; i < n - 1; i++) { const o = i * 3, nx = (x + 2 * p[o]! + p[o + 3]!) / 4, nz = (z + 2 * p[o + 2]! + p[o + 5]!) / 4; x = p[o]!; z = p[o + 2]!; p[o] = nx; p[o + 2] = nz; } }
  }
  /** Moves along with the car; metres that it is off the way, Infinity without one. */
  follow(x: number, z: number): number {
    const { points: p, n } = this; if (n < 2) return Infinity;
    let best = Infinity, near = this.near;
    for (let i = Math.max(this.near - NEAR, 0); i < Math.min(this.near + NEAR, n); i++) { const d = Math.hypot(p[i * 3]! - x, p[i * 3 + 2]! - z); if (d < best) { best = d; near = i; } }
    this.near = near; return best;
  }
}
