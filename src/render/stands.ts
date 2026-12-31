// SPDX-License-Identifier: GPL-3.0-or-later
import type * as THREE from 'three/webgpu';
import { SQUARE, type Area, type Stands } from '../world/plants.ts';

type Settle = (stands: Stands, area: readonly [number, number, number, number], ground: (x: number, z: number) => number,
  blocked: (x: number, z: number, model: number) => boolean) => boolean;

const GAP = 1 / 2048;
const empty: Stands = new Map();
/** Keep complete squares. Free the trailing strips before filling those ahead of the eye. */
export function nearby(radius: number, fill: Settle, follow: (p: THREE.Vector3) => void, margin = 0) {
  let bounds: Area | undefined, source: Stands, height: Parameters<Settle>[2], hidden: Parameters<Settle>[3];
  const settle: Settle = (stands, area, ground, blocked) => {
    source = stands; height = ground; hidden = blocked;
    if (!bounds) return false;
    const a = Math.max(bounds[0], area[0] - margin), b = Math.max(bounds[1], area[1] - margin);
    const c = Math.min(bounds[2], area[2] + margin), d = Math.min(bounds[3], area[3] + margin);
    return a <= c && b <= d && fill(source, [a, b, c, d], height, hidden);
  };
  const strip = (list: Stands, a: number, b: number, c: number, d: number) => {
    if (a <= c && b <= d) fill(list, [a, b, c, d], height, hidden);
  };
  const difference = (list: Stands, [a, b, c, d]: Area, [x, z, u, v]: Area) => {
    strip(list, a, b, Math.min(c, x - GAP), d);
    strip(list, Math.max(a, u + GAP), b, c, d);
    strip(list, Math.max(a, x), b, Math.min(c, u), Math.min(d, z - GAP));
    strip(list, Math.max(a, x), Math.max(b, v + GAP), Math.min(c, u), d);
  };
  const move = (p: THREE.Vector3) => {
    const x = Math.round(p.x / SQUARE) * SQUARE, z = Math.round(p.z / SQUARE) * SQUARE;
    if (!bounds || bounds[0] !== x - radius || bounds[1] !== z - radius) {
      const next: Area = [x - radius, z - radius, x + radius - GAP, z + radius - GAP];
      if (bounds) { difference(empty, bounds, next); difference(source, next, bounds); }
      else fill(source, next, height, hidden);
      bounds = next;
    }
    follow(p);
  };
  return { settle, follow: move };
}
