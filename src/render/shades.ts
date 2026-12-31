// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The shadows of what moves. They are not in the shadow map, which would then have to be drawn again every
 * frame: each is a patch on the ground that works out for itself where two boxes keep the sun off.
 */
import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, clamp, cos, distance, float, max, min, mix, positionGeometry, sign, sin, smoothstep, step, varying, vec2, vec3, vec4 } from 'three/tsl';
import { lit, sunlight, toSun, type F, type V2, type V3 } from './light';
import { Rows } from './rows';

/** Metres over which shadows fade out. */
const FAR = [320, 420] as const;
/** Shadows grow no longer than with the sun this high (its sine), and are gone when it is as low as the other. */
export const LOWEST = 0.16, GONE = 0.02;
/** Towards the eye, along its own ray: it is seen at the same place, but never behind the ground it lies on. */
export const lifted = (at: V3): V3 => { const to = cameraPosition.sub(at), far = max(to.length(), 0.01); return at.add(to.div(far).mul(min(far.mul(0.004).add(0.08), far.mul(0.5)))) as V3; };
/** A flat square from -1 to 1. */
export function square(): THREE.InstancedBufferGeometry { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; }

/** What lies on the ground and darkens it. */
export const patch = (): THREE.MeshBasicNodeMaterial => new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor });
/** What is left of the ground's light: `dark` is the share of the sun kept off, `under` that of the sky. */
export function darkened(ground: V3, dark: F, under: F, seen: F): THREE.Node<'vec4'> {
  const up = vec3(0, 1, 0) as V3, white = vec3(1) as V3, share = lit(white, up, float(0) as F).div(max(lit(white, up, sunlight(ground)), 0.00001));
  return vec4(mix(vec3(1), share, dark.mul(seen).mul(smoothstep(GONE, LOWEST, toSun.y))).mul(float(1).sub(under.mul(seen))), 1);
}

export class Shades {
  readonly mesh: THREE.Mesh; private readonly rows: Rows;
  constructor() {
    const m = patch();
    const place = attribute<'vec4'>('place', 'vec4'), size = attribute<'vec4'>('size', 'vec4'), more = attribute<'vec4'>('more', 'vec4'), c = cos(place.w), s = sin(place.w);
    // Into the car's own directions: x to its left, z ahead.
    const sun = varying(vec3(toSun.x.mul(c).sub(toSun.z.mul(s)), max(toSun.y, LOWEST), toSun.x.mul(s).add(toSun.z.mul(c)))) as unknown as V3;
    const half = vec2(size.x, size.z).mul(0.5), corner = positionGeometry.xz, throwOf = vec2(sun.x, sun.z).div(sun.y).mul(size.y).negate().mul(step(GONE, toSun.y));
    const own = corner.mul(half.add(0.3)).add(throwOf.mul(step(0, corner.mul(throwOf)))), local = varying(own) as unknown as V2;
    const at = vec3(own.x.mul(c).add(own.y.mul(s)), own.y.mul(size.w).add(0.03), own.y.mul(c).sub(own.x.mul(s))).add(place.xyz) as V3; m.positionNode = lifted(at);
    const box = varying(size), rest = varying(more), ground = varying(at) as unknown as V3;
    const way = sign(sun).add(0.001).mul(max(abs(sun), 0.0005));
    /** How far a ray to the sun runs through a box. */
    const through = (low: V3, high: V3): F => { const from = vec3(local.x, 0, local.y), a = low.sub(from).div(way), b = high.sub(from).div(way), near = min(a, b), far = max(a, b); return min(min(far.x, far.y), far.z).sub(max(max(near.x, near.y), max(near.z, 0))) as F; };
    const w = box.x.mul(0.5), l = box.z.mul(0.5), body = through(vec3(w.negate(), box.y.mul(0.1), l.negate()) as V3, vec3(w, box.y.mul(0.6), l) as V3), top = through(vec3(w.mul(-0.84), box.y.mul(0.5), l.mul(rest.y)) as V3, vec3(w.mul(0.84), box.y, l.mul(rest.z)) as V3);
    const dark = smoothstep(0, rest.w, max(body, top)), out = max(abs(local.x).sub(w), abs(local.y).sub(l)), under = smoothstep(rest.w.mul(0.7), rest.w.mul(-1.2), out).mul(0.6);
    m.colorNode = darkened(ground, dark as F, under as F, clamp(rest.x, 0, 1).mul(smoothstep(FAR[1], FAR[0], distance(ground, cameraPosition))) as F);
    this.mesh = new THREE.Mesh(square(), m); this.mesh.renderOrder = 1; this.rows = new Rows(this.mesh, ['place', 'size', 'more'], 256);
  }
  /** `from` and `to`: what of its length its upper half takes, from -1 to 1. `soft`: metres of it that keep all of the sun off. */
  add(x: number, y: number, z: number, heading: number, wide: number, high: number, long: number, pitch: number, there: number, from: number, to: number, soft: number): void {
    const { rows } = this, i = rows.next(), a = rows.array;
    a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = heading; a[i + 4] = wide; a[i + 5] = high; a[i + 6] = long; a[i + 7] = pitch; a[i + 8] = there; a[i + 9] = from; a[i + 10] = to; a[i + 11] = soft;
  }
  done(): void { this.rows.done(); }
}
