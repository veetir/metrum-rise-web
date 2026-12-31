// SPDX-License-Identifier: GPL-3.0-or-later
/** Tunnels and retaining walls: the shadow in a tunnel, and where the wide ground would stand in front of them. */
import * as THREE from 'three/webgpu';
import { blocks, partsOf } from '../roads/walls.ts';
import type { Mesh } from '../sim/pieces.ts';
import type { Casters } from './shadows';

type Box = readonly [x0: number, z0: number, x1: number, z1: number];
interface Part { triangles: Float32Array; box: Box }

const boxOf = (some: Float32Array): Box => {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < some.length; i += 3) { x0 = Math.min(x0, some[i]!); z0 = Math.min(z0, some[i + 2]!); x1 = Math.max(x1, some[i]!); z1 = Math.max(z1, some[i + 2]!); }
  return [x0, z0, x1, z1];
};

export class Bores {
  private readonly lined = new Map<string, Part>(); private readonly walls = new Map<string, Part>(); private readonly geometry = new THREE.BufferGeometry(); private readonly meshes: THREE.Mesh[];
  readonly casters: Casters;
  constructor() {
    const dark = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    this.meshes = [0, 1, 2].map(() => { const mesh = new THREE.Mesh(this.geometry, dark); mesh.frustumCulled = mesh.visible = false; return mesh; });
    this.casters = { simple: this.meshes[0]!, full: this.meshes[1]!, light: this.meshes[2]!, cast() {} };
  }
  /** Takes up a road's mesh, or that it is gone; gives the area where a tunnel came or went, metres. */
  tunnel(name: string, mesh?: Mesh): Box | undefined {
    const area = this.put(this.lined, name, mesh && partsOf(mesh, true)); if (!area) return undefined;
    const all = new Float32Array([...this.lined.values()].reduce((sum, { triangles }) => sum + triangles.length, 0)); let n = 0; for (const { triangles } of this.lined.values()) { all.set(triangles, n); n += triangles.length; }
    this.geometry.dispose(); this.geometry.setAttribute('position', new THREE.BufferAttribute(all, 3)); for (const m of this.meshes) m.visible = n > 0;
    return area;
  }
  /** The same of the walls of a graded square. */
  wall(name: string, mesh: Mesh): Box | undefined { return this.put(this.walls, name, partsOf(mesh, false)); }
  private put(to: Map<string, Part>, name: string, triangles?: Float32Array): Box | undefined {
    const had = to.get(name)?.box, has = triangles?.length ? boxOf(triangles) : undefined;
    if (has) to.set(name, { triangles: triangles!, box: has }); else to.delete(name);
    return had && has ? [Math.min(had[0], has[0]), Math.min(had[1], has[1]), Math.max(had[2], has[2]), Math.max(had[3], has[3])] : had ?? has;
  }
  /** Only the walls and roofs that could meet this square. */
  near(x0: number, z0: number, x1: number, z1: number, reach: number) {
    const near: Part[] = [];
    for (const some of [this.lined, this.walls]) for (const part of some.values()) {
      const b = part.box;
      if (x1 > b[0] - reach && x0 < b[2] + reach && z1 > b[1] - reach && z0 < b[3] + reach) near.push(part);
    }
    return (x: number, y: number, z: number) => {
      for (const { triangles, box: b } of near) if (x > b[0] - reach && x < b[2] + reach && z > b[1] - reach && z < b[3] + reach && blocks(triangles, x, y, z, reach)) return true;
      return false;
    };
  }
}
