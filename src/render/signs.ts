// SPDX-License-Identifier: GPL-3.0-or-later
import { picture } from './pictures';
import * as THREE from 'three/webgpu';
import { attribute, cos, dot, faceDirection, mix, normalize, positionGeometry, positionWorld, sin, step, texture, varying, vec2, vec3 } from 'three/tsl';
import { hazed, lamplit, lit, sunlight, type V3 } from './light';
import { place, Roadside, shapes, tint, turned } from './roadside';
import models from '../../made/signs.json' with { type: 'json' };

/** A sign that is knocked over tips by `tint.w` towards the way `tint.z`. */
function tipped(v: V3): V3 {
  const way = vec2(cos(tint.z), sin(tint.z)), c = cos(tint.w), s = sin(tint.w), along = dot(v.xz, way), off = way.mul(along.mul(c.sub(1)).add(v.y.mul(s)));
  return vec3(v.x.add(off.x), v.y.mul(c).sub(along.mul(s)), v.z.add(off.y)) as V3;
}
const fallen = place.xyz.add(tipped(turned(positionGeometry.xyz.mul(32.767) as V3)));

export async function signs(): Promise<Roadside> {
  const [forms, atlas] = await Promise.all([shapes('/street/signs.bin'), picture('/street/signs.webp')]);
  atlas.colorSpace = THREE.SRGBColorSpace; atlas.flipY = false; atlas.anisotropy = 8;
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  m.positionNode = fallen;
  const paint = attribute<'vec4'>('paint', 'vec4'), axis = attribute<'vec4'>('axis', 'vec4');
  const normal = normalize(varying(tipped(turned(axis.xyz as V3)))).mul(faceDirection) as V3;
  // A crossing above B5 always reads the first tile. The post reflectors and D2 use plain paint.
  const tile = varying(tint.xy.mul(paint.b.oneMinus()).add(paint.rg).div(vec2(6, 5))), colour = varying(paint);
  const surface = mix(colour.rgb, texture(atlas, tile).rgb, step(.75, colour.a)) as V3;
  const returned = lamplit(normal).mul(step(.25, colour.a)).mul(.85);
  m.colorNode = hazed(lit(surface, normal, sunlight(positionWorld.add(normal.mul(.05)) as V3, 1.4, .12)).add(surface.mul(returned)) as V3);
  const styles = models.map((model, index) => ({ model, tint: [index % 6, Math.floor(index / 6), 0],
    ...index === 30 ? { range: 600 } : index === 31 ? { range: 100 } : {} }));
  return new Roadside(forms, m, [Infinity], styles, fallen);
}
