// SPDX-License-Identifier: GPL-3.0-or-later
/** What all plants share: how one is placed, and how leaves take the light. */
import * as THREE from 'three/webgpu';
import { attribute, cos, dot, float, fract, mix, normalize, sin, vec3 } from 'three/tsl';
import { shared } from './shared.ts';
import { drenched, lit, toSun, type F, type V3 } from './light';

/** Where the eye is, also while the shadow map is drawn. */
export const eye = shared(new THREE.Vector3());
/** `place`: x, ground, z and yaw. `kind`: width, height, one number of the drawer's own, and tint. */
export const place = attribute<'vec4'>('place', 'vec4'), kind = attribute<'vec4'>('kind', 'vec4');
export const turnBy = (v: V3, angle: F): V3 => {
  const c = cos(angle), s = sin(angle);
  return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s))) as V3;
};
export const tint = (): V3 => {
  const warm = fract(kind.w.mul(91.7)).sub(0.5).mul(0.13);
  return vec3(warm.add(1), 1, float(1).sub(warm)).mul(kind.w) as V3;
};
/** A leaf crown is lit through itself, so its shade side never goes black. */
export function crown(albedo: V3, normal: V3, shadow: F, shade: F): V3 {
  const wrap = dot(normal, toSun).mul(0.55).add(0.45).clamp(0, 1);
  const soft = normalize(mix(normal, toSun, 0.35)) as V3;
  return lit(drenched(albedo), soft, shadow.mul(wrap).add(shadow.mul(0.12)) as F, shade);
}
/** Leaves are greyer than their pictures and a little warmer, as the game draws them. */
export const greyed = (c: V3, kept: F): V3 => mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, kept).mul(vec3(1.077, 0.979, 0.979)) as V3;
