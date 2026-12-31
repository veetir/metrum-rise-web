// SPDX-License-Identifier: GPL-3.0-or-later
/** Road furniture. Each 64 m cell chooses one shape. All cells using that shape share a draw. */
import * as THREE from 'three/webgpu';
import { attribute, cos, positionGeometry, sin, vec3 } from 'three/tsl';
import type { V3 } from './light';
import { Rows } from './rows';
import type { Warm } from './buildings';
import type { Casters } from './shadows';

export const place = attribute<'vec4'>('place', 'vec4'), tint = attribute<'vec4'>('tint', 'vec4');
export function turned(v: V3): V3 {
  const c = cos(place.w), s = sin(place.w);
  return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s))) as V3;
}
export const stood = place.xyz.add(turned(positionGeometry.xyz.mul(32.767) as V3));

/** Of a file of tools/export_street.py or tools/export_sites.py. */
export async function shapes(path: string): Promise<THREE.InstancedBufferGeometry[]> {
  const r = await fetch(path); if (!r.ok) throw Error('Could not load ' + path);
  const bytes = await r.arrayBuffer(), all = [];
  for (let at = 0; at < bytes.byteLength;) {
    const header = new Uint32Array(bytes, at, 2), n = header[0]!, count = header[1]!; at += 8;
    const g = new THREE.InstancedBufferGeometry();
    const part = (data: THREE.TypedArray, stride: number, offset: number) => new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(data, stride), 4, offset, true);
    g.setAttribute('position', part(new Int16Array(bytes, at, n * 8), 8, 0));
    g.setAttribute('axis', part(new Int8Array(bytes, at, n * 16), 16, 8));
    g.setAttribute('paint', part(new Uint8Array(bytes, at, n * 16), 16, 12));
    at += n * 16; g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes, at, count), 1)); at += (count + (count & 1)) * 2;
    all.push(g);
  }
  return all;
}

export interface Style { model: number; tint: readonly number[]; range?: number }
interface Cell { x: number; y: number; z: number; kind: number; radius: number; level: number; data: number[] }
/** Seconds that a fall takes, and how far it tips, radians. */
const FALL = 0.35, DOWN = 86 * Math.PI / 180;
interface Falling { data: number[]; at: number; since: number; done: () => void }
interface Batch { row: Rows; full?: THREE.Mesh; light?: THREE.Mesh }

export class Roadside {
  readonly group = new THREE.Group();
  readonly casters: Casters = { full: new THREE.Group(), light: new THREE.Group(), simple: new THREE.Group(), cast() {} };
  private readonly batches: Batch[] = [];
  private readonly pieces = new Map<string, Cell[]>();
  private readonly last = new THREE.Vector3(Infinity);
  private readonly falling: Falling[] = [];
  private fov = 0; private aspect = 0;
  private readonly aim = new THREE.Quaternion();
  private readonly view = new THREE.Frustum(); private readonly matrix = new THREE.Matrix4(); private readonly ball = new THREE.Sphere();
  private readonly styles: readonly Style[];
  private readonly ends: readonly number[];
  constructor(models: THREE.InstancedBufferGeometry[], material: THREE.Material, ends: readonly number[], styles: readonly Style[], position: THREE.Node = stood) {
    this.ends = ends; this.styles = styles;
    const shade = new THREE.MeshBasicNodeMaterial(); shade.positionNode = position;
    models.forEach((g, index) => {
      const mesh = new THREE.Mesh(g, material), row = new Rows(mesh, ['place', 'tint'], 128);
      this.group.add(mesh);
      if (index % ends.length < 2 && !styles.some(s => s.model === Math.floor(index / ends.length) && s.range)) {
        const full = new THREE.Mesh(g, shade), light = new THREE.Mesh(g, shade);
        full.frustumCulled = light.frustumCulled = full.visible = light.visible = false;
        this.casters.full.add(full); this.casters.light.add(light); this.batches.push({ row, full, light });
      } else this.batches.push({ row });
    });
  }
  async ready(warm: Warm): Promise<void> {
    const mesh = this.batches[0]!.row.mesh; mesh.visible = true;
    (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = 1; await warm.mesh(mesh); mesh.visible = false;
  }
  put(name: string, rows: Float32Array): void {
    const cells = new Map<number, Cell>();
    for (let k = 0; k < rows.length; k += 5) {
      const x = rows[k]!, y = rows[k + 1]!, z = rows[k + 2]!, kind = rows[k + 4]!;
      const style = this.styles[kind];
      if (!style || !Number.isFinite(x + y + z + rows[k + 3]!)) throw Error('Invalid roadside pose in ' + name);
      // Posts and culverts measure their range from the nearest corner of the chunk batch.
      const id = (style.range ? 0 : (Math.floor(x / 64) * 65536 + Math.floor(z / 64)) * 256) + kind;
      let cell = cells.get(id);
      if (!cell) cells.set(id, cell = { x: 0, y: 0, z: 0, kind, radius: 0, level: -1, data: [] });
      cell.data.push(x, y, z, rows[k + 3]!, ...style.tint, 0);
    }
    for (const cell of cells.values()) {
      const a = cell.data;
      let x = Infinity, y = Infinity, z = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (let k = 0; k < a.length; k += 8) {
        x = Math.min(x, a[k]!); x1 = Math.max(x1, a[k]!);
        y = Math.min(y, a[k + 1]!); y1 = Math.max(y1, a[k + 1]!);
        z = Math.min(z, a[k + 2]!); z1 = Math.max(z1, a[k + 2]!);
      }
      cell.x = (x + x1) / 2; cell.y = (y + y1) / 2; cell.z = (z + z1) / 2;
      cell.radius = Math.hypot(x1 - x, y1 - y, z1 - z) / 2;
    }
    if (cells.size) this.pieces.set(name, [...cells.values()]); else if (!this.pieces.delete(name)) return;
    this.last.x = Infinity;
  }
  /** What stands here falls this way, a unit long; `done` hears once it lies. */
  fall(name: string, x: number, z: number, dx: number, dz: number, done: () => void): void {
    for (const { data } of this.pieces.get(name) ?? []) for (let k = 0; k < data.length; k += 8) if (data[k] === x && data[k + 2] === z) { data[k + 6] = Math.atan2(dz, dx); this.falling.push({ data, at: k + 7, since: performance.now(), done }); return; }
  }
  private tip(): void {
    const { falling } = this; if (!falling.length) return;
    const now = performance.now(); this.last.x = Infinity;
    for (let i = falling.length - 1; i >= 0; i--) {
      const f = falling[i]!, t = Math.min((now - f.since) / 1000 / FALL, 1); f.data[f.at] = DOWN * t * t;
      if (t === 1) { falling.splice(i, 1); f.done(); }
    }
  }
  follow(camera: THREE.PerspectiveCamera): void {
    this.tip();
    const eye = camera.position;
    if (Math.abs(camera.fov - this.fov) < 2 && camera.aspect === this.aspect && eye.distanceToSquared(this.last) < 16 && Math.abs(camera.quaternion.dot(this.aim)) > .9995) return;
    this.last.copy(eye); this.aim.copy(camera.quaternion); this.fov = camera.fov; this.aspect = camera.aspect;
    this.view.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    const { batches, ends } = this;
    for (const cells of this.pieces.values()) for (let i = 0; i < cells.length; i++) {
      const c = cells[i]!, d = Math.sqrt((eye.x - c.x) ** 2 + (eye.y - c.y) ** 2 + (eye.z - c.z) ** 2);
      const style = this.styles[c.kind]!;
      if (style.range && d > style.range + c.radius) continue;
      let level = 0;
      while (level < ends.length && d > ends[level]! + (c.level < 0 ? 0 : c.level <= level ? 10 : -10)) level++;
      c.level = level; if (level === ends.length) continue;
      // Keep the nearby shadow casters even behind the eye. Allow for the cell and a small turn.
      if (level >= 2 || d > 300 && ends.length === 1) {
        this.ball.center.set(c.x, c.y, c.z); this.ball.radius = c.radius + 20 + d * .1;
        if (!this.view.intersectsSphere(this.ball)) continue;
      }
      const row = batches[style.model * ends.length + level]!.row;
      for (let k = 0; k < c.data.length; k += 8) { const j = row.next(); for (let a = 0; a < 8; a++) row.array[j + a] = c.data[k + a]!; }
    }
    for (const b of batches) { b.row.done(); if (b.full) b.full.visible = b.light!.visible = b.row.mesh.visible; }
  }
}
