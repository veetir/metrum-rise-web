// SPDX-License-Identifier: GPL-3.0-or-later
/** Hedges: pieces a metre long that lie end to end. */
import { HEDGE, NUMBERS, read, squaresIn, type Plant, type Stand, type Stands } from './plants.ts';

/** Metres of one piece, and half the width of one. */
const PIECE = 1, HALF_WIDE = 0.3;

/** Hedge pieces of a square, four numbers each: middle and way. Worked out once: a square that changes is a new stand. */
const known = new WeakMap<Stand, Float64Array>();
function piecesOf(key: number, s: Stand): Float64Array {
  let own = known.get(s); if (own) return own;
  const found: number[] = [];
  for (let at = 0; at < s.length; at += NUMBERS) if (HEDGE.includes(s[at + 5]! & 63)) { const p = read(key, s, at); found.push(p.x, p.z, Math.cos(p.yaw), -Math.sin(p.yaw)); }
  known.set(s, own = Float64Array.from(found)); return own;
}

/** Whether an end of a piece, at `x`, `z`, lies in no other piece: an end inside another is a joint. */
function open(stands: Stands, piece: Plant, x: number, z: number): boolean {
  for (const key of squaresIn([x - PIECE, z - PIECE, x + PIECE, z + PIECE])) {
    const s = stands.get(key); if (!s) continue; const all = piecesOf(key, s);
    for (let i = 0; i < all.length; i += 4) {
      const dx = x - all[i]!, dz = z - all[i + 1]!; if (Math.abs(dx) > PIECE || Math.abs(dz) > PIECE || (all[i] === piece.x && all[i + 1] === piece.z)) continue;
      const u = all[i + 2]!, v = all[i + 3]!, d = Math.min(Math.max(dx * u + dz * v, -PIECE / 2), PIECE / 2);
      if (Math.hypot(dx - u * d, dz - v * d) < HALF_WIDE) return false;
    }
  }
  return true;
}
/** Whether a piece's first and last end are free. */
export function freeEnds(stands: Stands, piece: Plant): [boolean, boolean] {
  const { x, z, yaw } = piece, u = Math.cos(yaw) * PIECE / 2, v = -Math.sin(yaw) * PIECE / 2;
  return [open(stands, piece, x - u, z - v), open(stands, piece, x + u, z + v)];
}
