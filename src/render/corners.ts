// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three/webgpu';

/** Each typed view uploads its whole buffer. Split the rows once so each byte travels once. */
export function cornersOf(raw: ArrayBuffer, count: number, from = 0, kind: 'car' | 'air' | 'foot' = 'car'): Record<string, THREE.BufferAttribute> {
  const width = kind === 'foot' ? 5 : 6, rows = new Uint32Array(raw, from * width * 4, count * width);
  const position = new Uint32Array(count * 3), normal = new Uint32Array(count), colour = new Uint32Array(count), part = new Uint32Array(width === 6 ? count : 0);
  for (let i = 0, k = 0; i < count; i++, k += width) {
    position[i * 3] = rows[k]!; position[i * 3 + 1] = rows[k + 1]!; position[i * 3 + 2] = rows[k + 2]!;
    normal[i] = rows[k + 3]!; colour[i] = rows[k + 4]!; if (width === 6) part[i] = rows[k + 5]!;
  }
  const attributes: Record<string, THREE.BufferAttribute> = {
    position: new THREE.BufferAttribute(new Float32Array(position.buffer), 3),
    normal: new THREE.BufferAttribute(new Int8Array(normal.buffer), 4, true),
  };
  if (kind === 'air') attributes.tone = new THREE.BufferAttribute(new Uint8Array(colour.buffer), 4, true);
  else attributes.uv = new THREE.BufferAttribute(new Uint16Array(colour.buffer), 2, true);
  if (width === 6) attributes[kind === 'air' ? 'part' : 'ids'] = new THREE.BufferAttribute(new Uint8Array(part.buffer), 4, true);
  return attributes;
}
