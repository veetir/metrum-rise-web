// SPDX-License-Identifier: GPL-3.0-or-later
/** Draws the car wash while it works: its machine in pieces that move, and its water. At rest the building draws the machine. */
import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, cos, cross, dot, float, floor, fract, max, mix, normalize, positionGeometry, positionWorld, sin, smoothstep, step, uniform, varying, vec2, vec3 } from 'three/tsl';
import { SIDE, TOP, type Wash } from '../drive/wash.ts';
import type { BuildingsView } from './buildings';
import { hazed, lit, sunlight, type F, type V3 } from './light';

const KIND = 'autopesu', FILE = 'autopesu_machine_lod0.glb', PIECES = ['gantry', 'brush_left', 'brush_right', 'brush_top'] as const, X = 4;
/** Drops and mist; the nozzles from the gantry, on the inner face of each leg. */
const DROPS = 1500, NOZZLE = { x: 1.31, z: 0.045, y: [0.7, 1.15, 1.6, 2.05, 2.5, 2.95] };

export class WashView {
  readonly group = new THREE.Group();
  /** The gantry's place, the uprights' from it, the height of the brush across, and their turn. */ private readonly pose = uniform(new THREE.Vector4()); private readonly place = uniform(new THREE.Vector4()); private readonly water = uniform(new THREE.Vector2());
  private readonly buildings: BuildingsView; private readonly spray: THREE.Mesh; private machine: THREE.Mesh | undefined; private asked = false;
  constructor(buildings: BuildingsView) { this.buildings = buildings; this.group.add(this.spray = this.drops()); }

  follow(wash: Wash): void {
    const { machine, spray, buildings } = this, { bay } = wash;
    if (bay && !this.asked) { this.asked = true; this.fetch().catch((e: unknown) => { console.error(e); setTimeout(() => { this.asked = false; }, 5000); }); }
    const on = wash.working && machine !== undefined; if (machine && machine.visible !== on) { machine.visible = on; buildings.veil(on ? FILE : undefined); } spray.visible = wash.working; if (!wash.working) return;
    this.pose.value.set(wash.gantry, wash.across, wash.top, wash.spin); this.place.value.set(bay!.x, bay!.level, bay!.z, bay!.yaw); this.water.value.set(wash.time, wash.turning); if (machine) buildings.put(machine, bay!);
  }
  private async fetch(): Promise<void> {
    await this.buildings.fetch(KIND); const { pose } = this;
    const machine = await this.buildings.pieces(FILE, PIECES, (v, piece, turnOnly) => {
      const is = (k: number) => step(abs(piece.sub(k)), 0.5), left = is(1), right = is(2), top = is(3), side = right.sub(left), about = pose.w.mul(side), c = cos(about), s = sin(about), r = pose.w.mul(top).negate(), cr = cos(r), sr = sin(r);
      const a = vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s))), b = vec3(a.x, a.y.mul(cr).sub(a.z.mul(sr)), a.y.mul(sr).add(a.z.mul(cr))); if (turnOnly) return b as V3;
      // What has no number of its own, the door, stands.
      return b.add(vec3(side.mul(pose.y).add(X), top.mul(pose.z), pose.x.add(left.add(right).mul(SIDE.z)).add(top.mul(TOP.z))).mul(step(-0.5, piece))) as V3;
    });
    machine.visible = false; this.group.add(machine); this.machine = machine;
  }
  /** Drops from the nozzles to the middle, and mist off the brushes: each lives by its two numbers and the clock. */
  private drops(): THREE.Mesh {
    const g = new THREE.InstancedBufferGeometry(), numbers = new Float32Array(DROPS * 2), from = new Float32Array(DROPS * 3), { place, pose, water } = this;
    for (let i = 0; i < DROPS; i++) { numbers[i * 2] = (i * 0.754878 + 0.11) % 1; numbers[i * 2 + 1] = (i * 0.56984 + 0.37) % 1; const mist = i % 9 === 0, k = mist ? i / 9 : i; from[i * 3] = (k % 2 ? 1 : -1) * NOZZLE.x; from[i * 3 + 1] = NOZZLE.y[(k >> 1) % NOZZLE.y.length]!; from[i * 3 + 2] = mist ? 1 : 0; }
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('number', new THREE.InstancedBufferAttribute(numbers, 2)); g.setAttribute('nozzle', new THREE.InstancedBufferAttribute(from, 3)); g.instanceCount = DROPS;
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }), own = attribute<'vec2'>('number', 'vec2'), nozzle = attribute<'vec3'>('nozzle', 'vec3'), mist = nozzle.z, random = (seed: F): F => fract(sin(seed.mul(127.1)).mul(43758.5453)) as F, corner = positionGeometry.xy;
    const life = mix(mix(0.22, 0.38, own.y), mix(0.7, 1.2, own.y), mist), turns = water.x.div(life).add(own.x.mul(13)), age = fract(turns).toVar(), born = floor(turns), a = random(own.x.mul(7).add(born.mul(0.37)) as F).sub(0.5), b = random(own.y.mul(11).add(born.mul(0.61)) as F).sub(0.5), t = age.mul(life).toVar(), inward = step(0, nozzle.x).mul(-2).add(1), falls = float(1).sub(mist);
    const way = mix(vec3(inward.mul(mix(3, 4.6, own.y)), b.mul(1.6), a.mul(2.2)), vec3(inward.mul(0.7), b.mul(0.5).add(0.25), a.mul(1.6)), mist).toVar(), at = vec3(nozzle.x.add(X), nozzle.y, pose.x.add(NOZZLE.z)).add(way.mul(t)).sub(vec3(0, falls.mul(t).mul(t).mul(4.9), 0));
    const c = cos(place.w), s = sin(place.w), turned = (v: V3) => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s))) as V3, middle = turned(at as V3).add(place.xyz), to = cameraPosition.sub(middle), far = to.length(), eye = to.div(max(far, 0.01)) as V3, right = normalize(cross(vec3(0, 1, 0), eye)) as V3, up = cross(eye, right) as V3;
    // A drop is drawn along its flight as the eye sees it, never much thinner than a pixel.
    const flight = turned(way.sub(vec3(0, falls.mul(t).mul(9.8), 0)) as V3), along = normalize(vec2(dot(flight, right).add(1e-4), dot(flight, up))), size = mix(vec2(0.06, max(0.007, far.mul(0.0008))), vec2(mix(0.15, 0.55, age)), mist), line = mix(along, vec2(1, 0), mist), flat = line.mul(corner.x.mul(size.x)).add(vec2(line.y.negate(), line.x).mul(corner.y.mul(size.y)));
    m.positionNode = middle.add(right.mul(flat.x)).add(up.mul(flat.y));
    const strong = varying(water.y.mul(mix(float(1).sub(age.mul(0.5)).mul(0.8), smoothstep(0, 0.2, age).mul(float(1).sub(age)).mul(0.34), mist))), q = varying(corner); m.opacityNode = strong.mul(float(1).sub(smoothstep(0.1, 1, dot(q, q)))); m.colorNode = hazed(lit(vec3(0.86, 0.91, 0.94) as V3, vec3(0, 1, 0) as V3, sunlight(positionWorld as V3, 1.4, 0.12)));
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.visible = false; return mesh;
  }
}
