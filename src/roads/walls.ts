// SPDX-License-Identifier: GPL-3.0-or-later
/** The triangles of tunnels and retaining walls, and what they keep out. */
import type { Mesh } from '../sim/pieces.ts';
import { LINED, VERTEX, ZONE } from './corners.ts';

/** Numbers of a triangle: its three corners. */
const NUMBERS = 9;
/** Ground must be so far over a ceiling not to come through it, metres. */
const OVER = 0.5;

/** The triangles of a mesh that a tunnel or a wall is made of: what is lined, or what is concrete and upright. */
export function partsOf({ vertices: v, index }: Mesh, lined: boolean): Float32Array {
  const out: number[] = [];
  for (let k = 0; k < index.length; k += 3) {
    const a = index[k]! * VERTEX, zone = v[a + 10]!; if (lined ? zone !== LINED : zone !== ZONE.concrete || v[a + 4] !== 0) continue;
    for (let c = 0; c < 3; c++) { const at = index[k + c]! * VERTEX; out.push(v[at]!, v[at + 1]!, v[at + 2]!); }
  }
  return Float32Array.from(out);
}

/** Whether wide ground of height `y` at a place, which runs on for `reach` metres, could come through a ceiling or stand before a wall. */
export function blocks(triangles: Float32Array, x: number, y: number, z: number, reach: number): boolean {
  for (let i = 0; i < triangles.length; i += NUMBERS) {
    const ax = triangles[i]!, ay = triangles[i + 1]!, az = triangles[i + 2]!, bx = triangles[i + 3]!, by = triangles[i + 4]!, bz = triangles[i + 5]!, cx = triangles[i + 6]!, cy = triangles[i + 7]!, cz = triangles[i + 8]!;
    if (Math.min(ax, bx, cx) - x > reach || x - Math.max(ax, bx, cx) > reach || Math.min(az, bz, cz) - z > reach || z - Math.max(az, bz, cz) > reach) continue;
    const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (Math.abs(area) < 0.01) { if (y > Math.min(ay, by, cy)) return true; continue; }
    if (y > Math.max(ay, by, cy) + OVER) continue;
    const side = (px: number, pz: number, qx: number, qz: number) => ((qx - px) * (z - pz) - (qz - pz) * (x - px)) * Math.sign(area) / Math.hypot(qx - px, qz - pz);
    if (side(ax, az, bx, bz) > -reach && side(bx, bz, cx, cz) > -reach && side(cx, cz, ax, az) > -reach) return true;
  }
  return false;
}
