// SPDX-License-Identifier: GPL-3.0-or-later
/** Only the shape of a model file: its triangles, nine numbers each, without pictures or colours. */
import { file } from '../files.ts';
import { Matrix4 } from 'three/src/math/Matrix4.js';
import { Quaternion } from 'three/src/math/Quaternion.js';
import { Vector3 } from 'three/src/math/Vector3.js';

export type Triangles = Float32Array;
interface Node { mesh?: number; children?: number[]; matrix?: number[]; translation?: [number, number, number]; rotation?: [number, number, number, number]; scale?: [number, number, number] }
interface File { scene?: number; scenes: { nodes: number[] }[]; nodes: Node[]; meshes: { primitives: { attributes: { POSITION: number }; indices?: number }[] }[]; accessors: { bufferView: number; byteOffset?: number; count: number; componentType: number }[]; bufferViews: { byteOffset?: number; byteStride?: number }[] }

export async function shapeOf(url: string): Promise<Triangles> {
  return shapeIn(await file(url));
}
export function shapeIn(raw: ArrayBuffer): Triangles {
  const view = new DataView(raw), head = view.getUint32(12, true), file = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 20, head))) as File, start = 28 + head, out: number[] = [], v = new Vector3();
  const visit = (at: number, over: Matrix4) => {
    const n = file.nodes[at]!, own = n.matrix ? new Matrix4().fromArray(n.matrix) : new Matrix4().compose(new Vector3(...n.translation ?? [0, 0, 0]), new Quaternion(...n.rotation ?? [0, 0, 0, 1]), new Vector3(...n.scale ?? [1, 1, 1])), here = over.clone().multiply(own);
    if (n.mesh !== undefined) for (const { attributes, indices } of file.meshes[n.mesh]!.primitives) {
      const p = file.accessors[attributes.POSITION]!, b = file.bufferViews[p.bufferView]!, first = start + (b.byteOffset ?? 0) + (p.byteOffset ?? 0), step = b.byteStride || 12, i = indices === undefined ? undefined : file.accessors[indices]!, from = i && start + (file.bufferViews[i.bufferView]!.byteOffset ?? 0) + (i.byteOffset ?? 0);
      for (let k = 0; k < (i ?? p).count; k++) {
        const c = !i ? k : i.componentType === 5125 ? view.getUint32(from! + k * 4, true) : i.componentType === 5123 ? view.getUint16(from! + k * 2, true) : view.getUint8(from! + k), o = first + c * step;
        v.set(view.getFloat32(o, true), view.getFloat32(o + 4, true), view.getFloat32(o + 8, true)).applyMatrix4(here); out.push(v.x, v.y, v.z);
      }
    }
    for (const c of n.children ?? []) visit(c, here);
  };
  for (const n of file.scenes[file.scene ?? 0]!.nodes) visit(n, new Matrix4());
  return new Float32Array(out);
}
