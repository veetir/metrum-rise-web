// SPDX-License-Identifier: GPL-3.0-or-later
/** Distant crowns, one upright silhouette per tree. A whole wood shares a bounding sphere. */
import { HANDHELD } from '../ui/handheld.ts';
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, float, fract, mix, normalize, positionGeometry, smoothstep, varying, vec2, vec3 } from 'three/tsl';
import { NUMBERS, read, sortOf, squaresIn } from '../world/plants.ts';
import { eye } from './leaf';
import { drenched, hazed, lit, underClouds, type V3 } from './light';
import type { Trees } from './trees';

/** Metres over which it takes over from the tree pictures. */
const FROM = HANDHELD ? 340 : 820, WHOLE = HANDHELD ? 430 : 1030;
const SIDE = 768, REACH = 3800, RADIUS = SIDE * 0.76, REST_MS = 250;
export function canopy() {
  const group = new THREE.Group(), woods = new Map<number, THREE.Mesh<THREE.InstancedBufferGeometry>>();
  const root = attribute<'vec4'>('wood', 'vec4'), away = root.xyz.distance(eye);
  const size = root.w.abs().mul(smoothstep(FROM, WHOLE, away)).mul(smoothstep(REACH, 2800, away));
  const across = normalize(cameraPosition.xz.sub(root.xz)), side = vec2(across.y, across.x.negate());
  const x = positionGeometry.x, y = positionGeometry.y;
  // A spruce narrows from its foot up; a leafy crown is widest high up. z marks the upper pair of corners.
  const wide = root.w.lessThan(0).select(mix(2.7, 1.35, positionGeometry.z), mix(2.6, 3.1, positionGeometry.z));
  const xz = root.xz.add(side.mul(x).mul(size).mul(wide));
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  m.positionNode = vec3(xz.x, root.y.add(y.mul(size)), xz.y);
  const tone = fract(root.x.mul(0.7).add(root.z.mul(0.9))).mul(0.55).add(0.7);
  const green = mix(vec3(0.042, 0.058, 0.024), vec3(0.112, 0.146, 0.052), root.w.greaterThan(0).select(1, 0));
  const light = y.mul(0.053).add(0.14).mul(x.mul(0.32).add(1)).mul(tone);
  const colour = varying(green.mul(light)) as V3;
  m.colorNode = hazed(lit(drenched(colour), vec3(0, 1, 0) as V3, underClouds, float(0.85)));
  type Given = Parameters<Trees['settle']>;
  let latest: Given, moved = 0; const stale = new Set<number>();
  const build = (i: number, j: number) => {
    const [stands, , height, blocked] = latest;
    const key = j * 65536 + i, old = woods.get(key), x = i * SIDE, z = j * SIDE;
    const data: number[] = [];
    for (const k of squaresIn([x, z, x + SIDE - 1, z + SIDE - 1])) {
      const s = stands.get(k);
      if (!s) continue;
      for (let n = 0; n < s.length; n += NUMBERS) {
        if (sortOf(s[n + 5]! & 63) !== 'tree') continue;
        const p = read(k, s, n);
        if (!blocked(p.x, p.z, p.model)) data.push(p.x, height(p.x, p.z), p.z, p.height * (p.model < 6 ? -1 : 0.85));
      }
    }
    if (old) { old.geometry.dispose(); group.remove(old); woods.delete(key); }
    if (!data.length) return;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -1, 6, 0, 1, 6, 0, -1, 14, 1, 1, 14, 1, 0, 20, 0], 3));
    g.setIndex([0, 2, 1, 1, 2, 3, 3, 2, 4, 3, 4, 5]);
    g.setAttribute('wood', new THREE.InstancedBufferAttribute(new Float32Array(data), 4));
    g.instanceCount = data.length / 4;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x + SIDE / 2, 140, z + SIDE / 2), RADIUS);
    const mesh = new THREE.Mesh(g, m);
    woods.set(key, mesh); group.add(mesh);
  };
  /** The first time at once. After that a wood is made again when nothing has changed for a while, one in a frame. */
  const settle: Trees['settle'] = (...given) => {
    const first = !latest, [a, b, c, d] = given[1]; latest = given; moved = performance.now();
    for (let j = Math.floor(b / SIDE); j <= Math.floor(d / SIDE); j++) for (let i = Math.floor(a / SIDE); i <= Math.floor(c / SIDE); i++) if (first) build(i, j); else stale.add((j + 512) * 1024 + i + 512);
    return false;
  };
  const follow = (at: THREE.Vector3) => {
    if (stale.size && performance.now() - moved > REST_MS) { const key = stale.values().next().value!; stale.delete(key); build(key % 1024 - 512, Math.floor(key / 1024) - 512); }
    for (const mesh of woods.values()) {
      const d = mesh.geometry.boundingSphere!.center.distanceToSquared(at);
      mesh.visible = d < (RADIUS + REACH) ** 2 && d > (820 - RADIUS) ** 2;
    }
  };
  return { group, settle, follow };
}
