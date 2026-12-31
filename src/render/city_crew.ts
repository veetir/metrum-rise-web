// SPDX-License-Identifier: GPL-3.0-or-later
/** Draws the helper of the city's garbage truck and the bins about it, as they are drawn beside the player's own. */
import * as THREE from 'three/webgpu';
import type { CityWork } from '../drive/city_work';
import type { Warm } from './buildings';
import { HELPER, stand } from './crew_view';
import { Figure } from './figure';
import { Bins, putBin } from './job_marks';
import type { Shades } from './shades';

export class CityCrew {
  readonly group = new THREE.Group(); private readonly helper: Figure; private readonly small: Bins; private readonly large: Bins; private readonly shades: Shades; private drawn = false;
  private constructor(helper: Figure, small: Bins, large: Bins, shades: Shades) { this.helper = helper; this.small = small; this.large = large; this.shades = shades; this.group.add(helper.object, small.mesh, large.mesh); helper.object.visible = false; }
  static async load(shades: Shades): Promise<CityCrew> { const [helper, small, large] = await Promise.all([Figure.load(HELPER), Bins.small(), Bins.large()]); return new CityCrew(helper, small, large, shades); }
  async ready(warm: Warm): Promise<void> {
    const { helper: { object, mesh } } = this; object.visible = true; await warm.mesh(mesh); object.visible = false;
    for (const { mesh: o } of [this.small, this.large]) { const g = o.geometry as THREE.InstancedBufferGeometry; g.instanceCount = 1; o.visible = true; await warm.mesh(o); o.visible = false; g.instanceCount = 0; }
  }
  show(seconds: number, { truck, helper, full }: CityWork): void {
    const { small, large, shades } = this; if (truck < 0 && !this.drawn) return; this.drawn = truck >= 0;
    if (truck >= 0) {
      for (const f of full) for (const b of f.bins) if (b.kind < 3 && !helper.holds(b)) putBin(small, large, shades, b.kind, b.at[0], b.at[1], b.at[2], b.yaw, 0, 0);
      for (const of of [helper.held, helper.left]) for (const b of of) putBin(small, large, shades, b.kind, b.x, b.y, b.z, b.yaw, b.tip, b.lid);
    }
    small.done(); large.done(); stand(this.helper, helper.pose, seconds, truck >= 0, shades);
  }
}
