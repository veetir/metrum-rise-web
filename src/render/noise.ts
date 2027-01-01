// SPDX-License-Identifier: GPL-3.0-or-later
/** One tiling noise picture, made at start: r broad, g fine, b very fine, a clumps. */
import { HANDHELD } from '../ui/handheld.ts';
import * as THREE from 'three/webgpu';
const SIDE = 512;
let made: THREE.DataTexture | undefined;
export function noiseTexture(): THREE.DataTexture {
  if (made) return made;
  let seed = 9;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const layer = (cells: number) => {
    const grid = Float32Array.from({ length: cells * cells }, random);
    return (x: number, y: number) => {
      const fx = (x / SIDE) * cells, fy = (y / SIDE) * cells, i = Math.floor(fx), j = Math.floor(fy);
      const s = (t: number) => t * t * (3 - 2 * t), tx = s(fx - i), ty = s(fy - j);
      const g = (a: number, b: number) => grid[((j + b) % cells) * cells + ((i + a) % cells)]!;
      return (g(0, 0) * (1 - tx) + g(1, 0) * tx) * (1 - ty) + (g(0, 1) * (1 - tx) + g(1, 1) * tx) * ty;
    };
  };
  const stack = (from: number, octaves: number, fall: number) => {
    const layers = Array.from({ length: octaves }, (_, o) => layer(from << o));
    const whole = layers.reduce((sum, _, o) => sum + fall ** o, 0);
    return (x: number, y: number) => layers.reduce((sum, l, o) => sum + l(x, y) * fall ** o, 0) / whole;
  };
  const kinds = [stack(4, 6, 0.55), stack(16, 5, 0.6), stack(64, 3, 0.75), stack(8, 3, 0.4)];
  const data = new Uint8Array(SIDE * SIDE * 4);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++)
    kinds.forEach((kind, c) => { data[(y * SIDE + x) * 4 + c] = Math.min(Math.max((kind(x, y) - 0.5) * 1.7 + 0.5, 0), 1) * 255; });
  made = new THREE.DataTexture(data, SIDE, SIDE);
  made.wrapS = made.wrapT = THREE.RepeatWrapping;
  made.minFilter = THREE.LinearMipmapLinearFilter; made.magFilter = THREE.LinearFilter;
  made.anisotropy = 4; made.generateMipmaps = true; made.needsUpdate = true;
  return made;
}

let turf: THREE.DataTexture | undefined;
/** A tiling picture of a meadow's tufts from above, 40 across: r how high the grass stands, g how dry the tuft is. Both lie about a half. */
export function turfTexture(): THREE.DataTexture {
  if (turf) return turf;
  const SIDE = HANDHELD ? 512 : 1024, MANY = 40, step = SIDE / MANY; let seed = 77;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  // Each tuft is a dome of its own height and width, a little longer one way; the highest at a place is what is seen.
  const tufts = Array.from({ length: MANY * MANY * 2 }, (_, i) => { const turn = random() * Math.PI, k = i % (MANY * MANY); return { x: (k % MANY + random()) * step, y: (Math.floor(k / MANY) + random()) * step, up: 0.35 + 0.65 * random(), wide: step * (0.45 + 0.65 * random()), c: Math.cos(turn), s: Math.sin(turn), dry: random(), blades: Float32Array.from({ length: 23 }, random) }; });
  const high = new Float32Array(SIDE * SIDE), dry = new Float32Array(SIDE * SIDE).fill(0.5);
  for (const t of tufts) {
    const r = Math.ceil(t.wide * 1.3);
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      const u = (i * t.c + j * t.s) / (t.wide * 1.3), v = (j * t.c - i * t.s) / t.wide, d = u * u + v * v; if (d >= 1) continue;
      const at = ((Math.floor(t.y) + j + SIDE) % SIDE) * SIDE + ((Math.floor(t.x) + i + SIDE) % SIDE), turn = (Math.atan2(v, u) / Math.PI + 1) * 11.5, k = Math.floor(turn) % 23, edge = Math.abs(turn % 1 - 0.5) * 2;
      // Blades lean out from the middle, each with a dark side; at its foot they are too close to tell apart.
      const h = t.up * (1 - d * (0.55 + 0.9 * t.blades[k]!)) * (1 - 0.55 * edge * edge * Math.min(d * 3, 1)); if (h <= 0) continue;
      if (h > high[at]!) { high[at] = h; dry[at] = t.dry; }
    }
  }
  const mean = high.reduce((a, b) => a + b, 0) / high.length, data = new Uint8Array(SIDE * SIDE * 4);
  high.forEach((h, i) => { data[i * 4] = Math.min(Math.max(h - mean + 0.5, 0), 1) * 255; data[i * 4 + 1] = dry[i]! * 255; data[i * 4 + 3] = 255; });
  turf = new THREE.DataTexture(data, SIDE, SIDE); turf.wrapS = turf.wrapT = THREE.RepeatWrapping;
  turf.minFilter = THREE.LinearMipmapLinearFilter; turf.magFilter = THREE.LinearFilter; turf.anisotropy = 4; turf.generateMipmaps = true; turf.needsUpdate = true;
  return turf;
}
