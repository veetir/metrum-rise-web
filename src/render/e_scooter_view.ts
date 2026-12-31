// SPDX-License-Identifier: GPL-3.0-or-later
/** Draws the e-scooter and whoever rides it: turned bars, rolling wheels on their springs, its stand, its lamp, and the rider's fall. */
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, float, frontFacing, normalize, normalWorld, positionWorld } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LONG, type EScooter } from '../drive/e_scooter.ts';
import { BACK, TUMBLE } from '../drive/scooter_fall.ts';
import { lerp, smoothstep } from '../drive/sums.ts';
import type { Warm } from './buildings';
import type { Figure } from './figure';
import { glossy, hazed, lamp, lampWay, light, sunlight, type F, type V3 } from './light';
import type { Shades } from './shades';

/** The stand folded up, radians; the lamp on the bars, the way it shines and how strong it is; it is lit with the sun under this, degrees. */
const FOLDED = 88 * Math.PI / 180, LAMP_AT = new THREE.Vector3(0, 0.6, 0.07), SHINES = new THREE.Vector3(0, -0.16, 1).normalize(), LAMP = 24, LIT_UNDER = 2;
/** How much of a run is in the steps back to it. */
const HURRY = 0.3;
const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0);

export class EScooterView {
  readonly group: THREE.Object3D; private readonly steer: THREE.Object3D; private readonly stand: THREE.Object3D; private readonly wheels: THREE.Object3D[]; private readonly steerRest: THREE.Quaternion; private readonly rests: { turn: THREE.Quaternion; y: number; at: THREE.Vector3 }[]; private readonly shades: Shades;
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ'); private readonly q = new THREE.Quaternion(); private readonly deck = new THREE.Quaternion(); private readonly v = new THREE.Vector3(); /** The part of the fall whose first pose is kept. */ private kept = 0; private shines = false;

  static async load(shades: Shades): Promise<EScooterView> { return new EScooterView((await new GLTFLoader().loadAsync('/models/skuut.glb')).scene, shades); }
  private constructor(model: THREE.Object3D, shades: Shades) {
    this.group = model; this.shades = shades; model.visible = false; model.rotation.order = 'YXZ'; const part = (name: string) => model.getObjectByName(name)!; this.steer = part('steer'); this.stand = part('stand'); this.wheels = [part('wheel_front'), part('wheel_rear')];
    this.steerRest = this.steer.quaternion.clone(); this.rests = this.wheels.map(w => ({ turn: w.quaternion.clone(), y: w.position.y, at: w.position.clone() }));
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }), normal = normalize(normalWorld.mul(frontFacing.select(1, -1))) as V3;
    m.colorNode = hazed(glossy(attribute<'vec4'>('color', 'vec4').rgb as V3, normal, normalize(cameraPosition.sub(positionWorld)) as V3, float(0.5) as F, float(0) as F, sunlight(), float(1) as F, 0.6)); model.traverse(o => { if (o instanceof THREE.Mesh) { o.material = m; o.frustumCulled = false; } });
  }
  async ready(warm: Warm): Promise<void> { const all: THREE.Mesh[] = []; this.group.visible = true; this.group.traverse(o => { if (o instanceof THREE.Mesh) all.push(o); }); for (const m of all) await warm.mesh(m); this.group.visible = false; }
  hide(): void { this.group.visible = false; this.kept = 0; if (this.shines) { this.shines = false; lamp.value.w = 0; } }

  update(s: EScooter, figure: Figure | undefined): void {
    const { group, steer, stand, wheels, rests, q, v, shades } = this, heading = s.heading + Math.PI; group.visible = true; group.position.set(s.x, s.y + s.lift, s.z); group.rotation.set(-s.tilt, heading, s.roll);
    steer.quaternion.copy(this.steerRest).multiply(q.setFromAxisAngle(UP, s.bars)); stand.quaternion.setFromAxisAngle(RIGHT, s.ridden ? FOLDED : 0);
    wheels.forEach((w, i) => { const rest = rests[i]!; w.quaternion.copy(rest.turn).multiply(q.setFromAxisAngle(RIGHT, i ? s.rearRolled : s.rolled)); w.position.y = rest.y + s.dips[i]!; }); group.updateMatrixWorld(true);
    const lit = s.ridden && light.height < LIT_UNDER; if (lit) { v.copy(LAMP_AT).applyMatrix4(steer.matrixWorld); lamp.value.set(v.x, v.y, v.z, LAMP); lampWay.value.copy(SHINES).transformDirection(steer.matrixWorld); } else if (this.shines) lamp.value.w = 0; this.shines = lit;
    const lies = s.down ? s.fall.lying : 0; shades.add(s.x, s.floor, s.z, heading, lerp(0.16, 0.36, lies), lerp(0.24, 0.12, lies), LONG, s.tilt, 1, -1, 1, 0.1); if (!figure) return;
    figure.object.visible = true; figure.blow(Math.abs(s.speed)); if (s.down) this.thrown(s, figure); else { this.kept = 0; figure.object.position.copy(group.position); figure.object.quaternion.copy(group.quaternion); figure.ride(steer.position, steer.quaternion, s.bent, s.weight); }
    figure.object.updateMatrixWorld(true); const p = figure.object.position, flat = s.down ? smoothstep(0.2, 0.5, s.fall.seconds) * (1 - smoothstep(1.3, 2.2, s.fall.seconds)) : 0;
    shades.add(p.x, s.down ? p.y : s.floor, p.z, s.down ? s.fall.facing : heading, 0.5, lerp(1.88, 0.4, flat), lerp(0.34, 1.5, flat), 0, 1, -1, 1, 0.16);
  }
  /** Where the fall has them; each part grows out of the pose before it. */
  private thrown({ fall, x, y, z, heading }: EScooter, figure: Figure): void {
    const { object } = figure, { deck, v } = this, { seconds, upFor } = fall, part = upFor < 0 ? 1 : fall.walks ? 2 : 3; if (this.kept < part) { this.kept = part; figure.hold(); }
    deck.setFromEuler(this.euler.set(0, heading + Math.PI, 0)); v.set(x, y, z); object.position.set(fall.x, fall.y, fall.z); object.quaternion.setFromEuler(this.euler.set(0, fall.facing, 0));
    if (part === 1) { figure.tumble(Math.min(seconds, TUMBLE)); figure.easeFromHeld(smoothstep(0, 0.2, seconds)); const off = 1 - smoothstep(0, 0.25, seconds); object.position.lerp(v, off); object.quaternion.slerp(deck, off); }
    else if (part === 2) { const { walk, run } = figure.strides; figure.pose(upFor * BACK / lerp(walk, run, HURRY) % 1, 1, HURRY); figure.easeFromHeld(smoothstep(0, 0.2, upFor)); }
    else { const on = fall.mounted; figure.ride(this.steer.position, this.steer.quaternion, 0, 0); figure.easeFromHeld(on); object.position.lerp(v, on); object.quaternion.slerp(deck, on); }
  }
}
