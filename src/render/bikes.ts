// SPDX-License-Identifier: GPL-3.0-or-later
/** The two bicycles and the scooter under their riders, with the same phase and lean. */
import * as THREE from 'three/webgpu';
import { attribute, cos, faceDirection, float, interleavedGradientNoise, mix, normalize, positionLocal, positionWorld, screenCoordinate, sin, step, varying, vec3 } from 'three/tsl';
import figures from '../../made/figures.json' with { type: 'json' };
import { hazed, lit, sunlight, type F, type V3 } from './light';
import { Rows } from './rows';
import { sharedArray } from './shared.ts';

const PAINTS = [[.02, .02, .022], [.36, .025, .03], [.02, .09, .22], [.05, .20, .12], [.62, .60, .52], [.10, .33, .36], [.65, .33, .03], [.16, .17, .19]];
export function bikes(group: THREE.Group, data: ArrayBuffer) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const place = attribute<'vec4'>('place', 'vec4'), pose = attribute<'vec4'>('pose', 'vec4'), rider = attribute<'vec4'>('rider', 'vec4');
  const normal = attribute<'vec3'>('normal', 'vec3'), colour = attribute<'vec4'>('tone', 'vec4'), pivot = attribute<'vec2'>('pivot', 'vec2'), paint = attribute<'float'>('paint', 'float');
  const part = colour.w.mul(3), pedal = step(2.5, part), wheel = step(part.sub(1).abs(), 0.5);
  const a = pose.x.mul(Math.PI * 2).mul(mix(1, rider.z, wheel)), c = cos(a), s = sin(a);
  const turn = (v: V3) => {
    const x = v.x.mul(cos(rider.y)).sub(v.y.mul(sin(rider.y))), y = v.x.mul(sin(rider.y)).add(v.y.mul(cos(rider.y)));
    return vec3(x.mul(cos(place.w)).add(v.z.mul(sin(place.w))), y, v.z.mul(cos(place.w)).sub(x.mul(sin(place.w)))) as V3;
  };
  // Wheels and cranks rotate about UV2. Pedals go round with the cranks but stay level.
  const v = positionLocal as V3, crank = mix(0.165, -0.165, step(0, v.x));
  const y = mix(v.y.sub(pivot.y), crank, pedal), z = v.z.sub(pivot.x).mul(pedal.oneMinus());
  const rolled = vec3(0, y.mul(c).sub(z.mul(s)).sub(y), y.mul(s).add(z.mul(c)).sub(z));
  m.positionNode = place.xyz.add(turn(v.add(rolled.mul(step(0.5, part))).mul(pose.z) as V3));
  const rotated = vec3(normal.x, normal.y.mul(c).sub(normal.z.mul(s)), normal.y.mul(s).add(normal.z.mul(c)));
  const n = normalize(varying(turn(mix(normal, rotated, step(0.5, part).sub(pedal)) as V3))).mul(faceDirection) as V3;
  const paints = sharedArray(PAINTS.map(t => new THREE.Vector3(...t)), 'vec3'), frame = paints.element(rider.x.mul(37).fract().mul(8).toInt()) as unknown as V3;
  m.colorNode = hazed(lit(varying(mix(colour.xyz, frame, paint)) as V3, n, sunlight(positionWorld as V3), float(1) as F));
  m.opacityNode = step(interleavedGradientNoise(screenCoordinate.xy), varying(pose.w)); m.alphaTest = 0.5;
  return figures.bikes.map(([start, count, corners]) => {
    let at = start!; const g = new THREE.InstancedBufferGeometry();
    for (const [name, size] of Object.entries({ position: 3, normal: 3, tone: 4, paint: 1, pivot: 2 })) {
      g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(data, at, size * count!).slice(), size)); at += size * count! * 4;
    }
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(data, at, corners!).slice(), 1));
    const mesh = new THREE.Mesh(g, m); group.add(mesh); return new Rows(mesh, ['place', 'pose', 'rider']);
  });
}
