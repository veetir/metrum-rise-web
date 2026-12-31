// SPDX-License-Identifier: GPL-3.0-or-later
/** Worked land as the simulation tells of it: areas by their corners, and the felled parts of forests as a picture of 16 m a texel. */
import type { P2 } from '../roads/path.ts';

/** What the land type is where grain stands; the game's own go to 14. */
export const GRAIN = 20;
/** The day of a felling is kept over this many days; above it the strips run along z. A felled part is bare for so many days. */
export const AGES = 128;
const BARE = 13, TEXEL = 16, PART = 4;
export type Box = [number, number, number, number];

/** 1 grain, 2 coal, 3 peat. `frame`: the way across its strips, how far along that they begin, and how long its longest side is. */
export interface Area { kind: number; frame: readonly number[]; corners: P2[]; box: Box; holds(x: number, z: number): boolean }
export function areasOf(w: Uint32Array): Area[] {
  const f = new Float32Array(w.buffer, w.byteOffset, w.length), all: Area[] = [];
  for (let k = 1; all.length < (w[0] ?? 0);) {
    const kind = w[k]!, n = w[k + 1]!, corners = Array.from({ length: n }, (_, i): P2 => [f[k + 6 + i * 2]!, f[k + 7 + i * 2]!]), xs = corners.map(p => p[0]), zs = corners.map(p => p[1]), box: Box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
    all.push({ kind, frame: [...f.subarray(k + 2, k + 6)], corners, box, holds: (x, z) => x >= box[0] && x <= box[2] && z >= box[1] && z <= box[3] && inside(corners, x, z) }); k += 6 + n * 2;
  }
  return all;
}
function inside(corners: readonly P2[], x: number, z: number): boolean {
  let is = false;
  for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) { const a = corners[i]!, b = corners[j]!; if (a[1] > z !== b[1] > z && x < a[0] + ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1])) is = !is; }
  return is;
}

/** How far inside the nearest area each texel lies, from `least` over `span` metres in the first byte, and the number of that area, from 1, in the second. */
export function edges(areas: readonly Area[], x0: number, z0: number, cell: number, wide: number, deep: number, least: number, span: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(wide * deep * 2);
  areas.forEach(({ corners, box }, at) => {
    const column = (x: number, by: number) => Math.min(Math.max(Math.floor((x - x0) / cell) + by, 0), wide - 1), row = (z: number, by: number) => Math.min(Math.max(Math.floor((z - z0) / cell) + by, 0), deep - 1), rim = Math.ceil(-least / cell);
    const sides = corners.map((a, i) => { const b = corners[(i + 1) % corners.length]!, dx = b[0] - a[0], dz = b[1] - a[1]; return [a[0], a[1], dx, dz, dx * dx + dz * dz || 1] as const; });
    for (let j = row(box[1], -rim); j <= row(box[3], rim); j++) for (let i = column(box[0], -rim); i <= column(box[2], rim); i++) {
      const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell; let near = Infinity;
      for (const [ax, az, dx, dz, square] of sides) { const t = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / square, 0), 1), a = ax + dx * t - x, b = az + dz * t - z; near = Math.min(near, a * a + b * b); }
      const far = Math.sqrt(near) * (inside(corners, x, z) ? 1 : -1), byte = Math.round(Math.min(Math.max((far - least) / span, 0), 1) * 255), k = (j * wide + i) * 2;
      if (byte > out[k]!) { out[k] = byte; out[k + 1] = at + 1; }
    }
  });
  return out;
}

/** The felled parts: a texel is 255 where the forest is cut, and has the day of that in its second byte. */
export interface Felled { wide: number; deep: number; box: Box; cell: number; bytes: Uint8Array<ArrayBuffer>; /** Rectangles that hold all of it, with room for its ragged edge. */ parts: Box[]; bare(x: number, z: number, day: number): boolean; /** The rectangle in which another was different, none when nothing was. */ since(was: Felled): Box[] }
export function felledOf(w: Uint32Array): Felled | undefined {
  if (!w.length) return undefined;
  const [wide, deep] = w as unknown as [number, number], [x0, z0] = new Float32Array(w.buffer, w.byteOffset + 8, 2) as unknown as [number, number], bytes = new Uint8Array(wide * deep * 2); bytes.set(new Uint8Array(w.buffer, w.byteOffset + 16, bytes.length));
  const box: Box = [x0, z0, x0 + wide * TEXEL, z0 + deep * TEXEL];
  const parts: Box[] = [], cut = (i: number, j: number) => { for (let b = j; b < Math.min(j + PART, deep); b++) for (let a = i; a < Math.min(i + PART, wide); a++) if (bytes[(b * wide + a) * 2]) return true; return false; };
  for (let j = 0; j < deep; j += PART) for (let i = 0; i < wide; i += PART) if (cut(i, j)) parts.push([x0 + (i - 1) * TEXEL, z0 + (j - 1) * TEXEL, x0 + (i + PART + 1) * TEXEL, z0 + (j + PART + 1) * TEXEL]);
  return {
    wide, deep, box, cell: TEXEL, bytes, parts,
    bare: (x, z, day) => { const i = Math.floor((x - x0) / TEXEL), j = Math.floor((z - z0) / TEXEL), k = (j * wide + i) * 2; return i >= 0 && j >= 0 && i < wide && j < deep && bytes[k]! > 127 && (day - bytes[k + 1]! % AGES + AGES) % AGES < BARE; },
    since: was => {
      if (was.wide !== wide || was.deep !== deep || was.box.some((v, k) => v !== box[k])) return [was.box, box];
      let i0 = wide, j0 = deep, i1 = -1, j1 = -1;
      for (let k = 0; k < bytes.length; k++) if (bytes[k] !== was.bytes[k]) { const i = (k >> 1) % wide, j = Math.floor((k >> 1) / wide); i0 = Math.min(i0, i); j0 = Math.min(j0, j); i1 = Math.max(i1, i); j1 = Math.max(j1, j); }
      return i1 < 0 ? [] : [[x0 + i0 * TEXEL, z0 + j0 * TEXEL, x0 + (i1 + 1) * TEXEL, z0 + (j1 + 1) * TEXEL]];
    },
  };
}
