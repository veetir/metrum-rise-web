// SPDX-License-Identifier: GPL-3.0-or-later
/** Draws the jet ski and who rides it, its wake and its spray, and carries the camera behind it. */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { attribute, cameraPosition, dot, float, max, mix, normalize, normalWorld, positionWorld, pow, reflect } from 'three/tsl';
import type { World } from '../world/world.ts';
import type { Scooter } from '../play/scooter.ts';
import { hazed, lit, sky, sunColour, sunlight, sunDisc, time, toSun, type V3 } from './light';
import { CLOT, DROP, MIST, Spray } from './spray';
import type { Warm } from './buildings';
import { Figure, RIDER } from './figure';
import type { Wake } from './wake';

/** Half the width of its deck, and how deep a hollow it presses for itself on the plane. */
const HALF_WIDE_M = 0.40, HOLLOW_M = 0.20;
/** The pace at which the rider is bent the lowest, m/s. */
const TOP = 30;
const UP = new THREE.Vector3(0, 1, 0);
const smooth = (a: number, b: number, v: number) => { const t = Math.min(Math.max((v - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };

export class ScooterView {
  readonly group = new THREE.Group();
  private readonly hull = new THREE.Group();
  private readonly steer: THREE.Object3D | undefined;
  private readonly nozzle: THREE.Object3D | undefined;
  private readonly bucket: THREE.Object3D | undefined;
  private readonly steerRest = new THREE.Quaternion();
  readonly spray = new Spray();
  private owed = 0; private jetted = 0; private hollow = 0; private wasX = 0; private wasZ = 0;
  private readonly eye = new THREE.Vector3(); private bearing = 0; private readonly look = new THREE.Vector3();
  private readonly stern = new THREE.Vector3(); private readonly wanted = new THREE.Vector3(); private readonly lean = new THREE.Euler(); private readonly turn = new THREE.Quaternion(); private readonly loads = [0, 0];
  private readonly grips: readonly [THREE.Vector3, THREE.Vector3]; /** How far the rider is off the saddle. */ private up = 0;

  private constructor(model: THREE.Object3D, private readonly scooter: Scooter, private readonly world: World, private readonly wake: Wake, private readonly rider: Figure) {
    const paint = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const normal = normalize(normalWorld) as V3, view = normalize(cameraPosition.sub(positionWorld)) as V3;
    const back = reflect(view.negate(), normal) as V3, sun = sunlight();
    const shine = pow(float(1).sub(max(dot(normal, view), 0)), 5).mul(0.7).add(0.04);
    paint.colorNode = hazed(mix(lit(attribute<'vec4'>('color', 'vec4').rgb as V3, normal, sun), sky(back), shine)
      .add(sunDisc(back).mul(0.02)).add(sunColour.mul(0.88).mul(pow(max(dot(back, toSun), 0), 90)).mul(0.5).mul(sun)) as V3);
    model.traverse(o => { if (o instanceof THREE.Mesh) o.material = paint; });
    this.hull.add(model, rider.object); this.grips = [model.getObjectByName('grip_l')!.position, model.getObjectByName('grip_r')!.position];
    this.steer = model.getObjectByName('steer'); this.nozzle = model.getObjectByName('nozzle'); this.bucket = model.getObjectByName('bucket');
    if (this.steer) this.steerRest.copy(this.steer.quaternion);
    this.group.add(this.hull, this.spray.group);
    this.group.visible = false;
  }

  static async load(scooter: Scooter, world: World, wake: Wake): Promise<ScooterView> {
    const [file, rider] = await Promise.all([new GLTFLoader().loadAsync('/models/viri.glb'), Figure.load(RIDER)]);
    return new ScooterView(file.scene, scooter, world, wake, rider);
  }

  /** Compiles the rider ahead of the first ride. */
  async ready(warm: Warm): Promise<void> { this.group.visible = true; await warm.mesh(this.rider.mesh); this.group.visible = false; }
  /** Puts the eye behind the saddle at once. */
  begin(): void { this.bearing = this.scooter.heading; this.eye.set(0, -1e6, 0); this.hollow = this.up = 0; this.spray.clear(); }

  update(seconds: number, camera: THREE.PerspectiveCamera): void {
    const s = this.scooter, lake = this.world.level(s.x, s.z), [ax, az] = s.ahead, pace = Math.hypot(s.vx, s.vz);
    this.hollow += ((s.airborne ? 0 : HOLLOW_M * s.planing * (1 - 0.45 * smooth(0.08, 0.45, Math.abs(s.roll)))) - this.hollow) * (1 - Math.exp(-6 * seconds));
    // Leaning, it rises out of its hollow onto its low side, whose deck stays out of the water.
    this.hull.position.set(s.x, s.y - s.sits - this.hollow + Math.abs(Math.sin(s.roll)) * HALF_WIDE_M, s.z);
    this.hull.quaternion.setFromEuler(this.lean.set(-s.pitch, s.heading + Math.PI, s.roll, 'YXZ'));
    this.steer?.quaternion.copy(this.steerRest).multiply(this.turn.setFromAxisAngle(UP, s.turned * 0.436));
    if (this.nozzle) this.nozzle.rotation.y = -s.turned * 0.349;
    if (this.bucket) this.bucket.rotation.x = -s.bucket * 1.36;
    // Up off the saddle over the waves, the knees taking the blows.
    const wants = Math.min(s.planing * 0.35 + (s.airborne ? 0.5 : 0) + Math.min(s.landed / 5, 0.5), 1); this.up += (wants - this.up) * (1 - Math.exp(-7 * seconds));
    if (this.steer) { this.rider.blow(pace); this.rider.astern(this.steer.position, this.steer.quaternion, this.grips, this.up, s.roll, Math.min(pace / TOP, 1)); }
    this.hull.updateMatrixWorld();

    const stern = this.stern.set(0, 0, -1.45).applyMatrix4(this.hull.matrixWorld);
    this.wake.boat.value.set(s.x, s.y, s.z, 1); this.wake.aboard.value.copy(this.hull.matrixWorld).invert();
    this.wake.lay(s.x, s.z, ax, az, stern, pace, s.jet, !s.airborne);
    if (s.landed > 0) this.wake.splash(s.x, s.z, Math.min(s.landed / 5, 1));

    this.fling(seconds, lake, ax, az, stern, pace);
    this.follow(seconds, camera, pace);
    this.spray.done(camera, s.vx, s.vz);
  }

  /** Sheets off both sides, more off the one it leans on, with what they break into; and the jet's tail. */
  private fling(seconds: number, lake: number, ax: number, az: number, stern: THREE.Vector3, pace: number): void {
    const s = this.scooter, { spray } = this, sx = az, sz = -ax, some = Math.random, wet = s.airborne ? 0 : 1, going = smooth(1.5, 9, pace) * wet;
    // It ploughs with its bow at first; on the plane only the middle and the stern are in the water.
    const front = 1.25 - 0.45 * s.planing, back = front - 1.75, push = 0.75 + 0.45 * s.jet, plough = Math.exp(-(((pace - 7) / 4) ** 2));
    const off = s.vx * sx + s.vz * sz, clock = time.value, { loads } = this;
    for (let side: 0 | 1 = 0; ; side = 1) {
      // Side 0 is its left. It leans to the left with a negative roll.
      const way = side ? -1 : 1, load = Math.max(going * (1 - way * s.roll * 1.5 + way * off * 0.10), 0); loads[side] = load;
      for (let i = 0; i < Spray.stations; i++) {
        const k = (i + 0.5) / Spray.stations, along = front + (back - front) * k, wide = 0.40 + 0.18 * smooth(0, 0.5, k), press = smooth(0.01, 0.3, k) * (1 - smooth(0.74, 0.99, k)) * load, uneven = 1 + 0.09 * Math.sin(clock * 23 + k * 4 + side * 2) + 0.05 * Math.sin(clock * 37 - k * 7 + side * 4), hard = Math.sqrt(press) * push * uneven;
        const lift = (1.5 + 0.075 * pace + 1.3 * plough) * hard, out = (1.5 + 0.13 * pace + 1.5 * k) * hard, kept = 0.74 - 0.22 * k;
        spray.edge(side, i, s.x + ax * along + sx * way * wide, lake + 0.02, s.z + az * along + sz * way * wide, s.vx * kept + sx * way * out, lift, s.vz * kept + sz * way * out, press > 0.02 ? Math.min(press, 1.5) : 0);
      }
      if (side) break;
    }
    const both = loads[0]! + loads[1]!, dx = s.x - this.wasX, dz = s.z - this.wasZ, near = dx * dx + dz * dz < 9 ? 1 : 0; this.wasX = s.x; this.wasZ = s.z;
    if (going > 0.02) for (this.owed += seconds * (1700 + 230 * pace) * push * Math.min(both, 2.4); this.owed >= 1; this.owed--) {
      const ago = some(), side = some() * both < loads[0]! ? 1 : -1, load = loads[side > 0 ? 0 : 1]!, k = some(), along = front + (back - front) * k, wide = 0.38 + 0.2 * k, kind = some();
      const hard = Math.sqrt(load) * push * (0.45 + 0.85 * some()), lift = (1.5 + 0.08 * pace + 1.4 * plough) * hard, out = (1.3 + 0.14 * pace + 1.6 * k) * hard, kept = 0.35 + 0.42 * some();
      const x = s.x + ax * along + sx * side * wide - dx * ago * near, z = s.z + az * along + sz * side * wide - dz * ago * near, vx = s.vx * kept + sx * side * out + some() - 0.5, vz = s.vz * kept + sz * side * out + some() - 0.5;
      if (kind < 0.48) spray.throw(DROP, x, lake + 0.05, z, vx, lift * (0.8 + 0.7 * some()), vz, 0.003 + some() ** 5 * 0.010, 0.05, ago * seconds);
      else if (kind < 0.982) spray.throw(CLOT, x, lake + 0.02, z, vx * 0.85, lift * 0.72, vz * 0.85, 0.03 + some() ** 2 * 0.085, 0.05, ago * seconds);
      else spray.throw(MIST, x, lake + 0.12, z, vx * 0.7, lift * 0.55, vz * 0.7, 0.25 + some() * 0.3, 0.3, ago * seconds);
    }
    // The jet boils up behind, higher the harder it works.
    if (s.jet > 0.05 && wet) for (this.jetted += seconds * 1300 * s.jet; this.jetted >= 1; this.jetted--) {
      const ago = some(), kind = some(), x = stern.x - dx * ago * near + (some() - 0.5) * 0.3, z = stern.z - dz * ago * near + (some() - 0.5) * 0.3, up = (1.0 + 2.4 * some()) * s.jet, vx = s.vx * 0.22 - ax * 1.5 + (some() - 0.5) * 2, vz = s.vz * 0.22 - az * 1.5 + (some() - 0.5) * 2;
      if (kind < 0.55) spray.throw(DROP, x, lake + 0.05, z, vx, up * 1.15, vz, 0.003 + some() ** 5 * 0.011, 0.05, ago * seconds);
      else if (kind < 0.97) spray.throw(CLOT, x, lake, z, vx, up * 0.8, vz, 0.03 + some() ** 2 * 0.09, 0.05, ago * seconds);
      else spray.throw(MIST, x, lake + 0.2, z, vx, up * 0.5, vz, 0.3 + some() * 0.35, 0.3, ago * seconds);
    }
    if (s.landed > 0) for (let i = 0; i < Math.min(s.landed * 130, 600); i++) {
      const a = some() * 6.283, ox = Math.sin(a), oz = Math.cos(a), hard = Math.min(s.landed / 3, 1.6), out = (1.4 + 2.2 * some()) * hard, up = (1 + 2.4 * some()) * hard;
      spray.throw(i % 3 ? DROP : CLOT, s.x + ox * 0.7, lake + 0.05, s.z + oz * 0.7, s.vx * 0.6 + ox * out, up, s.vz * 0.6 + oz * out, i % 3 ? 0.004 + some() ** 5 * 0.012 : 0.03 + some() ** 2 * 0.10, 0.05, 0);
    }
    this.wake.fall(loads[0]! * push, loads[1]! * push, 0.95 + 0.055 * pace, back);
  }

  private follow(seconds: number, camera: THREE.PerspectiveCamera, pace: number): void {
    const s = this.scooter, jump = this.eye.y < -1e5;
    this.bearing += (s.heading - this.bearing) * (jump ? 1 : 1 - Math.exp(-(1.6 + pace * 0.16) * seconds));
    const far = 5.2 + pace * 0.07, high = 2.05 + pace * 0.02, bx = Math.sin(this.bearing), bz = Math.cos(this.bearing);
    const wanted = this.wanted.set(s.x + bx * far, s.y + high, s.z + bz * far);
    if (jump) this.eye.copy(wanted); else { this.eye.x = wanted.x; this.eye.z = wanted.z; this.eye.y += (wanted.y - this.eye.y) * (1 - Math.exp(-5 * seconds)); }
    this.eye.y = Math.max(this.eye.y, this.world.top(this.eye.x, this.eye.z) + 0.8);
    camera.position.copy(this.eye);
    this.look.set(s.x - bx * 4, s.y * 0.4 + this.world.level(s.x, s.z) * 0.6 + 0.95, s.z - bz * 4);
    camera.up.set(0, 1, 0); camera.lookAt(this.look); camera.rotateZ(-s.roll * 0.10);
    camera.fov = 66 + pace * 0.55; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  }
}
