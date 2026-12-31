// SPDX-License-Identifier: GPL-3.0-or-later
/** The flashing lights on a vehicle's roof: a halo at each, and what an ambulance's throw on the street at its sides after dark. */
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, dot, exp, max, mix, positionGeometry, smoothstep, uniform, uniformArray, varying, vec3, vec4 } from 'three/tsl';
import type { F, V2, V3 } from './light';
import { lifted } from './shades';

/** Halos at most; how far the light on the street reaches, how strong it is, and how wide a halo is, metres. */
const MOST = 4, REACH = 11, STRENGTH = 20, HALO = 0.3;
const BLUE = new THREE.Vector3(0.12, 0.3, 1), AMBER = new THREE.Vector3(1, 0.42, 0.04);

export class Beacons {
  readonly mesh: THREE.Mesh; /** The vehicle's place. */ private readonly on = uniform(new THREE.Matrix4()); private readonly at = Array.from({ length: MOST }, () => new THREE.Vector4()); private readonly colour = uniform(new THREE.Vector3()); /** How brightly the left and the right shine; how dark it is; the light over the street, aside and up, 0 for none. */ private readonly flash = uniform(new THREE.Vector4()); private readonly side = uniform(new THREE.Vector3());
  constructor() {
    const g = new THREE.BufferGeometry(), corners: number[] = [], which: number[] = [], index: number[] = [];
    for (let k = 0; k < MOST + 2; k++) { for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) { corners.push(x, y, 0); which.push(k); } index.push(...[0, 1, 2, 0, 2, 3].map(i => i + k * 4)); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3)); g.setAttribute('which', new THREE.Float32BufferAttribute(which, 1)); g.setIndex(index);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }), { flash, colour, side, on } = this;
    const k = attribute<'float'>('which', 'float'), own = positionGeometry.xy, row = uniformArray(this.at, 'vec4').element(k.min(MOST - 1).toInt()) as unknown as THREE.Node<'vec4'>, street = k.greaterThan(MOST - 0.5), left = k.lessThan(MOST + 0.5).select(1, -1) as F;
    const lamp = on.mul(vec4(row.xyz, 1)).xyz as V3, to = cameraPosition.sub(lamp), way = to.div(max(to.length(), 0.01)) as V3, right = vec3(way.z, 0, way.x.negate()).normalize() as V3, up = way.cross(right) as V3;
    const halo = lamp.add(way.mul(0.12)).add(right.mul(own.x).add(up.mul(own.y)).mul(HALO).mul(row.w.abs())), flat = lifted(on.mul(vec4(side.x.mul(left).add(own.x.mul(REACH)), 0.05, side.z.add(own.y.mul(REACH)), 1)).xyz as V3);
    m.positionNode = street.select(flat, halo) as V3;
    const seen = varying(street.select(left.greaterThan(0).select(flash.x, flash.y).mul(flash.z), row.w.greaterThan(0).select(flash.x, flash.y).mul(mix(0.12, 1, flash.z)))), q = varying(own) as unknown as V2, ground = varying(street.select(1, 0)), off = q.mul(REACH) as V2, d2 = dot(off, off).add(side.y.mul(side.y)) as F;
    // A lamp over flat ground, held back where it is brightest, as an eye does it.
    const lit = side.y.mul(STRENGTH).div(d2.mul(d2.sqrt())).mul(smoothstep(1, 0.4, dot(q, q).sqrt())), held = lit.div(lit.add(1)).mul(0.5); m.colorNode = vec4(colour.mul(mix(exp(dot(q, q).mul(-5)).mul(1.6).mul(smoothstep(1, 0.7, dot(q, q).sqrt())), held, ground)).mul(seen), 1);
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 7; this.mesh.visible = false;
  }
  /** The places of a vehicle's beacons, and whether they are an ambulance's. */
  fit(places: readonly (readonly number[])[], blue: boolean, long: number, wide: number, high: number): void {
    this.at.forEach((v, i) => { const p = places[i]; if (p) v.set(p[0]!, p[1]!, p[2]!, p[0]! > 0 ? 1 : -1); else v.set(0, 0, 0, 0); }); this.colour.value.copy(blue ? BLUE : AMBER); this.side.value.set(wide / 2 + 0.3, blue ? high + 0.3 : 0, long / 4);
  }
  show(on: THREE.Matrix4, left: number, right: number, night: number): void { const { mesh } = this; mesh.visible = left > 0.001 || right > 0.001; if (!mesh.visible) return; this.on.value.copy(on); this.flash.value.set(left, right, night, 0); }
}
