// SPDX-License-Identifier: GPL-3.0-or-later
/** What a circle on the ground touches: the player's vehicle is a row of them, a person is one. */
import type { City, Near, Solid } from './city.ts';

/** Things further above or below than this are on another level. */
export const LEVEL = 3;
export interface Contact { solid: Solid; /** The car, when that is what was touched. */ car: Near | undefined; /** Out of the thing. */ nx: number; nz: number; depth: number }
const WALL: Solid = { made: 'wall', x: 0, z: 0, reach: 0, y: 0, points: undefined, tall: 0 };
const found: Contact = { solid: WALL, car: undefined, nx: 0, nz: 0, depth: 0 };

let onX = 0, onZ = 0;
/** The place of a stretch nearest to a point goes to `onX`, `onZ`; its distance squared comes back. */
function nearest(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz, t = l > 0 ? Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / l, 0), 1) : 0;
  onX = ax + dx * t; onZ = az + dz * t;
  return (x - onX) ** 2 + (z - onZ) ** 2;
}

/** The first thing a circle overlaps: the nearest wall, then what else stands there, then cars. The answer is the same object every time. Signs count only when asked for. */
export function touch(city: City, cars: readonly Near[], x: number, z: number, radius: number, y: number, signs = false, people?: readonly Solid[], omit?: number): Contact | undefined {
  const walls = city.walls(x, z); let least = radius * radius, wx = 0, wz = 0, wall = 0;
  for (let i = 0; i < walls.length; i += 5) {
    if (Math.abs(walls[i + 4]! - y) >= LEVEL) continue;
    const far = nearest(x, z, walls[i]!, walls[i + 1]!, walls[i + 2]!, walls[i + 3]!);
    if (far < least) { least = far; wx = onX; wz = onZ; wall = i; }
  }
  if (least < radius * radius) {
    const far = Math.sqrt(least); found.solid = WALL; found.car = undefined; found.depth = radius - far; if (far > 0.001) { found.nx = (x - wx) / far; found.nz = (z - wz) / far; return found; }
    // Right on the wall's line either side of it is as good.
    const dx = walls[wall + 2]! - walls[wall]!, dz = walls[wall + 3]! - walls[wall + 1]!, l = Math.hypot(dx, dz) || 1; found.nx = -dz / l; found.nz = dx / l; return found;
  }
  for (const s of city.solids(x, z)) if ((signs || s.made !== 'sign') && meets(s, x, z, radius, y)) { found.car = undefined; return found; }
  for (const b of city.bins.at(x, z)) if (!b.struck && meets(b, x, z, radius, y)) { found.car = undefined; return found; }
  if (people) for (const p of people) if (meets(p, x, z, radius, y)) { found.car = undefined; return found; }
  for (const c of cars) if (c.id !== omit && meets(c, x, z, radius, y)) { found.car = c; return found; }
  return undefined;
}

function meets(s: Solid, x: number, z: number, radius: number, y: number): boolean {
  const room = s.reach + radius, dx = x - s.x, dz = z - s.z, off = dx * dx + dz * dz, p = s.points;
  if (Math.abs(s.y - y) > LEVEL || off > room * room) return false;
  found.solid = s;
  if (!p) { const far = Math.sqrt(off); found.nx = far > 0.001 ? dx / far : 1; found.nz = far > 0.001 ? dz / far : 0; found.depth = room - far; return true; }
  let best = Infinity, nx = 0, nz = 0, inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const ax = p[j]!, az = p[j + 1]!, bx = p[i]!, bz = p[i + 1]!, far = nearest(x, z, ax, az, bx, bz);
    if (far < best) { best = far; nx = onX; nz = onZ; }
    if (az > z !== bz > z && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
  }
  best = Math.sqrt(best);
  if (!inside && best >= radius) return false;
  let ox = inside ? nx - x : x - nx, oz = inside ? nz - z : z - nz, l = Math.hypot(ox, oz);
  if (l < 0.001) { ox = dx; oz = dz; l = Math.hypot(ox, oz) || 1; }
  found.nx = ox / l; found.nz = oz / l; found.depth = inside ? radius + best : radius - best;
  return true;
}
