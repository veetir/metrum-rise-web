// SPDX-License-Identifier: GPL-3.0-or-later
/** The kinds of building, and where one that stands lies. */
import type { P2 } from '../roads/path.ts';
import list from '../../made/catalogue.json' with { type: 'json' };

/** A kind of building, in metres. Its front looks along +z; `top` is its height. */
export interface Model {
  name: string; wide: number; deep: number; top: number;
  parts: { at: number[]; turn: number; /** `to`: metres at which the next one takes over, 0 for the last. */ lods: { file: string; to: number }[] }[];
  paved: { of: string; ring: number[][] }[];
  bays: { at: number[]; forward: number[]; wide: number; long: number }[];
  /** Where people come out: from there it is a free straight way to the front. */ doors: number[][];
  gates: { x: number; wide: number }[];
  /** The zoned land it grows on. */
  use?: string;
  /** Its colours: for each, the materials that take the place of the model's own. */
  looks?: Record<string, number>[];
}
export const MODELS = list.buildings as Record<string, Model>;
/** The page's name for a building of the simulation's. */
export const modelOf = (id: string): string => id.split(/[.:/]/).at(-1)!;
/** Fences, garden props and graves, which only the simulation puts up. */
export const THINGS = list.things as Record<string, Model>;

export interface Building { readonly uid: number; readonly type: string; readonly x: number; readonly z: number; /** Turn about the vertical; at 0 the front looks along +z. */ readonly yaw: number; /** Height of the yard. */ readonly level: number; /** Which of its model's colours it has. */ readonly look: number }

let uids = 0;
export const building = (type: string, x: number, z: number, yaw: number, level: number, look = 0): Building => ({ uid: ++uids, type, x, z, yaw, level, look });

type Box = readonly [number, number, number, number];
type Place = Pick<Building, 'type' | 'x' | 'z' | 'yaw'>;
export const toWorld = (b: Place, x: number, z: number): P2 => { const c = Math.cos(b.yaw), s = Math.sin(b.yaw); return [b.x + x * c + z * s, b.z - x * s + z * c]; };
export const toLocal = (b: Place, x: number, z: number): P2 => { const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = x - b.x, dz = z - b.z; return [dx * c - dz * s, dx * s + dz * c]; };
/** Metres from a place to the lot, 0 on it. */
export function offLot(b: Place, x: number, z: number): number {
  const m = MODELS[b.type]!, [u, v] = toLocal(b, x, z);
  return Math.hypot(Math.max(Math.abs(u) - m.wide / 2, 0), Math.max(Math.abs(v) - m.deep / 2, 0));
}
const corners = (b: Place): P2[] => { const { wide, deep } = MODELS[b.type]!; return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, j]) => toWorld(b, i * wide / 2, j * deep / 2)); };
export const boxOf = (b: Place): Box => { const c = corners(b), xs = c.map(p => p[0]), zs = c.map(p => p[1]); return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)]; };

/** The building a ray from the eye meets first; `share` is how much of each lot counts, about its middle. */
export function hit(all: readonly Building[], o: readonly [number, number, number], d: readonly [number, number, number], share = 1): Building | undefined {
  let best = Infinity, found: Building | undefined;
  for (const b of all) {
    const { top } = MODELS[b.type]!, wide = MODELS[b.type]!.wide * share, deep = MODELS[b.type]!.deep * share, [ox, oz] = toLocal(b, o[0], o[2]), [ex, ez] = toLocal(b, o[0] + d[0], o[2] + d[2]);
    let a = 0, z = Infinity;
    for (const [from, way, low, high] of [[ox, ex - ox, -wide / 2, wide / 2], [o[1], d[1], b.level - 2, b.level + top * 0.8], [oz, ez - oz, -deep / 2, deep / 2]] as const) {
      const p = (low - from) / way, q = (high - from) / way; a = Math.max(a, Math.min(p, q)); z = Math.min(z, Math.max(p, q));
    }
    if (a < z && a < best) { best = a; found = b; }
  }
  return found;
}
