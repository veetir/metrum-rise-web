// SPDX-License-Identifier: GPL-3.0-or-later
/** The crowd's umbrellas. One batch only for the open ones, all figures and distances together. */
import * as THREE from 'three/webgpu';
import { attribute, cos, faceDirection, float, interleavedGradientNoise, mix, normalize, positionLocal, positionWorld, screenCoordinate, sin, smoothstep, step, varying, vec3 } from 'three/tsl';
import { clothOf } from '../life/umbrella.ts';
import { hazed, lit, sunlight, type F, type V3 } from './light';
import { Rows } from './rows';
import { sharedArray } from './shared.ts';

const CLOTH = [[.012, .012, .014], [.014, .014, .016], [.018, .018, .020], [.015, .028, .080], [.015, .028, .080], [.28, .018, .020], [.03, .11, .085], [.50, .29, .03], [.20, .21, .22], [.16, .05, .11]];

function canopy() {
  const g = new THREE.InstancedBufferGeometry(), points: number[] = [], normals: number[] = [], cloth: number[] = [], faces: number[] = [];
  const rings = [0, 0.36, 0.7, 1];
  for (let i = 0; i < 16; i++) {
    const x = Math.cos(i * Math.PI / 8), z = Math.sin(i * Math.PI / 8), between = i % 2;
    for (let k = 0; k < rings.length; k++) {
      const r = rings[k]!, reach = 0.50 * r * (between ? 0.93 : 1), slope = 1.7 * 0.20 * r ** 0.7 / 0.50, up = 1 / Math.hypot(slope, 1);
      points.push(x * reach, 0.99 - 0.20 * r ** 1.7 - 0.012 * between * r, z * reach);
      normals.push(x * slope * up, up, z * slope * up); cloth.push(1, r, between ? 1.12 : 0.88);
      if (k === 3) continue;
      const a = i * 4 + k, b = (a + 4) % 64;
      if (k) faces.push(a, b, b + 1);
      faces.push(a, b + 1, a + 1);
    }
  }
  const rod = (radius: number, low: number, high: number) => {
    const start = points.length / 3;
    for (let i = 0; i < 4; i++) {
      const x = Math.cos(i * Math.PI / 2), z = Math.sin(i * Math.PI / 2), a = start + i * 2, b = start + (i + 1) % 4 * 2;
      for (const y of [low, high]) { points.push(x * radius, y, z * radius); normals.push(x, 0, z); cloth.push(0, 0, 1); }
      faces.push(a, a + 1, b + 1, a, b + 1, b);
    }
  };
  rod(0.006, 0, 1.04); rod(0.006 * 2.4, -0.13, 0.05);
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('cloth', new THREE.Float32BufferAttribute(cloth, 3)); g.setIndex(faces); return g;
}

export function umbrellas(group: THREE.Group): Rows {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const place = attribute<'vec4'>('place', 'vec4'), hand = attribute<'vec4'>('hand', 'vec4'), held = attribute<'vec4'>('held', 'vec4');
  const cloth = attribute<'vec3'>('cloth', 'vec3'), normal = attribute<'vec3'>('normal', 'vec3'), v = positionLocal as V3;
  const up = new THREE.Vector3(0.10, 1, -0.24).normalize(), right = new THREE.Vector3(up.y, -up.x, 0).normalize(), back = new THREE.Vector3().crossVectors(right, up);
  const stand = (u: V3) => vec3(right).mul(u.x).add(vec3(up).mul(u.y)).add(vec3(back).mul(u.z)) as V3;
  const fold = cloth.x.mul(hand.w.oneMinus()), reach = fold.mul(0.93).oneMinus();
  const folded = vec3(v.x.mul(reach), v.y.sub(cloth.y.mul(fold).mul(0.42)), v.z.mul(reach)) as V3;
  const grip = vec3(-0.15, 1.05, 0.3), tip = held.z.mul(1.75), c = cos(tip), s = sin(tip);
  const tilt = (u: V3) => vec3(u.x.mul(c).sub(u.y.mul(s)), u.x.mul(s).add(u.y.mul(c)), u.z) as V3;
  const turn = (u: V3) => vec3(u.x.mul(cos(place.w)).add(u.z.mul(sin(place.w))), u.y, u.z.mul(cos(place.w)).sub(u.x.mul(sin(place.w)))) as V3;
  const at = hand.xyz.add(stand(folded).mul(smoothstep(0, 0.2, hand.w)));
  const dropped = tilt(at.sub(grip) as V3).add(grip).add(vec3(-0.35, -0.62, 0).mul(held.z));
  m.positionNode = place.xyz.add(turn(dropped as V3).mul(held.x));
  m.opacityNode = step(interleavedGradientNoise(screenCoordinate.xy), varying(held.y)); m.alphaTest = 0.5;
  const paints = sharedArray(CLOTH.map(t => new THREE.Vector3(...t)), 'vec3'), paint = paints.element(held.w.toInt()) as unknown as V3;
  const colour = mix(vec3(0.05), varying(paint.mul(cloth.z)).mul(mix(0.6, 1, step(0, faceDirection as unknown as F))), varying(cloth.x)) as V3;
  const n = normalize(varying(turn(tilt(stand(normal as V3))))).mul(faceDirection) as V3;
  m.colorNode = hazed(lit(colour, n, sunlight(positionWorld as V3), float(1) as F));
  const mesh = new THREE.Mesh(canopy(), m); group.add(mesh); return new Rows(mesh, ['place', 'hand', 'held']);
}

export function hold(rows: Rows, a: Float32Array, i: number, woman: boolean, open: number, tip: number) {
  const j = rows.next(), u = rows.array;
  for (let k = 0; k < 4; k++) u[j + k] = a[i + k]!;
  u[j + 4] = woman ? -0.143 : -0.149; u[j + 5] = woman ? 1.023 : 1.104; u[j + 6] = woman ? 0.295 : 0.317; u[j + 7] = open;
  u[j + 8] = a[i + 6]!; u[j + 9] = a[i + 7]!; u[j + 10] = tip; u[j + 11] = clothOf(a[i + 9]!);
}
