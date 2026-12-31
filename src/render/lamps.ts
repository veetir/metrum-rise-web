// SPDX-License-Identifier: GPL-3.0-or-later
/** The street and yard lights. StreetLightBook's 16 m cells, in a sliding square of 8 by 8 texture layers. */
import * as THREE from 'three/webgpu';
import { cameraPosition, positionWorld, sampler, texture, wgslFn } from 'three/tsl';
import { shared } from './shared.ts';
import type { F, V3 } from './light';
import type { Head, Lamps } from '../sim/pieces.ts';

const CELL = 16, SLOTS = 16, SIDE = 16, PAGE = SIDE * SIDE * SLOTS * 4;
const grid = new Float32Array(PAGE * 64), near = new THREE.DataArrayTexture(grid, SIDE * SLOTS, SIDE, 64);
near.type = THREE.FloatType; near.needsUpdate = true;
const far = new THREE.DataTexture(null, 1, 1, THREE.RGBAFormat, THREE.HalfFloatType);
far.minFilter = far.magFilter = THREE.LinearFilter;
const night = shared(0);
export const lens = shared(0);
export function sunset(degrees: number): void {
  night.value = degrees < 2 ? 1 : 0;
  lens.value = 1 - THREE.MathUtils.smoothstep(degrees, -2, 4);
}

// ACES pushes the old sodium lamp (1, .62, .28) into red. Keep its warmth on grey asphalt.
export const colours = [[1, .82, .62], [1, .755, .50], [.96, .92, .86], [.96, .92, .86], [1, .82, .62], [1, 232 / 255, .8]]
  .map(([r, g, b]) => new THREE.Color(r!, g!, b!).convertSRGBToLinear().toArray() as [number, number, number]);

// Four bytes in w. 20 to 32 m puts the high byte in 47..120, always a finite float.
const word = new Uint32Array(1), packed = new Float32Array(word.buffer);
function power(kind: number, reach: number): number {
  const [r, g, b] = colours[kind]!;
  word[0] = Math.round(r * 255) | Math.round(g * 255) << 8 | Math.round(b * 255) << 16 | Math.round(48000 / (reach * reach)) << 24;
  return packed[0]!;
}

// The same downward 80 degree cone for a wall, a car and the road.
const surface = wgslFn(/* wgsl */`
fn street(p: vec3f, n: vec3f, eye: vec3f, on: f32, grid: texture_2d_array<f32>, town: texture_2d<f32>, look: sampler) -> vec3f {
  if (on == 0.0) { return vec3f(0.0); }
  let f = smoothstep(500.0, 700.0, distance(p, eye));
  let cell = p.xz / ${CELL}.0;
  var mean = vec3f(0.0);
  if (f > 0.0) {
    let uv = cell / vec2f(textureDimensions(town)) + 0.5;
    mean = textureSampleLevel(town, look, uv, 0.0).rgb * max(n.y, 0.0);
    if (f >= 1.0) { return mean; }
  }
  let here = vec2i(floor(cell)) & vec2i(127);
  let page = (here.x >> 4u) + (here.y >> 4u) * 8;
  let start = (here & vec2i(15)) * vec2i(${SLOTS}, 1);
  var sum = vec3f(0.0);
  for (var i = 0; i < ${SLOTS}; i++) {
    let h = textureLoad(grid, start + vec2i(i, 0), page, 0);
    if (h.w == 0.0) { break; }
    let lamp = unpack4x8unorm(bitcast<u32>(h.w));
    let delta = h.xyz - p;
    let d2 = max(dot(delta, delta), 0.0001);
    let r = min(d2 * lamp.a * (255.0 / 48000.0), 1.0);
    let window = 1.0 - r*r;
    let rim = min((1.0 - delta.y * inverseSqrt(d2)) / 0.826352, 1.0);
    sum += lamp.rgb * (window * window * (1.0 - rim*rim) * max(dot(n, delta), 0.0) / d2);
  }
  return mix(sum * 10.0, mean, f);
}`) as unknown as (args: object) => V3;
// The lamps mirrored in a wet surface, near ones only.
const mirrored = wgslFn(/* wgsl */`
fn glints(p: vec3f, n: vec3f, v: vec3f, rough: f32, eye: vec3f, on: f32, grid: texture_2d_array<f32>) -> vec3f {
  let near = 1.0 - smoothstep(160.0, 260.0, distance(p, eye));
  if (on == 0.0 || near <= 0.0) { return vec3f(0.0); }
  let here = vec2i(floor(p.xz / ${CELL}.0)) & vec2i(127); let page = (here.x >> 4u) + (here.y >> 4u) * 8; let start = (here & vec2i(15)) * vec2i(${SLOTS}, 1);
  let a = rough * rough; let nv = max(dot(n, v), 0.02); var sum = vec3f(0.0);
  for (var i = 0; i < ${SLOTS}; i++) {
    let h = textureLoad(grid, start + vec2i(i, 0), page, 0); if (h.w == 0.0) { break; }
    let lamp = unpack4x8unorm(bitcast<u32>(h.w)); let delta = h.xyz - p; let d2 = max(dot(delta, delta), 0.0001); let l = delta * inverseSqrt(d2); let nl = max(dot(n, l), 0.0);
    let r = min(d2 * lamp.a * (255.0 / 48000.0), 1.0); let window = 1.0 - r*r; let rim = min((1.0 - l.y) / 0.826352, 1.0); let half = normalize(l + v); let nh = max(dot(n, half), 0.0);
    let d = nh * nh * (a * a - 1.0) + 1.0; let shine = a * a / (d * d) * (0.02 + 0.98 * pow(1.0 - max(dot(v, half), 0.0), 5.0)) * 0.5 / max(mix(2.0 * nl * nv, nl + nv, a), 0.02);
    sum += lamp.rgb * (window * window * (1.0 - rim*rim) * nl / d2 * shine);
  }
  return min(sum * 40.0 * near, vec3f(5.0));
}`) as unknown as (args: object) => V3;
const town = texture(far), cells = texture(near), look = sampler(town);
export function street(n: V3): V3 { return surface({ p: positionWorld, n, eye: cameraPosition, on: night, grid: cells, town, look }); }

export const glints = (n: V3, v: V3, rough: F): V3 => mirrored({ p: positionWorld, n, v, rough, eye: cameraPosition, on: night, grid: cells });

export interface Point { x: number; y: number; z: number; kind: number; head: Head }
interface Page { pixels: Float32Array; count: number; dirty: boolean }
const key = (i: number, j: number) => i + j * 65536;

export class LampGrid {
  private readonly pages = new Map<number, Page>();
  private readonly pieces = new Map<string, Point[]>();
  private readonly shown: (Page | undefined)[] = new Array(64);
  private readonly size: number; private readonly mean: Float32Array; private readonly pixels: Uint16Array;
  private x = Infinity; private z = Infinity; private dirty = false;
  lamps: Lamps = new Map();
  constructor(half: number) {
    this.size = 2 * (Math.ceil(half / CELL) + 2);
    this.mean = new Float32Array(this.size ** 2 * 4); this.pixels = new Uint16Array(this.mean.length);
    far.image = { data: this.pixels, width: this.size, height: this.size }; far.needsUpdate = true;
  }
  /** Yard rows include lamps whose models the building itself carries. */
  put(name: string, rows: Float32Array, yard: boolean): Point[] | undefined {
    const points: Point[] = [];
    for (let k = 0; k < rows.length; k += yard ? 16 : 5) {
      const code = yard ? rows[k + 12]! : -1 - rows[k + 4]!, heads = this.lamps.get(code);
      if (!heads) continue;
      const c = Math.cos(rows[k + 3]!), s = Math.sin(rows[k + 3]!);
      for (const head of heads) {
        const axis = (i: number) => rows[i]! * head.x + rows[i + 1]! * head.y + rows[i + 2]! * head.z + rows[i + 3]!;
        points.push(yard ? { x: axis(k), y: axis(k + 4), z: axis(k + 8), kind: 5, head }
          : { x: rows[k]! + c * head.x, y: rows[k + 1]! + head.y, z: rows[k + 2]! - s * head.x, kind: -1 - code, head });
      }
    }
    const had = this.pieces.get(name);
    if (!had && !points.length) return;
    if (had && had.length === points.length && had.every((p, i) => { const q = points[i]!; return p.x === q.x && p.y === q.y && p.z === q.z && p.kind === q.kind && p.head.range === q.head.range; })) return;
    if (had) for (const p of had) this.change(p, -1);
    if (points.length) this.pieces.set(name, points); else this.pieces.delete(name);
    for (const p of points) this.change(p, 1);
    this.dirty = true;
    return points;
  }
  private change({ x, y, z, kind, head }: Point, sign: number): void {
    // The integral over level ground is shared between the four nearest texel centres.
    const u = x / CELL - .5 + this.size / 2, v = z / CELL - .5 + this.size / 2;
    for (let j = Math.floor(v); j <= v + 1; j++) for (let i = Math.floor(u); i <= u + 1; i++) {
      const weight = head.mean * sign * (1 - Math.abs(u - i)) * (1 - Math.abs(v - j));
      for (let c = 0; c < 3; c++) {
        const t = (i + j * this.size) * 4 + c;
        this.mean[t]! += colours[kind]![c]! * weight;
        this.pixels[t] = THREE.DataUtils.toHalfFloat(Math.max(0, this.mean[t]!));
      }
    }
    const r = head.range, w = power(kind, r);
    for (let j = Math.floor((z - r) / CELL); j <= (z + r) / CELL; j++) for (let i = Math.floor((x - r) / CELL); i <= (x + r) / CELL; i++) {
      const dx = Math.max(i * CELL - x, x - (i + 1) * CELL, 0), dz = Math.max(j * CELL - z, z - (j + 1) * CELL, 0);
      if (dx * dx + dz * dz > r * r) continue;
      const id = key(i >> 4, j >> 4);
      let page = this.pages.get(id);
      if (!page) this.pages.set(id, page = { pixels: new Float32Array(PAGE), dirty: false, count: 0 });
      const a = page.pixels, start = ((i & 15) + (j & 15) * SIDE) * SLOTS * 4, end = start + SLOTS * 4;
      for (let t = start; t < end; t += 4) {
        if (sign > 0) {
          if (a[t + 3]) continue;
          a[t] = x; a[t + 1] = y; a[t + 2] = z; a[t + 3] = w;
        } else {
          if (a[t] !== Math.fround(x) || a[t + 1] !== Math.fround(y) || a[t + 2] !== Math.fround(z) || a[t + 3] !== w) continue;
          a.copyWithin(t, t + 4, end); a[end - 1] = 0;
        }
        page.count += sign; page.dirty = true;
        if (!page.count) this.pages.delete(id);
        break;
      }
    }
  }
  follow(x: number, z: number): void {
    if (!night.value) return;
    x = Math.floor(x / (SIDE * CELL)); z = Math.floor(z / (SIDE * CELL));
    if (x === this.x && z === this.z && !this.dirty) return;
    if (this.dirty) far.needsUpdate = true;
    this.x = x; this.z = z; this.dirty = false;
    for (let j = z - 4; j < z + 4; j++) for (let i = x - 4; i < x + 4; i++) {
      const slot = (i & 7) + (j & 7) * 8, page = this.pages.get(key(i, j));
      if (page === this.shown[slot] && !page?.dirty) continue;
      this.shown[slot] = page;
      if (page) { grid.set(page.pixels, slot * PAGE); page.dirty = false; }
      else grid.fill(0, slot * PAGE, (slot + 1) * PAGE);
      near.addLayerUpdate(slot); near.needsUpdate = true;
    }
  }
}
