// SPDX-License-Identifier: GPL-3.0-or-later
/** A map view on the ground: how much smoke or noise a place has, in the colours of the simulation. While none is open a pixel of the land asks one number of it. */
import * as THREE from 'three/webgpu';
import { float, Fn, If, max, mix, positionWorld, texture, vec2 } from 'three/tsl';
import type { V2, V3 } from './light';
import { shared } from './shared.ts';

/** What `get_environment_view` answers; bytes are two hexadecimal digits each. */
export interface View {
  readonly name: string; /** From which level on, 0 to 1, each word holds. */ readonly words: readonly (readonly [at: number, word: string])[];
  /** Red, green, blue and strength for each of the levels. */ readonly colours: string;
  /** Texels across, and the rectangle they cover: west, north, across, down. Two rows are above the cells' own. */ readonly width: number; readonly bounds: readonly [number, number, number, number]; readonly levels: string;
}
export const bytes = (hex: string): Uint8Array<ArrayBuffer> => Uint8Array.from({ length: hex.length / 2 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));

const open = shared(0), bounds = shared(new THREE.Vector4(0, 0, 1, 1)), size = shared(new THREE.Vector2(1, 1));
const picture = (data: Uint8Array<ArrayBuffer>, wide: number, format: THREE.PixelFormat): THREE.DataTexture => {
  const t = new THREE.DataTexture(data, wide, data.length / wide / (format === THREE.RedFormat ? 1 : 4), format); t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t;
};
const levels = texture(picture(new Uint8Array(1), 1, THREE.RedFormat)), colours = texture(picture(new Uint8Array(4), 1, THREE.RGBAFormat));

/** Lays a view over the land, or takes it away. */
export function lay(view: View | undefined): void {
  open.value = view ? 1 : 0; if (!view) return;
  const cells = picture(bytes(view.levels), view.width, THREE.RedFormat), inks = picture(bytes(view.colours), view.colours.length / 8, THREE.RGBAFormat);
  inks.colorSpace = THREE.SRGBColorSpace; levels.value.dispose(); colours.value.dispose(); levels.value = cells; colours.value = inks;
  bounds.value.set(...view.bounds); size.value.set(view.width, cells.image.height);
}

/** The colour of the land with the open view on it: first the level between the cells, then its colour, so that a limit is a sharp line. */
export const viewed = (albedo: V3): V3 => Fn(() => {
  const out = albedo.toVar();
  If(open.greaterThan(0), () => {
    const at = positionWorld.xz.sub(bounds.xy).div(bounds.zw) as V2, level = levels.sample(vec2(at.x, max(at.y, size.y.reciprocal().mul(1.5)))).level(float(0)).r.mul(255);
    const ink = colours.sample(vec2(level.add(0.5).div(201), 0.5)).level(float(0)); out.assign(mix(out, ink.rgb, ink.a));
  });
  return out;
})() as V3;
