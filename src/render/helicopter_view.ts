// SPDX-License-Identifier: GPL-3.0-or-later
/** Draws the helicopter: its body, glass, turning rotors and lamps, the wind under it and the dust that raises. Its nose is towards -z, its middle on the ground under the mast. */
import { cornersOf } from './corners.ts';
import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cos, dot, exp, float, max, mix, modelWorldMatrix, normalize, positionLocal, positionWorld, pow, sin, smoothstep, step, uniform, uniformArray, varying, vec2, vec3, vec4 } from 'three/tsl';
import type { Helicopter } from '../drive/helicopter.ts';
import { smoothstep as smooth } from '../drive/sums.ts';
import type { Warm } from './buildings';
import { rotor, rotorClock } from './downwash';
import { Dust, type Sands } from './dust';
import made from '../../made/helicopter.json' with { type: 'json' };
import { glossy, hazed, light, sunlight, type F, type V2, type V3 } from './light';
import type { Shades } from './shades';

/** Upper and lower colour, the line between them, and the lettering of the one that has it, as a screen shows them. */
const PAINTS: readonly (readonly (readonly [number, number, number])[])[] = [
  [[0.72, 0.09, 0.06], [0.88, 0.88, 0.86], [0.1, 0.1, 0.11]], [[0.1, 0.24, 0.5], [0.88, 0.88, 0.86], [0.8, 0.62, 0.16]], [[0.2, 0.21, 0.23], [0.12, 0.12, 0.13], [0.75, 0.3, 0.08]],
  /* MEDIHELI */ [[0.92, 0.91, 0.87], [0.05, 0.36, 0.36], [0.93, 0.45, 0.1], [0.04, 0.24, 0.26]],
];
export const HELICOPTER = { name: 'Helicopter', paints: PAINTS.map(p => p[0]!) };
/** Its cabin's width and length, for those who walk round it, and its height. */
export const CABIN = [2.2, 4.4, 2.9] as const;
const PART = { door: 1, rotor: 2, tail: 3, pilot: 4, letters: 5, doorLetters: 6 }, GLOWS = 5, DISC = 6;
/** Where the pilot's door hangs, right and back, how far it swings, and the tail rotor's middle, up and back. */
const HINGE = [0.7, -2.565] as const, SWING = 1.15, TAIL_AT = [2.98, 6.3] as const, HUB = 3.2;
/** The share of full speed at which the blades start to blur, and where only their disc is left. */
const BLUR = [0.3, 0.62] as const, DISC_SEEN = 0.13;
/** Lamps: place, colour, strength, and when a flash starts and how long it burns, twice, in each period; one without any burns steadily. Red is left and green right. */
const PERIOD = 1.4, LAMPS = [
  [-1.2, 2.09, 4.86, 1, 0.04, 0.02, 2.5, 0, 9, 0, 0], [1.2, 2.09, 4.86, 0.02, 1, 0.25, 2.5, 0, 9, 0, 0], [0, 3.57, 6.5, 1, 0.04, 0.02, 7, 0, 0.16, 0, 0], [0, 0.47, 0.6, 1, 0.04, 0.02, 7, 0.7, 0.16, 0, 0], [0, 3.2, 6.82, 1, 0.98, 0.94, 5, 0.3, 0.06, 0.45, 0.06],
] as const;

export class HelicopterView {
  readonly group = new THREE.Group(); readonly dust: Dust;
  private readonly turns = uniform(new THREE.Vector4()); /** The door, the pilot, the letters, the blur. */ private readonly state = uniform(new THREE.Vector4(0, 1, 0, 0)); private readonly paints = [0, 1, 2, 3].map(() => new THREE.Vector3()); private readonly beat = uniform(-1); private readonly pixel = uniform(0);
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ'); private readonly whole = new THREE.Matrix4(); private readonly own: THREE.Mesh[] = []; private readonly shades: Shades; private readonly sands: Sands; private clock = 0;

  static async load(sands: Sands, shades: Shades): Promise<HelicopterView> { const answer = await fetch('/aircraft/helicopter.bin'); if (!answer.ok) throw new Error('Could not load the helicopter'); return new HelicopterView(await answer.arrayBuffer(), sands, shades); }
  private constructor(raw: ArrayBuffer, sands: Sands, shades: Shades) {
    this.shades = shades; this.sands = sands; this.dust = new Dust(sands); this.group.visible = false; const n = made.corners, parts = cornersOf(raw, n, 0, 'air'), index = new THREE.BufferAttribute(new Uint16Array(raw, n * 24).slice(), 1);
    const shape = (first: number, count: number) => {
      const g = new THREE.BufferGeometry(); for (const [key, a] of Object.entries(parts)) g.setAttribute(key, a); g.setIndex(index); g.setDrawRange(first, count); return g;
    };
    this.own.push(new THREE.Mesh(shape(0, made.solid), this.solid()), new THREE.Mesh(shape(made.solid, made.glass), this.glass()), new THREE.Mesh(shape(made.solid + made.glass, made.blades), this.blades()), new THREE.Mesh(lamps(), this.lit()));
    this.own.forEach((m, i) => { m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = [0, 5, 6, 7][i]!; }); this.group.add(...this.own, this.dust.mesh); this.wear(0);
  }
  async ready(warm: Warm): Promise<void> { this.group.visible = this.dust.mesh.visible = true; for (const m of [...this.own, this.dust.mesh]) await warm.mesh(m); this.group.visible = this.dust.mesh.visible = false; }

  wear(paint: number): void { const of = PAINTS[paint]!, c = new THREE.Color(); this.paints.forEach((v, i) => { const p = of[i] ?? of[0]!; c.setRGB(...p, THREE.SRGBColorSpace); v.set(c.r, c.g, c.b); }); this.state.value.z = of[3] ? 1 : 0; }
  crew(open: number, seated: boolean): void { this.state.value.x = open; this.state.value.y = seated ? 1 : 0; }
  hide(): void { this.group.visible = false; rotor.value.w = 0; }

  update(seconds: number, h: Helicopter, camera: THREE.PerspectiveCamera): void {
    const { whole, shades } = this; this.group.visible = true; whole.makeRotationFromEuler(this.euler.set(h.pitch, h.heading, -h.bank)).setPosition(h.x, h.y, h.z); for (const m of this.own) { m.matrix.copy(whole); m.matrixWorldNeedsUpdate = true; }
    this.turns.value.set(Math.sin(h.spin), Math.cos(h.spin), Math.sin(h.tail), Math.cos(h.tail)); this.state.value.w = smooth(BLUR[0], BLUR[1], h.rotor); this.clock = (this.clock + seconds) % PERIOD; this.beat.value = h.running && h.rotor > 0.1 ? this.clock : -1; this.pixel.value = 2 * Math.tan(camera.fov * Math.PI / 360) / 1084;
    const e = whole.elements; rotor.value.set(h.x + e[4]! * HUB, h.y + e[5]! * HUB, h.z + e[6]! * HUB, h.blows); rotorClock.value = h.clock; this.dust.follow(seconds, h);
    // Its shadow lies where the sun throws it, on the ground there: the cabin's, and the tail's from further up.
    const s = Math.max(light.sun[1], 0.16), throwX = -light.sun[0] / s, throwZ = -light.sun[2] / s, seen = 1 - 0.5 * smooth(20, 200, h.over), nx = -Math.sin(h.heading), nz = -Math.cos(h.heading);
    const lay = (ahead: number, up: number, wide: number, high: number, long: number) => {
      const from = h.y + up; let y = h.floor, x = 0, z = 0; for (let i = 0; i < 3; i++) { const by = Math.max(from - y, 0); x = h.x + nx * ahead + throwX * by; z = h.z + nz * ahead + throwZ * by; if (i < 2 && h.over > 0) y = this.sands.level(x, z); }
      shades.add(x, y, z, h.heading, wide, high, long, 0, seen, -1, 1, 0.25 + h.over * 0.01);
    };
    lay(0.4, 0.3, 1.9, 2.4, 4.8); lay(-4.3, 1.9, 0.5, 0.9, 4.8); lay(-6.4, 2.2, 0.25, 1.4, 0.9);
  }

  /** Where a corner is with its part turned, or which way it faces. */
  private moved(v: V3, turnOnly: boolean): V3 {
    const { turns, state } = this, part = attribute<'vec4'>('part', 'vec4').x.mul(255), is = (k: number) => step(abs(part.sub(k)), 0.5), at = turnOnly ? 0 : 1, angle = state.x.mul(SWING), c = cos(angle), s = sin(angle);
    const dx = v.x.sub(HINGE[0] * at), dz = v.z.sub(HINGE[1] * at), door = vec3(dx.mul(c).add(dz.mul(s)).add(HINGE[0] * at), v.y, dz.mul(c).sub(dx.mul(s)).add(HINGE[1] * at)), top = vec3(v.x.mul(turns.y).add(v.z.mul(turns.x)), v.y, v.z.mul(turns.y).sub(v.x.mul(turns.x)));
    const ty = v.y.sub(TAIL_AT[0] * at), tz = v.z.sub(TAIL_AT[1] * at), tail = vec3(v.x, ty.mul(turns.w).sub(tz.mul(turns.z)).add(TAIL_AT[0] * at), ty.mul(turns.z).add(tz.mul(turns.w)).add(TAIL_AT[1] * at));
    const out = mix(mix(mix(v, door, is(PART.door).add(is(PART.doorLetters))), top, is(PART.rotor)), tail, is(PART.tail)); if (turnOnly) return out as V3;
    return out.mul(float(1).sub(is(PART.pilot).mul(float(1).sub(state.y))).sub(is(PART.letters).add(is(PART.doorLetters)).mul(float(1).sub(state.z)))) as V3;
  }
  private facing(): V3 { return normalize(varying(modelWorldMatrix.mul(vec4(this.moved(attribute<'vec4'>('normal', 'vec4').xyz as V3, true), 0)).xyz)) as V3; }
  private solid(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial(), tone = attribute<'vec4'>('tone', 'vec4'), paint = attribute<'vec4'>('part', 'vec4').y.mul(255), own = uniformArray(this.paints, 'vec3'), painted = step(0.5, paint).mul(step(paint, 4.5)), k = max(paint.sub(0.5), 0).min(3).toInt();
    m.positionNode = this.moved(positionLocal as V3, false); const colour = varying(mix(pow(tone.rgb, 2.2), own.element(k) as unknown as V3, painted)) as unknown as V3, look = varying(vec2(mix(tone.a, 0.14, painted), step(abs(paint.sub(GLOWS)), 0.5))) as unknown as V2, normal = this.facing(), view = normalize(cameraPosition.sub(positionWorld)) as V3;
    m.colorNode = hazed(glossy(colour, normal, view, look.x as F, float(0) as F, sunlight(), float(1) as F, 0.6).add(colour.mul(look.y).mul(0.8)) as V3); return m;
  }
  private glass(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }), normal = this.facing(), view = normalize(cameraPosition.sub(positionWorld)) as V3; m.positionNode = this.moved(positionLocal as V3, false);
    m.colorNode = hazed(glossy(vec3(0.0048, 0.0085, 0.01) as V3, normal, view, float(0.03) as F, float(0) as F, sunlight(), float(1) as F, 0.6)); m.opacityNode = mix(0.34, 1, pow(float(1).sub(abs(dot(normal, view))), 4).mul(0.7)); return m;
  }
  /** The blades fade into a disc as they get too fast to see. */
  private blades(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }), tone = varying(pow(attribute<'vec4'>('tone', 'vec4').rgb, 2.2)) as unknown as V3, disc = varying(step(abs(attribute<'vec4'>('part', 'vec4').y.mul(255).sub(DISC)), 0.5)), normal = this.facing(), view = normalize(cameraPosition.sub(positionWorld)) as V3;
    m.positionNode = this.moved(positionLocal as V3, false); m.colorNode = hazed(glossy(tone, mix(normal, normal.negate(), step(dot(normal, view), 0)) as V3, view, float(0.55) as F, float(0) as F, sunlight(), float(1) as F)); m.opacityNode = mix(float(1).sub(this.state.w.mul(0.84)), this.state.w.mul(DISC_SEEN), disc); return m;
  }
  /** A small bright core in a soft halo that shows across the map. */
  private lit(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }), corner = attribute<'vec2'>('corner', 'vec2'), burns = attribute<'vec4'>('burns', 'vec4'), { beat } = this, during = (a: F, long: F) => step(a, beat).mul(step(beat, a.add(long)));
    const middle = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(positionLocal, 1))), size = max(0.32, this.pixel.mul(2.4).mul(max(middle.z.negate(), 0.01))).mul(max(during(burns.x as F, burns.y as F), during(burns.z as F, burns.w as F).mul(step(0.01, burns.w)))).mul(step(0, beat));
    m.vertexNode = cameraProjectionMatrix.mul(middle.add(vec4(corner.mul(size), 0, 0))); const q = varying(corner) as unknown as V2, r = dot(q, q), colour = varying(attribute<'vec4'>('glow', 'vec4')) as unknown as THREE.Node<'vec4'>;
    m.colorNode = colour.rgb.mul(exp(r.mul(-11)).mul(0.3).mul(smoothstep(1, 0.5, r))).add(mix(colour.rgb, vec3(1), 0.35).mul(smoothstep(0.05, 0.015, r))).mul(colour.a); return m;
  }
}
function lamps(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), at: number[] = [], corner: number[] = [], glow: number[] = [], burns: number[] = [], index: number[] = [];
  LAMPS.forEach(([x, y, z, r, gr, b, e, ...f], i) => { for (const c of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) { at.push(x, y, z); corner.push(...c); glow.push(r, gr, b, e); burns.push(...f); } index.push(...[0, 1, 2, 0, 2, 3].map(k => i * 4 + k)); });
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 2)); g.setAttribute('glow', new THREE.Float32BufferAttribute(glow, 4)); g.setAttribute('burns', new THREE.Float32BufferAttribute(burns, 4)); g.setIndex(index); return g;
}
