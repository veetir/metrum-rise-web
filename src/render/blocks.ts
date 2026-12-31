// SPDX-License-Identifier: GPL-3.0-or-later
/** Surfaces that come in many small pieces, drawn in squares of 512 m: one mesh a square, left out when it is not in view. */
import * as THREE from 'three/webgpu';
import type { Mesh } from '../sim/pieces.ts';

/** Frames a changed square waits for more of its pieces, at most. */
const QUIET = 6, LATEST = 60;
const SIDE = 512;
interface Block { parts: Map<string, Mesh>; mesh: THREE.Mesh; vertices: THREE.InterleavedBuffer; index: THREE.BufferAttribute; /** Whether it has anything. */ full: boolean; stale: boolean; /** The frames of its first and last change. */ since: number; last: number; x: number; z: number }
/** An attribute's name, its numbers and where they begin in a corner. */
export type Lane = readonly [name: string, size: number, at: number];

export class Blocks {
  readonly group = new THREE.Group(); private readonly blocks = new Map<string, Block>(); private readonly homes = new Map<string, Block>(); private stale = 0; private now = 0;
  private readonly material: THREE.Material; private readonly lanes: readonly Lane[]; private readonly stride: number;
  /** With `far` a square is left out when all of it is farther than so many metres. */ private readonly far: number; /** Drawn over each square again. */ private readonly coats: readonly THREE.Material[]; /** Whether a square has anything of the first of them. */ covers: (x0: number, z0: number, x1: number, z1: number) => boolean = () => true;
  constructor(material: THREE.Material, stride: number, lanes: readonly Lane[], far = Infinity, coats: readonly THREE.Material[] = []) { this.coats = coats; this.material = material; this.stride = stride; this.lanes = lanes; this.far = far; }

  /** Puts a piece in the square of its first corner, or takes it away. It is drawn once `step` came to its square. */
  put(name: string, piece?: Mesh): void {
    const had = this.homes.get(name); let home: Block | undefined;
    if (piece?.index.length) {
      const i = Math.floor(piece.vertices[0]! / SIDE), j = Math.floor(piece.vertices[2]! / SIDE), key = `${i},${j}`;
      home = this.blocks.get(key); if (!home) this.blocks.set(key, home = this.make(i, j));
      home.parts.set(name, piece); this.homes.set(name, home); this.change(home);
    } else this.homes.delete(name);
    if (had && had !== home) { had.parts.delete(name); this.change(had); }
  }
  private change(b: Block): void { b.last = this.now; if (!b.stale) { b.stale = true; b.since = this.now; this.stale++; } }
  /** Whether every change is drawn. */ get whole(): boolean { return !this.stale; }
  /** Once a frame: leaves out what is too far. */
  follow(x: number, z: number): void {
    if (this.coats[0]?.visible) for (const { mesh, x: a, z: b } of this.blocks.values()) mesh.children[0]!.visible = this.covers(a - SIDE, b - SIDE, a + SIDE, b + SIDE);
    this.now++; if (this.far < Infinity) for (const b of this.blocks.values()) b.mesh.visible = b.full && Math.hypot(Math.max(Math.abs(b.x - x) - SIDE / 2, 0), Math.max(Math.abs(b.z - z) - SIDE / 2, 0)) < this.far;
  }
  /** Draws the nearest changed square anew; false when there is none, or only such as may still change; `all` does not wait. */
  step(x: number, z: number, all = false): boolean {
    if (!this.stale) return false;
    let next: Block | undefined, best = Infinity;
    for (const b of this.blocks.values()) if (b.stale && (all || this.now - b.last > QUIET || this.now - b.since > LATEST)) { const off = Math.hypot(b.x - x, b.z - z); if (off < best) { best = off; next = b; } }
    if (!next) return false;
    next.stale = false; this.stale--; this.join(next); return true;
  }

  /** A square of one empty triangle, to have the material ready early. */
  coated(): THREE.Mesh[] {
    const g = new THREE.BufferGeometry(), v = new THREE.InterleavedBuffer(new Float32Array(this.stride * 3), this.stride); for (const [name, size, at] of this.lanes) g.setAttribute(name, new THREE.InterleavedBufferAttribute(v, size, at));
    g.setIndex([0, 1, 2]); return this.coats.map(c => { const mesh = new THREE.Mesh(g, c); mesh.frustumCulled = false; return mesh; });
  }

  private make(i: number, j: number): Block {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material); mesh.visible = false; this.group.add(mesh);
    // After what stands on it, so that no pixel under a house is painted twice; the wide ground comes last.
    mesh.renderOrder = 0.5;
    for (const c of this.coats) { const over = new THREE.Mesh(mesh.geometry, c); over.renderOrder = -1; mesh.add(over); }
    return { parts: new Map(), mesh, vertices: new THREE.InterleavedBuffer(new Float32Array(this.stride), this.stride), index: new THREE.BufferAttribute(new Uint32Array(3), 1), stale: false, since: 0, last: 0, full: false, x: (i + 0.5) * SIDE, z: (j + 0.5) * SIDE };
  }
  private join(b: Block): void {
    let v = 0, k = 0; for (const { vertices, index } of b.parts.values()) { v += vertices.length; k += index.length; }
    b.full = b.mesh.visible = k > 0; if (!k) return;
    const { geometry } = b.mesh, { stride } = this;
    if (v > b.vertices.array.length || k > b.index.array.length) {
      geometry.dispose();
      b.vertices = new THREE.InterleavedBuffer(new Float32Array(Math.ceil(v / stride * 1.2) * stride), stride); b.index = new THREE.BufferAttribute(new Uint32Array(Math.ceil(k * 1.2)), 1);
      for (const [name, size, at] of this.lanes) geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(b.vertices, size, at));
      geometry.setIndex(b.index);
    }
    const to = b.vertices.array as Float32Array, faces = b.index.array as Uint32Array; let low = Infinity, high = -Infinity; v = k = 0;
    for (const { vertices, index } of b.parts.values()) {
      const base = v / stride; to.set(vertices, v); v += vertices.length;
      for (let i = 0; i < index.length; i++) faces[k++] = index[i]! + base;
      for (let i = 1; i < vertices.length; i += stride) { const y = vertices[i]!; if (y < low) low = y; if (y > high) high = y; }
    }
    for (const [buffer, count] of [[b.vertices, v], [b.index, k]] as const) { buffer.clearUpdateRanges(); buffer.addUpdateRange(0, count); buffer.needsUpdate = true; }
    geometry.setDrawRange(0, k);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(b.x, (low + high) / 2, b.z), Math.hypot(SIDE * 0.75, (high - low) / 2));
  }
}
