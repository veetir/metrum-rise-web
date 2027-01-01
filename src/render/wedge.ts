// SPDX-License-Identifier: GPL-3.0-or-later
import type { PerspectiveCamera } from 'three/webgpu';
/** What a camera sees of the map from above, of hills as of valleys: all between two lines from the eye. The mirror of a lake sees the same. */
export class Wedge {
  private x = 0; private z = 0; private ax = 0; private az = 0; /** How far it opens for each metre ahead; below zero if it goes all the way round. */ private opens = -1;
  /** The camera's matrices are up to date. */
  of({ matrixWorld: { elements: m }, projectionMatrix: { elements: p } }: PerspectiveCamera): this {
    this.x = m[12]!; this.z = m[14]!; const far = Math.hypot(m[8]!, m[10]!); this.opens = -1; if (far < 1e-3) return this;
    const ax = this.ax = -m[8]! / far, az = this.az = -m[10]! / far, wide = 1 / p[0]!, high = 1 / p[5]!; let most = 0;
    for (const s of [-wide, wide]) for (const t of [-high, high]) {
      const x = -m[8]! + s * m[0]! + t * m[4]!, z = -m[10]! + s * m[2]! + t * m[6]!, ahead = x * ax + z * az; if (ahead < 0.05) return this;
      most = Math.max(most, Math.abs(x * az - z * ax) / ahead);
    }
    this.opens = most; return this;
  }
  /** Whether it may see something of the square around x, z that reaches so many metres to each side. */
  meets(x: number, z: number, reach: number): boolean {
    const { ax, az, opens } = this; if (opens < 0) return true;
    const dx = x - this.x, dz = z - this.z, ahead = (dx * ax + dz * az) * opens, aside = dx * az - dz * ax;
    return ahead + aside + reach * (Math.abs(ax * opens + az) + Math.abs(az * opens - ax)) >= 0 && ahead - aside + reach * (Math.abs(ax * opens - az) + Math.abs(az * opens + ax)) >= 0;
  }
}
