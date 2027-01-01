// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three/webgpu';
import type { World } from '../world/world.ts';
import type { WaterPlants } from '../world/water_plants.ts';
import { Roots } from './roots.ts';
import { HANDHELD } from '../ui/handheld.ts';

/** The layer of what the lake does not mirror: low growth that nobody could make out in it. */
export const UNMIRRORED = 1;
/** The layer of hedges and shrubs: the lake mirrors them for an eye near the ground. */
export const SMALL = 2;

/** Small plants reach this much less far on a phone, and stand so much further apart. */
const NEARER = HANDHELD ? 0.45 : 1, SPARSER = HANDHELD ? 1.3 : 1;

export class Batch {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry>;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly range = { start: 0, count: 0 };
  private used = 0;

  constructor(model: THREE.BufferGeometry, material: THREE.Material, capacity: number) {
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(model.index);
    for (const key in model.attributes) g.setAttribute(key, model.getAttribute(key));
    this.buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * 8), 8);
    g.setAttribute('root', new THREE.InterleavedBufferAttribute(this.buffer, 4, 0));
    g.setAttribute('growth', new THREE.InterleavedBufferAttribute(this.buffer, 4, 4));
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
  }

  put(x: number, y: number, z: number, turn: number, height: number, width: number, tone: number, reach: number): void {
    const a = this.buffer.array, k = this.used;
    a[k] = x; a[k + 1] = y; a[k + 2] = z; a[k + 3] = turn;
    a[k + 4] = height; a[k + 5] = width; a[k + 6] = tone; a[k + 7] = reach * NEARER;
    this.used += 8;
  }

  /** Forgets what was put since the last finish. */
  drop(): void { this.used = 0; }

  finish(): void {
    this.mesh.visible = this.used > 0;
    this.mesh.geometry.instanceCount = this.used / 8;
    if (this.used) {
      this.range.count = this.used;
      this.buffer.updateRanges[0] = this.range;
      this.buffer.needsUpdate = true;
    }
    this.used = 0;
  }
}

type Plant = (x: number, y: number, z: number, biome: number, seed: number, distance2: number) => void;
/** `beds` says what stands in the water at a place, in place of what grows on land; such plants are given the height of the water. */
export interface Layer { step: number; reach: number; wide?: boolean; beds?: WaterPlants; plant: Plant }

/** How far the eye may go, and how far it may turn, in radians, from where the plants now shown were chosen for. */
const TRAVEL = 3, SWING = 0.14;
/** The choice is made anew after a metre or a degree and a half, over as many frames as this unless the eye is faster. */
const AGAIN_M = 1, AGAIN = 0.028, FRAMES = 6;
/** Upper bound for a jittered square lattice in a disc, including the camera's travel. */
export const capacity = (step: number, reach: number) => Math.ceil(Math.PI * ((reach + TRAVEL) / step + 1.5) ** 2);

export function scatter(world: World, asked: Layer[], batches: Batch[]) {
  const layers = asked.map(l => ({ ...l, reach: l.reach * NEARER, step: l.step * SPARSER }));
  const group = new THREE.Group(), roots = new Roots(world);
  for (const b of batches) group.add(b.mesh);
  const last = new THREE.Vector3(Infinity, 0, 0), turn = new THREE.Quaternion(), eye = new THREE.Vector3(Infinity, 0, 0), facing = new THREE.Quaternion();
  const ahead = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
  const cost = layers.map(({ step, reach }) => 2 * (reach + TRAVEL) / step), whole = cost.reduce((sum, c) => sum + c * c, 0);
  // `layer` and `row` say where the choice has come to; past the last layer none is being made.
  let px = 0, py = 0, layer = layers.length, row = NaN, spent = 0;

  /** One row of the lattice of layer `l`. */
  const sow = (l: number, j: number) => {
    const { reach, step, plant, wide, beds } = layers[l]!, r = reach + TRAVEL;
    const i0 = Math.floor((eye.x - r) / step), i1 = Math.floor((eye.x + r) / step);
    // Allow for the whole plant and for how the eye may move until the next choice is shown.
    const margin = (wide ? 4 : 2.8) + TRAVEL - 1 + r * SWING;
    for (let i = i0; i <= i1; i++) {
      let h = Math.imul(i, 1597334677) ^ Math.imul(j, 3812015801) ^ Math.imul(l + 1, 2654435769);
      h = Math.imul(h ^ h >>> 16, 2246822519); h = Math.imul(h ^ h >>> 13, 3266489917); h ^= h >>> 16;
      const x = (i + (h & 1023) / 1024) * step, z = (j + (h >>> 10 & 1023) / 1024) * step;
      const dx = x - eye.x, dz = z - eye.z, flat = dx * dx + dz * dz;
      if (flat > r * r || Math.abs(x) >= world.half || Math.abs(z) >= world.half) continue;
      const wet = beds ? beds.at(x, z, (h >>> 20) / 4096) : 0; if (beds && !wet) continue;
      const y = beds ? beds.surface(x, z) : roots.height(x, z), dy = y - eye.y, d2 = flat + dy * dy;
      if (d2 > r * r) continue;
      const depth = dx * ahead.x + dy * ahead.y + dz * ahead.z;
      if (Math.abs(dx * right.x + dy * right.y + dz * right.z) > (depth + margin) / px + margin ||
          Math.abs(dx * up.x + dy * up.y + dz * up.z) > (depth + margin) / py + margin) continue;
      const biome = beds ? wet : roots.biome(x, y, z, h, wide);
      if (biome >= 0) plant(x, y, z, biome, h >>> 0, d2);
    }
  };
  const follow = (camera: THREE.PerspectiveCamera) => {
    const { elements } = camera.projectionMatrix, gone = Math.sqrt(last.distanceToSquared(camera.position));
    const swung = 2 * Math.acos(Math.min(Math.abs(turn.dot(camera.quaternion)), 1)), zoomed = Math.max(px / elements[0]!, py / elements[5]!) - 1;
    // 1 when what is shown no longer reaches past what the eye may see.
    const worn = last.x === Infinity ? 1 : Math.max(gone / TRAVEL, swung / SWING, zoomed / SWING);
    if (layer === layers.length) {
      if (worn < 1 && gone < AGAIN_M && swung < AGAIN && Math.abs(zoomed) < AGAIN) return;
      begin(camera);
    } else if (worn >= 1) begin(camera);
    const fresh = Math.max(AGAIN_M / TRAVEL, AGAIN / SWING), due = worn >= 1 ? Infinity : whole * Math.max(1 / FRAMES, (worn - fresh) / (1 - fresh) - spent / whole + 1 / FRAMES);
    for (let done = 0; done < due && layer < layers.length;) {
      const { reach, step } = layers[layer]!, r = reach + TRAVEL, end = Math.floor((eye.z + r) / step);
      if (Number.isNaN(row)) row = eye.y > world.header.high + r || eye.y < world.header.lake - r ? end + 1 : Math.floor((eye.z - r) / step);
      if (row > end) { layer++; row = NaN; continue; }
      sow(layer, row++); done += cost[layer]!; spent += cost[layer]!;
    }
    if (layer < layers.length) return;
    last.copy(eye); turn.copy(facing);
    for (let i = 0; i < batches.length; i++) batches[i]!.finish();
  };
  const begin = (camera: THREE.PerspectiveCamera) => {
    for (let i = 0; i < batches.length; i++) batches[i]!.drop();
    eye.copy(camera.position); facing.copy(camera.quaternion); px = camera.projectionMatrix.elements[0]!; py = camera.projectionMatrix.elements[5]!; layer = 0; row = NaN; spent = 0;
    ahead.set(0, 0, -1).applyQuaternion(facing); right.set(1, 0, 0).applyQuaternion(facing); up.set(0, 1, 0).applyQuaternion(facing);
  };
  /** The ground of this area has changed: everything near it is planted again before the next picture. */
  const longest = Math.max(...layers.map(l => l.reach)) + TRAVEL + 4;
  const stir = ([x0, z0, x1, z1]: readonly [number, number, number, number]) => { if (last.x > x0 - longest && last.x < x1 + longest && last.z > z0 - longest && last.z < z1 + longest) last.x = Infinity; };
  return { group, roots, follow, stir };
}
