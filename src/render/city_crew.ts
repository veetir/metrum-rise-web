// SPDX-License-Identifier: GPL-3.0-or-later
/** Draws the helper of the city's garbage truck. */
import type { CityWork } from '../drive/city_work';
import type { Warm } from './buildings';
import { HELPER, stand } from './crew_view';
import { Figure } from './figure';
import type { Shades } from './shades';

export class CityCrew {
  private readonly helper: Figure; private readonly shades: Shades;
  private constructor(helper: Figure, shades: Shades) { this.helper = helper; this.shades = shades; helper.object.visible = false; }
  get object() { return this.helper.object; }
  static async load(shades: Shades): Promise<CityCrew> { return new CityCrew(await Figure.load(HELPER), shades); }
  async ready(warm: Warm): Promise<void> { const { object, mesh } = this.helper; object.visible = true; await warm.mesh(mesh); object.visible = false; }
  show(seconds: number, { truck, helper }: CityWork): void { stand(this.helper, helper.pose, seconds, truck >= 0, this.shades); }
}
