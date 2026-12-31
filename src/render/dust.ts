// SPDX-License-Identifier: GPL-3.0-or-later
/** The dust that a low helicopter blows off dry sand: puffs that the graphics card moves, drawn only where sand lies near. */
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cos, cross, dot, float, floor, fract, max, mix, normalize, positionGeometry, sin, smoothstep, step, uniformArray, varying, vec2, vec3 } from 'three/tsl';
import type { Helicopter } from '../drive/helicopter.ts';
import { rotor, rotorClock } from './downwash';
import { hazed, lit, sunlight, type F, type V2, type V3 } from './light';

/** Whether dry sand lies at a place, and how high the ground there is. */
export interface Sands { dry(x: number, z: number): boolean; level(x: number, z: number): number }
/** Puffs; the ways round the hub that the ground is asked for, on two rings; how long between two looks; the highest that raises any. */
const PUFFS = 200, WAYS = 12, NEAR = 5.5, FAR = 15, LOOK = 0.1, ASKED = 2, HIGHEST = 11, LIFE = 1.7, FROM = 4.5, RUN = 14, MOST = 0.6;

export class Dust {
  readonly mesh: THREE.Mesh; private readonly ground = Array.from({ length: WAYS }, () => new THREE.Vector4()); private readonly sands: Sands; private wait = 0; private asked = 0; private sand = false;
  constructor(sands: Sands) {
    this.sands = sands; const g = new THREE.InstancedBufferGeometry(), m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('number', new THREE.InstancedBufferAttribute(Float32Array.from({ length: PUFFS * 2 }, (_v, i) => (i >> 1) * (i & 1 ? 0.56984 : 0.754878) % 1), 2)); g.instanceCount = PUFFS;
    const own = attribute<'vec2'>('number', 'vec2'), beat = rotorClock.div(LIFE).add(own.x.mul(7)), age = fract(beat), turn = fract(own.y.add(floor(beat).mul(0.381966))), way = vec2(cos(turn.mul(Math.PI * 2)), sin(turn.mul(Math.PI * 2))), slot = turn.mul(WAYS), first = floor(slot).mod(WAYS), out = float(1).sub(float(1).sub(age).pow(2));
    const table = uniformArray(this.ground, 'vec4'), row = (k: F) => table.element(k.toInt()) as unknown as THREE.Node<'vec4'>, around = mix(row(first as F), row(first.add(1).mod(WAYS) as F), fract(slot)), here = mix(around.xy, around.zw, out), size = mix(0.8, 2.5, out), run = way.mul(out.mul(RUN).add(FROM));
    const middle = vec3(rotor.x.add(run.x), here.y.add(size.mul(0.3)), rotor.z.add(run.y)), below = float(1).sub(smoothstep(4, 13, rotor.y.sub(here.y))), strong = rotor.w.mul(MOST).mul(below).mul(here.x).mul(smoothstep(0, 0.12, age)).mul(float(1).sub(age)).mul(mix(0.6, 1, fract(own.x.mul(31))));
    // Turned to the eye, wide and low.
    const to = normalize(cameraPosition.sub(middle)), right = normalize(cross(vec3(0, 1, 0), to)), up = cross(to, right), wide = size.mul(step(0.002, strong)); m.positionNode = middle.add(right.mul(positionGeometry.x.mul(wide))).add(up.mul(positionGeometry.y.mul(wide).mul(0.55)));
    const p = varying(positionGeometry.xy) as unknown as V2, seen = varying(strong), spun = varying(own.x.mul(Math.PI * 2)), lumps = sin(p.x.mul(4.1).add(spun)).mul(0.25).add(sin(p.y.mul(5.3).sub(p.x.mul(2.7)).add(spun.mul(2))).mul(0.25)).add(0.5), soft = max(float(1).sub(dot(p, p)), 0);
    m.colorNode = hazed(lit(vec3(0.434, 0.319, 0.205) as V3, vec3(0, 1, 0) as V3, sunlight())); m.opacityNode = seen.mul(soft).mul(soft).mul(mix(0.75, 1.15, lumps));
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; this.mesh.visible = false;
  }
  private look(x: number, z: number, k: number, reach: number): [number, number] { const a = Math.PI * 2 * k / WAYS, u = x + Math.cos(a) * reach, v = z + Math.sin(a) * reach; return [this.sands.dry(u, v) ? 1 : 0, this.sands.level(u, v)]; }
  /** Looks at two places a frame, and at all of them only where one was sand. */
  follow(seconds: number, h: Helicopter): void {
    const { mesh, ground } = this; if (h.blows <= 0.05 || h.over >= HIGHEST) { mesh.visible = false; this.wait = this.asked = 0; this.sand = false; return; }
    this.wait -= seconds; if (this.wait > 0) return;
    for (let i = 0; i < ASKED; i++, this.asked++) { const reach = this.asked < WAYS ? NEAR : FAR, a = Math.PI * 2 * (this.asked % WAYS) / WAYS; this.sand ||= this.sands.dry(h.x + Math.cos(a) * reach, h.z + Math.sin(a) * reach); }
    if (this.asked < WAYS * 2) return; const { sand } = this; this.wait = LOOK; this.asked = 0; this.sand = false; if (!sand) { mesh.visible = false; return; }
    for (let k = 0; k < WAYS; k++) { const [a, b] = this.look(h.x, h.z, k, NEAR), [c, d] = this.look(h.x, h.z, k, FAR); ground[k]!.set(a, b, c, d); } mesh.visible = ground.some(g => g.x > 0 || g.z > 0);
  }
}
