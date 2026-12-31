// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three/webgpu';

/** Rows of numbers for one batch, written anew every frame; they only take new memory when there are more than ever. */
export class Rows {
  n = 0; private buffer!: THREE.InstancedInterleavedBuffer; array!: Float32Array;
  private readonly geometry: THREE.InstancedBufferGeometry; readonly mesh: THREE.Mesh; private readonly names: readonly string[];
  /** Every name is four numbers of a row. */
  constructor(mesh: THREE.Mesh, names: readonly string[], room = 64) { this.mesh = mesh; this.geometry = mesh.geometry as THREE.InstancedBufferGeometry; this.names = names; this.room(room); mesh.frustumCulled = false; mesh.visible = false; }
  private room(rows: number): void {
    const { names, geometry } = this, old = this.array, wide = names.length * 4; this.array = new Float32Array(rows * wide); if (old) { this.array.set(old); geometry.dispose(); }
    this.buffer = new THREE.InstancedInterleavedBuffer(this.array, wide); names.forEach((name, i) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
  }
  /** Where the next row starts. */
  next(): number { const wide = this.names.length * 4; if ((this.n + 1) * wide > this.array.length) this.room(this.n * 2); return this.n++ * wide; }
  done(): void {
    this.geometry.instanceCount = this.n; this.mesh.visible = this.n > 0;
    if (this.n) { this.buffer.clearUpdateRanges(); this.buffer.addUpdateRange(0, this.n * this.names.length * 4); this.buffer.needsUpdate = true; }
    this.n = 0;
  }
}
