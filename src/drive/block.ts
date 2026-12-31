// SPDX-License-Identifier: GPL-3.0-or-later
/** A model's triangles sorted into squares of the ground, so that a line through it meets few of them. */
import type { Triangles } from './model.ts';

/** Metres of a square, and how many a side at most. */
const SIDE = 1, MOST = 64;

export class Block {
  private readonly t: Triangles; private readonly x: number; private readonly z: number; private readonly side: number; private readonly wide: number; private readonly deep: number;
  /** Where each square's triangles begin in `list`. */ private readonly first: Uint32Array; private readonly list: Uint32Array;
  constructor(t: Triangles) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < t.length; i += 3) { x0 = Math.min(x0, t[i]!); x1 = Math.max(x1, t[i]!); z0 = Math.min(z0, t[i + 2]!); z1 = Math.max(z1, t[i + 2]!); }
    if (!t.length) x0 = z0 = x1 = z1 = 0;
    this.t = t; this.x = x0; this.z = z0; const side = this.side = Math.max(SIDE, (x1 - x0) / MOST, (z1 - z0) / MOST); this.wide = Math.floor((x1 - x0) / side) + 1; this.deep = Math.floor((z1 - z0) / side) + 1;
    const first = this.first = new Uint32Array(this.wide * this.deep + 1), each = (put: (square: number, i: number) => void) => {
      for (let i = 0; i < t.length; i += 9) {
        const u0 = this.column(Math.min(t[i]!, t[i + 3]!, t[i + 6]!)), u1 = this.column(Math.max(t[i]!, t[i + 3]!, t[i + 6]!)), v0 = this.row(Math.min(t[i + 2]!, t[i + 5]!, t[i + 8]!)), v1 = this.row(Math.max(t[i + 2]!, t[i + 5]!, t[i + 8]!));
        for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) put(v * this.wide + u, i);
      }
    };
    each(square => { first[square + 1]!++; }); for (let k = 1; k < first.length; k++) first[k]! += first[k - 1]!;
    const list = this.list = new Uint32Array(first[first.length - 1]!), at = first.slice(); each((square, i) => { list[at[square]!++] = i; });
  }
  private column(x: number): number { return Math.min(Math.max(Math.floor((x - this.x) / this.side), 0), this.wide - 1); }
  private row(z: number): number { return Math.min(Math.max(Math.floor((z - this.z) / this.side), 0), this.deep - 1); }

  /** The share of the way from a to b before its first triangle, `least` when none is nearer than that. */
  meet(ax: number, ay: number, az: number, bx: number, by: number, bz: number, least: number): number {
    const { t, x, z, side, wide, deep, first, list } = this, dx = bx - ax, dy = by - ay, dz = bz - az;
    if (Math.max(ax, bx) < x || Math.min(ax, bx) > x + wide * side || Math.max(az, bz) < z || Math.min(az, bz) > z + deep * side) return least;
    const u0 = this.column(Math.min(ax, bx)), u1 = this.column(Math.max(ax, bx)), v0 = this.row(Math.min(az, bz)), v1 = this.row(Math.max(az, bz)), long = Math.hypot(dx, dz) || 1, reach = side * 0.71;
    for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) {
      // Only squares that the line goes over.
      if (u1 > u0 && v1 > v0 && Math.abs((x + (u + 0.5) * side - ax) * dz - (z + (v + 0.5) * side - az) * dx) / long > reach) continue;
      for (let k = first[v * wide + u]!, end = first[v * wide + u + 1]!; k < end; k++) {
        const i = list[k]!, px = t[i]!, py = t[i + 1]!, pz = t[i + 2]!, ex = t[i + 3]! - px, ey = t[i + 4]! - py, ez = t[i + 5]! - pz, fx = t[i + 6]! - px, fy = t[i + 7]! - py, fz = t[i + 8]! - pz;
        const hx = dy * fz - dz * fy, hy = dz * fx - dx * fz, hz = dx * fy - dy * fx, d = ex * hx + ey * hy + ez * hz; if (Math.abs(d) < 1e-9) continue;
        const sx = ax - px, sy = ay - py, sz = az - pz, a = (sx * hx + sy * hy + sz * hz) / d; if (a < 0 || a > 1) continue;
        const qx = sy * ez - sz * ey, qy = sz * ex - sx * ez, qz = sx * ey - sy * ex, b = (dx * qx + dy * qy + dz * qz) / d; if (b < 0 || a + b > 1) continue;
        const s = (fx * qx + fy * qy + fz * qz) / d; if (s >= 0 && s < least) least = s;
      }
    }
    return least;
  }
}
