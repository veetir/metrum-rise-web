// SPDX-License-Identifier: GPL-3.0-or-later
/** The zoned land as the simulation packs it. */
import type { P2 } from '../roads/path.ts';

/** A parcel or a line, as the simulation packs it. */
interface Shape { look: number; use: number; points: P2[] }
/** A chunk's two numbers and its words. */
export type Chunked = readonly [x: number, z: number, words: readonly number[]];
export interface Plots { parcels: Shape[]; lines: Shape[] }
export function plotsOf(words: Uint32Array): Plots {
  const f = new Float32Array(words.buffer, words.byteOffset, words.length), all: Shape[] = [], parcels = words[0] ?? 0;
  for (let k = 1; k < words.length;) { const n = words[k + 2]!, points = Array.from({ length: n }, (_, i): P2 => [f[k + 3 + i * 2]!, f[k + 4 + i * 2]!]); all.push({ look: words[k]!, use: words[k + 1]!, points }); k += 3 + n * 2; }
  return { parcels: all.slice(0, parcels), lines: all.slice(parcels) };
}
/** The part of a line from one place on it to another, in metres. */
export function between(points: readonly P2[], from: number, to: number): P2[] {
  const out: P2[] = []; let gone = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, long = Math.hypot(b[0] - a[0], b[1] - a[1]), at = (s: number): P2 => { const t = (s - gone) / long; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
    if (long > 0 && gone + long > from && gone < to) { if (!out.length) out.push(at(Math.max(from, gone))); out.push(at(Math.min(to, gone + long))); }
    gone += long;
  }
  return out;
}
