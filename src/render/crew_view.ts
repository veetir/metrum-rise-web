// SPDX-License-Identifier: GPL-3.0-or-later
/** Draws the crews of the working vehicles and what they carry. */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { attribute, float, interleavedGradientNoise, modelWorldMatrix, normalize, positionWorld, screenCoordinate, step, uniform, varying, vec4 } from 'three/tsl';
import type { Pose } from '../drive/crew';
import type { Jobs } from '../drive/jobs';
import type { Warm } from './buildings';
import { Figure, type Look } from './figure';
import { hazed, lit, sunlight, type V3 } from './light';
import type { Shades } from './shades';

const RED = [0.72, 0.12, 0.10] as const, NAVY = [0.14, 0.17, 0.25] as const, BROWN = [0.25, 0.17, 0.12] as const;
const MEDICS: readonly Look[] = [{ name: '', file: 'medic_man', strides: { walk: 1.5, run: 3.1 }, wears: { 1: RED, 3: NAVY, 6: BROWN } }, { name: '', file: 'medic_woman', strides: { walk: 1.41, run: 2.9 }, wears: { 1: RED, 3: NAVY } }];
const ORANGE = [0.9, 0.42, 0.06] as const, BLACK = [0.05, 0.05, 0.05] as const;
export const HELPER: Look = { name: '', file: 'man', strides: { walk: 1.5, run: 3.1 }, wears: { 1: ORANGE, 2: ORANGE, 3: ORANGE, 4: BLACK } };
const WHITE = [0.9, 0.9, 0.88] as const, BEARER = { 1: [0.105, 0.11, 0.125], 2: WHITE, 3: [0.1, 0.105, 0.12], 4: BLACK, 5: BLACK, 11: [0.04, 0.04, 0.045] } as const;
const BEARERS: readonly Look[] = ([{ 0: [0.88, 0.7, 0.61], 6: BROWN }, { 0: [0.8, 0.61, 0.5], 6: [0.12, 0.1, 0.09] }] satisfies Look['wears'][]).map(own => ({ name: '', file: 'bearer', strides: { walk: 1.5, run: 3.1 }, wears: { ...BEARER, ...own } }));
/** The bed's frame over its wheels, and where its blanket begins at the feet, metres. */
const FRAME = 0.67, FEET = -0.95;

/** Puts a figure where and how someone stands, while they are to be seen. */
export function stand(figure: Figure, p: Pose, seconds: number, seen: boolean, shades: Shades): boolean {
  const { object } = figure; object.visible = p.on && p.gone < 1 && seen; if (!object.visible) return false;
  object.position.set(p.x, p.y, p.z); object.rotation.set(-p.tilt, p.heading + Math.PI, 0, 'YXZ'); figure.fade(p.gone); figure.breathe(seconds);
  if (p.clip) figure.act(p.clip, p.share); else { figure.pose(p.phase, p.walking, p.running); figure.arms(p.held, p.grip); figure.bow(p.bow); }
  if (!p.clip) shades.add(p.x, p.y, p.z, p.heading, 0.5, 1.78, 0.34, 0, 1 - p.gone, -1, 1, 0.16);
  return true;
}

/** A thing of a few parts in the colours of its materials, which a door can hide. */
class Thing {
  readonly group = new THREE.Group(); readonly parts = new Map<string, THREE.Mesh>(); readonly gone = uniform(0);
  static async load(name: string): Promise<Thing> {
    const { scene } = await new GLTFLoader().loadAsync(`/models/${name}.glb`), thing = new Thing(), v = new THREE.Vector3(), m = new THREE.MeshBasicNodeMaterial(); scene.updateMatrixWorld(true);
    m.colorNode = hazed(lit(varying(attribute<'vec3'>('paint', 'vec3')) as unknown as V3, normalize(varying(modelWorldMatrix.mul(vec4(attribute<'vec3'>('normal', 'vec3'), 0)).xyz)) as V3, sunlight(positionWorld as V3))); m.opacityNode = step(interleavedGradientNoise(screenCoordinate.xy), float(1).sub(thing.gone)); m.alphaTest = 0.5;
    for (const node of scene.children) {
      const at: number[] = [], normal: number[] = [], paint: number[] = [];
      node.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return; const g = (o.geometry as THREE.BufferGeometry).toNonIndexed(), p = g.getAttribute('position'), n = g.getAttribute('normal'), { color } = o.material as THREE.MeshStandardMaterial;
        for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); at.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).transformDirection(o.matrixWorld); normal.push(v.x, v.y, v.z); paint.push(color.r, color.g, color.b); }
      });
      const g = new THREE.BufferGeometry(); for (const [key, a] of [['position', at], ['normal', normal], ['paint', paint]] as const) g.setAttribute(key, new THREE.Float32BufferAttribute(a, 3)); const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; thing.parts.set(node.name, mesh); thing.group.add(mesh);
    }
    thing.group.visible = false; return thing;
  }
  put(x: number, y: number, z: number, heading: number, tilt: number, gone: number): void { const { group } = this; group.visible = gone < 1; group.position.set(x, y, z); group.rotation.set(tilt, heading, 0, 'YXZ'); this.gone.value = gone; }
}

export class CrewView {
  readonly group = new THREE.Group(); private readonly shades: Shades; private readonly medics: readonly Figure[]; private readonly helper: Figure; private readonly bearers: readonly Figure[]; private readonly stretcher: Thing; private readonly coffin: Thing;
  private constructor(shades: Shades, medics: readonly Figure[], helper: Figure, bearers: readonly Figure[], stretcher: Thing, coffin: Thing) { this.shades = shades; this.medics = medics; this.helper = helper; this.bearers = bearers; this.stretcher = stretcher; this.coffin = coffin; this.group.add(stretcher.group, coffin.group, ...[...medics, helper, ...bearers].map(f => f.object)); this.hide(); }
  static async load(shades: Shades): Promise<CrewView> { const [stretcher, coffin, helper, medics, bearers] = await Promise.all([Thing.load('stretcher'), Thing.load('coffin'), Figure.load(HELPER), Promise.all(MEDICS.map(l => Figure.load(l))), Promise.all(BEARERS.map(l => Figure.load(l)))]); return new CrewView(shades, medics, helper, bearers, stretcher, coffin); }
  async ready(warm: Warm): Promise<void> { for (const o of this.group.children) { const { visible } = o; o.visible = true; for (const m of o === this.stretcher.group || o === this.coffin.group ? o.children as THREE.Mesh[] : [...this.medics, this.helper, ...this.bearers].filter(f => f.object === o).map(f => f.mesh)) await warm.mesh(m); o.visible = visible; } }
  hide(): void { for (const o of this.group.children) o.visible = false; }

  show(seconds: number, { medics: m, helper, bearers: b }: Jobs, seen: (x: number, z: number) => boolean): void {
    const { shades, stretcher: s } = this, bed = m.stretcher, near = seen(m.x, m.z); this.medics.forEach((f, i) => stand(f, m.people[i]!, seconds, near, shades));
    stand(this.helper, helper.pose, seconds, seen(helper.pose.x, helper.pose.z), shades);
    const { coffin: c } = b, box = this.coffin; this.bearers.forEach((f, i) => stand(f, b.people[i]!, seconds, seen(c.x, c.z) || seen(b.people[i]!.x, b.people[i]!.z), shades));
    if (c.on && seen(c.x, c.z)) { box.put(c.x, c.y, c.z, c.heading, c.tilt, c.gone); if (!b.aboard) shades.add(c.x, c.y - (b.loose ? 0 : 0.53), c.z, c.heading, 0.6, 0.95, 2.1, 0, 1 - c.gone, -1, 1, 0.2); } else box.group.visible = false;
    if (!bed.on || !near) { s.group.visible = false; return; }
    s.put(bed.x, bed.y, bed.z, bed.heading, bed.tilt, bed.gone); const legs = s.parts.get('legs')!, blanket = s.parts.get('blanket')!; legs.scale.y = bed.legs; legs.position.y = FRAME * (1 - bed.legs);
    // Drawn up from the feet.
    blanket.visible = bed.drawn > 0.02; blanket.scale.z = Math.max(bed.drawn, 0.02); blanket.position.z = FEET * (1 - blanket.scale.z); shades.add(bed.x, bed.y, bed.z, bed.heading, 0.55, 0.9, 1.95, bed.tilt, 1 - bed.gone, -1, 1, 0.2);
  }
}
