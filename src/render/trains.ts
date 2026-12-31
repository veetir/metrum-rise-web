// SPDX-License-Identifier: GPL-3.0-or-later
/** The dolly and trailer behind a lorry, as the game draws them: each is pulled by the point it is pinned to, and its own axle trails behind. The simulation knows only the lorry. */
import { MOST } from '../life/moving.ts';

export interface Pulled { /** Where the next one is pinned to it. */ tow?: readonly number[]; /** Where it is pinned itself, ahead of its axle. */ eye?: readonly number[] }
/** Metres past which a jump of the lorry sets all straight behind it. The game's. */
const SNAP = 80;
/** The most behind one lorry. */
export const TOWED = 2;

export class Trains {
  /** Of each that is pulled, by lorry and place in the row: x, y and z of its ground, heading, how far its nose points up. */ readonly poses = new Float32Array(MOST * TOWED * 5);
  private readonly axles = new Float64Array(MOST * TOWED * 3); private readonly hitch = new Float64Array(MOST * 3);

  /** Moves those behind lorry `id` on. One that has not gone anywhere yet has them straight behind. */
  pull(id: number, x: number, y: number, z: number, heading: number, tip: number, gone: number, lorry: Pulled, behind: readonly Pulled[]): void {
    const { poses, axles, hitch } = this, c = Math.cos(tip);
    let nx = Math.sin(heading) * c, ny = Math.sin(tip), nz = Math.cos(heading) * c, [, up, along] = lorry.tow as [number, number, number], flat = c;
    // Up leans back as the nose rises.
    let tx = x + nx * along - Math.sin(heading) * ny * up, ty = y + ny * along + flat * up, tz = z + nz * along - Math.cos(heading) * ny * up;
    const h = id * 3, straight = gone === 0 || Math.hypot(tx - hitch[h]!, ty - hitch[h + 1]!, tz - hitch[h + 2]!) > SNAP; hitch[h] = tx; hitch[h + 1] = ty; hitch[h + 2] = tz;
    for (let k = 0; k < behind.length; k++) {
      const { eye, tow } = behind[k]!, a = (id * TOWED + k) * 3, p = (id * TOWED + k) * 5, high = eye![1]!, long = eye![2]!;
      if (!straight) { const dx = tx - axles[a]!, dy = ty - axles[a + 1]!, dz = tz - axles[a + 2]!, far = Math.hypot(dx, dy, dz); if (far > 1e-6) { nx = dx / far; ny = dy / far; nz = dz / far; } }
      const ax = axles[a] = tx - nx * long, ay = axles[a + 1] = ty - ny * long, az = axles[a + 2] = tz - nz * long; flat = Math.hypot(nx, nz);
      const sx = nx / flat, sz = nz / flat, gx = ax + sx * ny * high, gy = ay - flat * high, gz = az + sz * ny * high;
      poses[p] = gx; poses[p + 1] = gy; poses[p + 2] = gz; poses[p + 3] = Math.atan2(sx, sz); poses[p + 4] = Math.asin(ny);
      if (tow) { [, up, along] = tow as [number, number, number]; tx = gx + nx * along - sx * ny * up; ty = gy + ny * along + flat * up; tz = gz + nz * along - sz * ny * up; }
    }
  }
}
