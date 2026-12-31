// SPDX-License-Identifier: GPL-3.0-or-later
/** Where rain stands on the paving, for the wheels: the same sums as the picture's in `roads.ts`. */
const smooth = (a: number, b: number, v: number) => { const t = Math.min(Math.max((v - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
/** A road by a place: a point on its middle, its way, its width, and whether it has kerbs. */
export interface Street { x: number; z: number; dx: number; dz: number; wide: number; kerbed: boolean }

/** How much of a puddle there is at a place, 0 to 1. `noise` is the picture's own, `side` pixels wide with four numbers each; `pools`: how full the hollows are. */
export function puddle(noise: Uint8Array, side: number, x: number, z: number, pools: number, street: Street): number {
  if (pools <= 0) return 0;
  const n = (m: number, which: number) => { const i = Math.floor((x / m - Math.floor(x / m)) * side) % side, j = Math.floor((z / m - Math.floor(z / m)) * side) % side; return noise[(j * side + i) * 4 + which]! / 255; };
  const half = street.wide / 2, across = Math.abs((x - street.x) * street.dz - (z - street.z) * street.dx); if (across > half) return 0;
  const gutter = street.kerbed ? smooth(0.60, 0.10, half - across + (n(61, 3) - 0.5) * 0.5) : 0, track = smooth(0.55, 0, Math.abs(Math.abs(across - half * 0.5) - 0.75));
  const hollow = n(19, 0) * 0.6 + n(7.3, 0) * 0.4 + gutter * 0.20 + track * 0.04;
  return smooth(0.60, 0.72, hollow - (1 - pools) * 0.35) * smooth(0, 0.25, pools);
}
