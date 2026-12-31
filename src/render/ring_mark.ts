// SPDX-License-Identifier: GPL-3.0-or-later
/** The rim of a wide brush, drawn on the ground's own triangles and over the water. */
import * as THREE from 'three/webgpu';
import { distance, float, fwidth, max, min, mix, positionWorld, smoothstep, uniform, vec3 } from 'three/tsl';
import { daylight, type F, type V3 } from './light';

export type Ink = 'plant' | 'remove' | 'paint';
const INKS: Record<Ink, readonly [number, number, number]> = { plant: [0.70, 0.88, 0.17], remove: [0.88, 0.17, 0.10], paint: [1, 1, 1] };

export class RingMark {
  readonly mesh: THREE.Mesh;
  private readonly cursor = uniform(new THREE.Vector3()); private readonly tint = uniform(new THREE.Color());

  constructor(ground: THREE.BufferGeometry, position: V3) {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
    m.positionNode = position;
    const { cursor } = this, radius = cursor.z, past = distance(positionWorld.xz, cursor.xy).sub(radius), pixel = max(fwidth(past), 0.0001);
    const rim = min(max(radius.mul(0.03), pixel.mul(3)), radius.mul(0.4)), disc = float(1).sub(smoothstep(pixel.negate(), pixel, past));
    const edge = disc.mul(smoothstep(rim.negate().sub(pixel), rim.mul(-0.6), past)), halo = float(1).sub(disc).mul(float(1).sub(smoothstep(0, rim.mul(1.5), past))).mul(0.5);
    const strong = max(disc.mul(0.10), edge.mul(0.88)) as F, all = strong.add(halo);
    m.colorNode = mix(vec3(0.01), vec3(this.tint as unknown as THREE.Node<'vec3'>) as V3, strong.div(max(all, 0.001))).mul(daylight.mul(0.62).add(0.12)); m.opacityNode = all;
    this.mesh = new THREE.Mesh(ground, m); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 1;
  }
  show(x: number, z: number, radius: number, ink: Ink): void { this.cursor.value.set(x, z, radius); this.tint.value.setRGB(...INKS[ink]); this.mesh.visible = true; }
  hide(): void { this.mesh.visible = false; }
}
