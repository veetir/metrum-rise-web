// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * White water: a tiling picture of bubbles, and how it lies on the lake. The picture and the way it is folded over itself
 * are adapted from three-freshwater, MIT, copyright (c) 2026 sandypockets; see CREDITS.md.
 */
import * as THREE from 'three/webgpu';
import { sampler, texture, wgslFn } from 'three/tsl';
import type { F, V2 } from './light';
import { noiseTexture } from './noise';

const SIDE = 192, CELLS = 12;
let made: THREE.DataTexture | undefined;
/** r the walls between bubbles, g broad lumps, b the way out from a bubble's middle. */
export function foamTexture(): THREE.DataTexture {
  if (made) return made;
  let seed = 721;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const sites = Array.from({ length: CELLS * CELLS }, () => [random(), random(), random()] as const);
  const site = (x: number, y: number) => sites[((y + CELLS) % CELLS) * CELLS + (x + CELLS) % CELLS]!;
  const ease = (v: number, a: number, b: number) => { const t = Math.min(Math.max((v - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
  const data = new Uint8Array(SIDE * SIDE * 4);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const u = x * CELLS / SIDE, v = y * CELLS / SIDE, i = Math.floor(u), j = Math.floor(v); let first = Infinity, second = Infinity;
    for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) {
      const [dx, dy] = site(a, b), d = (a + dx - u) ** 2 + (b + dy - v) ** 2;
      if (d < first) { second = first; first = d; } else second = Math.min(second, d);
    }
    const s = ease(u - i, 0, 1), t = ease(v - j, 0, 1), mix = (a: number, b: number, k: number) => a + (b - a) * k;
    data.set([255 * (1 - ease(Math.sqrt(second) - Math.sqrt(first), 0.025, 0.27)),
      255 * mix(mix(site(i, j)[2], site(i + 1, j)[2], s), mix(site(i, j + 1)[2], site(i + 1, j + 1)[2], s), t), 255 * Math.min(1, Math.sqrt(first)), 255], (y * SIDE + x) * 4);
  }
  made = new THREE.DataTexture(data, SIDE, SIDE); made.wrapS = made.wrapT = THREE.RepeatWrapping;
  made.minFilter = THREE.LinearMipmapLinearFilter; made.magFilter = THREE.LinearFilter; made.generateMipmaps = true; made.needsUpdate = true;
  return made;
}

/** x how much of the water is white where `much` foam floats, y how thick it is there. Costs nothing where there is none. */
const floating = wgslFn(/* wgsl */`
fn foamFloating(p: vec2f, much: f32, t: f32, pixel: f32, map: texture_2d<f32>, look: sampler, noise: texture_2d<f32>, still: sampler) -> vec2f {
  if (much < 0.012) { return vec2f(0.0); }
  let level = log2(max(pixel, 0.0001)); let drift = vec2f(0.05, -0.03) * t;
  // Patches of every size, stretched and curled by the water under them.
  let curl = textureSampleLevel(noise, still, p * 0.045 + drift * 0.02, max(level + 4.5, 3.6)).rb - 0.5; let q = p + curl * 2.4 + drift * 0.3;
  let broad = textureSampleLevel(noise, still, q * 0.11, level + 5.8).g; let small = textureSampleLevel(noise, still, q.yx * 0.31 + 0.37, level + 7.3).b;
  let turned = vec2f(0.72 * q.x - 0.69 * q.y, 0.69 * q.x + 0.72 * q.y);
  let walls = textureSampleLevel(map, look, q * 1.35 + (small - 0.5) * 0.03, level + 8.0).r; let fine = textureSampleLevel(map, look, turned * 3.1, level + 9.2).r;
  let lace = walls * 0.55 + fine * 0.45; let lumps = broad * 0.62 + small * 0.38;
  // Thick foam is whole but for its holes; as it thins it breaks into patches, and those into threads of bubbles.
  let body = lumps * 0.80 + lace * mix(0.42, 0.24, much); let gone = 1.00 - 0.98 * much;
  let cover = smoothstep(gone - 0.16, gone + 0.30, body) * smoothstep(0.01, 0.12, much);
  return vec2f(mix(cover * (0.62 + 0.38 * smoothstep(0.2, 0.7, lace + much * 0.4)), much * much * 0.9, smoothstep(0.25, 1.2, pixel)), clamp(lumps * 0.65 + lace * 0.30 + much * 0.20, 0.0, 1.0));
}`) as unknown as (o: object) => THREE.Node<'vec2'>;
export function foamAt(p: V2, much: F, t: F, pixel: F): THREE.Node<'vec2'> { const map = texture(foamTexture()), noise = texture(noiseTexture()); return floating({ p, much, t, pixel, map, look: sampler(map), noise, still: sampler(noise) }); }
