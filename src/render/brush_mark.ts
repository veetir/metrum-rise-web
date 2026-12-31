// SPDX-License-Identifier: GPL-3.0-or-later
/** The brush on the ground: its rim, what it will do there, and in red the ground it leaves alone. */
import * as THREE from 'three/webgpu';
import { attribute, cos, distance, float, fwidth, max, min, mix, positionWorld, smoothstep, step, uniform, varying, vec3 } from 'three/tsl';
import type { World } from '../world/world';
import { SHAPES, type Anchor, type Shape } from '../world/terrain.ts';
import { daylight, type F, type V3 } from './light';

/** Enough samples for the widest brush. */
const SIDE = 58;

export class BrushMark {
  readonly mesh: THREE.Mesh;
  private readonly position = new THREE.BufferAttribute(new Float32Array(SIDE * SIDE * 3), 3); private readonly kept = new THREE.BufferAttribute(new Float32Array(SIDE * SIDE), 1);
  private readonly cursor = uniform(new THREE.Vector3()); private readonly shape = uniform(0); private readonly from = uniform(new THREE.Vector3()); private readonly to = uniform(new THREE.Vector3());
  private readonly world: World;

  constructor(world: World) {
    this.world = world;
    const g = new THREE.BufferGeometry(), index: number[] = [];
    // Cut as the ground's own triangles are, to lie on them exactly.
    for (let j = 0; j < SIDE - 1; j++) for (let i = 0; i < SIDE - 1; i++) { const a = j * SIDE + i, b = a + 1, c = a + SIDE; index.push(a, c, b, b, c, c + 1); }
    g.setAttribute('position', this.position); g.setAttribute('kept', this.kept); g.setIndex(index);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
    const { cursor, from, to, shape } = this, radius = cursor.z, off = distance(positionWorld.xz, cursor.xy), past = off.sub(radius), pixel = max(fwidth(past), 0.0001);
    const rim = min(max(radius.mul(0.05), pixel.mul(3)), radius.mul(0.4)), halo = rim.mul(1.5);
    const disc = float(1).sub(smoothstep(pixel.negate(), pixel, past)), edge = disc.mul(smoothstep(rim.negate().sub(pixel), rim.mul(-0.6), past));
    const goal = step(1.5, shape), falloff = mix(cos(off.div(radius).min(1).mul(Math.PI)).mul(0.5).add(0.5), float(1).sub(smoothstep(radius.mul(0.6), radius, off)), goal);
    const up = vec3(1, 0.50, 0.08), down = vec3(0.16, 0.46, 1), run = to.xz.sub(from.xz);
    // Flatten and Ramp show what will be filled and what cut; Smooth is plain.
    const t = positionWorld.xz.sub(from.xz).dot(run).div(max(run.dot(run), 1)).clamp(0, 1), cut = positionWorld.y.sub(mix(from.y, to.y, t)), smooth = step(2.5, shape).mul(step(shape, 3.5));
    let ink = mix(mix(up, down, step(0.5, shape)), mix(up, down, step(0, cut)), goal) as V3;
    ink = mix(ink, vec3(0.85), smooth) as V3;
    let strong = falloff.mul(0.32).mul(mix(1, smoothstep(0.025, 0.65, cut.abs()), goal.mul(float(1).sub(smooth)))) as F;
    ink = mix(ink, vec3(1), edge) as V3; strong = disc.mul(max(strong, edge.mul(0.88))) as F;
    const red = step(0.5, varying(attribute<'float'>('kept', 'float')));
    ink = mix(ink, vec3(1, 0.12, 0.13), red) as V3; strong = mix(strong, disc.mul(max(strong, 0.57)), red) as F;
    const dark = float(1).sub(disc).mul(float(1).sub(smoothstep(0, halo, past))).mul(0.5), all = strong.add(dark);
    m.colorNode = mix(vec3(0.01), ink, strong.div(max(all, 0.001))).mul(daylight.mul(0.62).add(0.12)); m.opacityNode = all;
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 1;
  }

  /** `ramp`: the ends of a ramp; for Flatten both have the height to come to. */
  show(x: number, z: number, radius: number, shape: Shape, ramp: readonly [Anchor, Anchor] | undefined, kept: Uint8Array): void {
    const { world, position, kept: red } = this, { cell, samples: n } = world.header, limit = (v: number) => Math.min(Math.max(v, 0), n - 1);
    const i0 = Math.round((x + world.half) / cell) - SIDE / 2, j0 = Math.round((z + world.half) / cell) - SIDE / 2, p = position.array as Float32Array;
    for (let j = 0, k = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++, k++) {
      const a = limit(i0 + i), b = limit(j0 + j), at = b * n + a;
      p[k * 3] = a * cell - world.half; p[k * 3 + 1] = world.height[at]!; p[k * 3 + 2] = b * cell - world.half; red.array[k] = kept[at] ? 1 : 0;
    }
    position.needsUpdate = red.needsUpdate = true;
    // A ramp that has no ends yet shows its rim alone.
    this.cursor.value.set(x, z, radius); this.shape.value = shape === 'ramp' && !ramp ? 3 : SHAPES.indexOf(shape);
    if (ramp) { this.from.value.set(ramp[0].x, ramp[0].y, ramp[0].z); this.to.value.set(ramp[1].x, ramp[1].y, ramp[1].z); }
    this.mesh.visible = true;
  }
  hide(): void { this.mesh.visible = false; }
}
