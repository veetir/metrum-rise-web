// SPDX-License-Identifier: GPL-3.0-or-later
/** What the brush does to the ground, in the words of the page; the simulation moves it. */
export type Rect = [number, number, number, number];
export const SHAPES = ['raise', 'lower', 'flatten', 'smooth', 'ramp'] as const;
export type Shape = (typeof SHAPES)[number];
export type Strength = 0 | 1 | 2;
export interface Anchor { x: number; z: number; y: number }
export interface Press { shape: Shape; radius: number; strength: Strength; x: number; z: number; /** What Flatten brings the ground to. */ level: number; ramp?: readonly [Anchor, Anchor] }

/** Height of a ramp at a place beside it. */
export function along([a, b]: readonly [Anchor, Anchor], x: number, z: number): number {
  const dx = b.x - a.x, dz = b.z - a.z, t = Math.min(Math.max(((x - a.x) * dx + (z - a.z) * dz) / Math.max(dx * dx + dz * dz, 1), 0), 1);
  return a.y + (b.y - a.y) * t;
}
