// SPDX-License-Identifier: GPL-3.0-or-later
/** Bakes public/sky. The air is the game's fixed sea-level
 *  Hillaire atmosphere (rust/game/src/nodes/atmosphere.rs), adapted from Epic's
 *  RenderSkyRayMarching.hlsl (MIT notice in CREDITS.md); the clouds are its noises. Distances in km. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { DataUtils } from 'three/src/extras/DataUtils.js';
type V = [number, number, number];
const R = 6360, TOP = 100, W = 32, H = 24, N = 128, M = 48, SLICES = 153, out = pathToFileURL('public/sky/');
mkdirSync(out, { recursive: true });
const map3 = (f: (i: 0 | 1 | 2) => number): V => [f(0), f(1), f(2)], lerp = (a: number, b: number, t: number) => a + (b - a) * t, clamp = (v: number, a = 0, b = 1) => Math.min(Math.max(v, a), b);

const table = (f: (h: number, mu: number) => V): V[] => Array.from({ length: M * N }, (_, i) => { const u = (i % N) / (N - 1), v = Math.floor(i / N) / (M - 1); return f(TOP * v * v, 1.25 * u * u - 0.25); });
function get(t: V[], h: number, mu: number): V {
  const x = Math.sqrt(clamp((mu + 0.25) * 0.8)) * (N - 1), y = Math.sqrt(clamp(h / TOP)) * (M - 1), a = Math.min(Math.floor(x), N - 2), b = Math.min(Math.floor(y), M - 2);
  const row = (j: number, c: 0 | 1 | 2) => lerp(t[j * N + a]![c], t[j * N + a + 1]![c], x - a);
  return map3(c => lerp(row(b, c), row(b + 1, c), y - b));
}
const RAY: V = [0.005802, 0.013558, 0.0331], OZONE: V = [0.00065, 0.001881, 0.000085];
function medium(h: number): { ray: V; mie: number; ext: V } {
  const thin = Math.exp(-h / 8), mie = 0.003996 * Math.exp(-h / 1.2), layer = Math.max(1 - Math.abs(h - 25) / 15, 0);
  return { ray: map3(c => RAY[c] * thin), mie, ext: map3(c => RAY[c] * thin + mie * 1.11 + OZONE[c] * layer) };
}
function boundary(h: number, mu: number): [number, boolean] {
  const p = (R + h) * mu, d = p * p - h * (2 * R + h);
  return p < 0 && d >= 0 ? [-p - Math.sqrt(d), true] : [Math.sqrt(Math.max(d + TOP * (2 * R + TOP), 0)) - p, false];
}
const height = (h: number, mu: number, t: number) => Math.max(Math.sqrt((R + h) ** 2 + t * (t + 2 * (R + h) * mu)), R) - R;
const through = table((h, mu) => {
  const [end, blocked] = boundary(h, mu); if (blocked) return [0, 0, 0];
  const depth: V = [0, 0, 0];
  for (let i = 0; i < 48; i++) { const t = (i + 0.5) / 48, { ext } = medium(height(h, mu, end * t * t)); for (const c of [0, 1, 2] as const) depth[c] += ext[c] * ((2 * end * t) / 48); }
  return map3(c => Math.exp(-depth[c]));
});
function trace(h: number, mu: number, sun: number, cosine: number, multiple?: V[]): { light: V; response: V } {
  const [end, ground] = boundary(h, mu), left: V = [1, 1, 1], light: V = [0, 0, 0], response: V = [0, 0, 0], iso = 0.25 / Math.PI, g = 0.8;
  const pr = multiple ? iso * 0.75 * (1 + cosine * cosine) : iso, pm = multiple ? (iso * (1 - g * g)) / Math.max(1 + g * g - 2 * g * cosine, 0.04) ** 1.5 : iso;
  const local = (t: number, z: number) => ((R + h) * sun + t * cosine) / (R + z); let start = 0;
  for (let i = 1; i <= 24; i++) {
    const next = end * (i / 24) ** 2, t = (start + next) / 2, z = height(h, mu, t), s = local(t, z), { ray, mie, ext } = medium(z), lit = get(through, z, s), more = multiple ? get(multiple, z, s) : [0, 0, 0];
    for (const c of [0, 1, 2] as const) {
      const tr = Math.exp(-ext[c] * (next - start)), weight = (left[c] * (1 - tr)) / Math.max(ext[c], 1e-12);
      light[c] += weight * (lit[c] * (ray[c] * pr + mie * pm) + more[c]! * (ray[c] + mie)); response[c] += weight * (ray[c] + mie); left[c] *= tr;
    }
    start = next;
  }
  if (ground) { const s = local(end, 0), lit = get(through, 0, s); for (const c of [0, 1, 2] as const) light[c] += (left[c] * lit[c] * 0.15 * Math.max(s, 0)) / Math.PI; }
  return { light, response };
}
const multiple = table((h, sun) => {
  const light: V = [0, 0, 0], response: V = [0, 0, 0];
  for (let i = 0; i < 32; i++) {
    const mu = (i + 0.5) / 16 - 1, r = trace(h, mu, sun, mu * sun + Math.sqrt((1 - sun * sun) * (1 - mu * mu)) * Math.cos(i * 2.399963));
    for (const c of [0, 1, 2] as const) { light[c] += r.light[c]; response[c] += r.response[c]; }
  }
  return map3(c => light[c] / (32 - response[c]));
});
const view = new Uint16Array(W * H * SLICES * 4), ambient: V[] = [], horizon: V[] = [], zenith: V[] = [], half = DataUtils.toHalfFloat;
for (let i = 0; i < SLICES; i++) {
  const sun = Math.sin(((i <= 112 ? i * 0.25 - 16 : i - 100) * Math.PI) / 180), sum: V = [0, 0, 0], rim: V = [0, 0, 0]; let total = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const mu = (y / (H - 1)) ** 2, { light: l } = trace(0, mu, sun, mu * sun + Math.sqrt((1 - mu * mu) * (1 - sun * sun)) * Math.cos((Math.PI * x) / (W - 1)), multiple);
    view.set([half(l[0]), half(l[1]), half(l[2]), half(1)], ((i * H + y) * W + x) * 4);
    const w = x === 0 || x === W - 1 ? 0.5 : 1, weight = w * mu * Math.sqrt(mu) * (y === H - 1 ? 0.5 : 1); total += weight;
    for (const c of [0, 1, 2] as const) { if (y === 0) rim[c] += (l[c] * w) / (W - 1); sum[c] += l[c] * weight; }
    if (y === H - 1 && x === 0) zenith.push(l);
  }
  ambient.push(map3(c => sum[c] / total)); horizon.push(rim);
}
const direct = Array.from({ length: 91 }, (_, deg) => get(through, 0, Math.sin((deg * Math.PI) / 180)));
const short = (list: V[]) => list.map(v => v.map(n => Number(n.toPrecision(5))));
writeFileSync(new URL('air.bin', out), view); writeFileSync(new URL('air.json', out), JSON.stringify({ ambient: short(ambient), horizon: short(horizon), zenith: short(zenith), direct: short(direct) }));

// Clouds: where they stand (a tile of 8192 m) and what carves them (a volume that tiles).
const hash = (x: number, y: number, z: number, k: number) => { let v = Math.imul(x, 0x9e3779b9) ^ Math.imul(y, 0x85ebca6b) ^ Math.imul(z, 0xc2b2ae35) ^ Math.imul(k + 1, 0x27d4eb2d); v ^= v >>> 16; v = Math.imul(v, 0x7feb352d); v ^= v >>> 15; v = Math.imul(v, 0x846ca68b); return ((v ^ (v >>> 16)) >>> 8) / 16777216; };
const mod = (a: number, n: number) => ((a % n) + n) % n, ease = (t: number) => t * t * (3 - 2 * t);
const value = (u: number, v: number, n: number, k = 0) => { const x = mod(u, 1) * n, y = mod(v, 1) * n, i = Math.floor(x), j = Math.floor(y), fx = ease(x - i), fy = ease(y - j), at = (a: number, b: number) => hash((i + a) % n, (j + b) % n, 7, k); return lerp(lerp(at(0, 0), at(1, 0), fx), lerp(at(0, 1), at(1, 1), fx), fy); };
function cells2(u: number, v: number, n: number): number {
  const x = mod(u, 1) * n, y = mod(v, 1) * n, i = Math.floor(x), j = Math.floor(y); let best = 4;
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const ci = mod(i + a, n), cj = mod(j + b, n); best = Math.min(best, (i + a + 0.15 + 0.7 * hash(ci, cj, 1, 0) - x) ** 2 + (j + b + 0.15 + 0.7 * hash(ci, cj, 2, 0) - y) ** 2); }
  return 1 - Math.min(Math.sqrt(best), 1);
}
const SIDE = 512, shape = new Uint8Array(SIDE * SIDE * 4);
for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
  const u = i / SIDE, v = j / SIDE, x = u + (value(u, v, 4, 1) - 0.5) * 0.073, y = v + (value(u, v, 4, 2) - 0.5) * 0.073;
  const body = 0.8 * (value(x, y, 8) * 0.52 + value(x, y, 16) * 0.26 + value(x, y, 32) * 0.13 + value(x, y, 64) * 0.06 + value(x, y, 128) * 0.03) + 0.2 * cells2(x, y, 16);
  shape.set([body, 0.7 * cells2(x, y, 32) + 0.3 * cells2(x, y, 64), value(u, v, 8, 3) * 0.65 + value(u, v, 16, 3) * 0.35, value(u, v, 8, 4) * 0.65 + value(u, v, 16, 4) * 0.35].map(t => clamp(t) * 255), (j * SIDE + i) * 4);
}
function cells3(x: number, y: number, z: number, n: number): number {
  x *= n; y *= n; z *= n; const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let best = 4;
  for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const p = mod(i + a, n), q = mod(j + b, n), r = mod(k + c, n); best = Math.min(best, (i + a + hash(p, q, r, 5) - x) ** 2 + (j + b + hash(p, q, r, 6) - y) ** 2 + (k + c + hash(p, q, r, 7) - z) ** 2); }
  return 1 - Math.min(best, 1);
}
function slope(x: number, y: number, z: number, n: number): number {
  x *= n; y *= n; z *= n; const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = [x - i, y - j, z - k] as const, e = f.map(t => t * t * t * (t * (t * 6 - 15) + 10)); let sum = 0;
  for (let c = 0; c < 8; c++) { const a = c & 1, b = (c >> 1) & 1, d = c >> 2, p = mod(i + a, n), q = mod(j + b, n), r = mod(k + d, n); sum += ((hash(p, q, r, 8) * 2 - 1) * (f[0] - a) + (hash(p, q, r, 9) * 2 - 1) * (f[1] - b) + (hash(p, q, r, 10) * 2 - 1) * (f[2] - d)) * (a ? e[0]! : 1 - e[0]!) * (b ? e[1]! : 1 - e[1]!) * (d ? e[2]! : 1 - e[2]!); }
  return sum * 1.6;
}
const DEEP = 64, volume = new Uint8Array(DEEP ** 3 * 4);
for (let k = 0; k < DEEP; k++) for (let j = 0; j < DEEP; j++) for (let i = 0; i < DEEP; i++) {
  const x = (i + 0.5) / DEEP, y = (j + 0.5) / DEEP, z = (k + 0.5) / DEEP, fbm = [4, 8, 16, 32].map(n => cells3(x, y, z, n)), stack = (o: number) => fbm[o]! * 0.625 + fbm[o + 1]! * 0.25 + (fbm[o + 2] ?? fbm[3]!) * 0.125;
  let soft = 0; for (let n = 4, share = 1; n <= 32; n *= 2, share *= 0.55) soft += share * slope(x, y, z, n);
  const billow = Math.abs(lerp(1, soft, 0.5) * 2 - 1), g = stack(0);
  volume.set([g + billow * (1 - g), g, stack(1), stack(2)].map(t => clamp(t) * 255), ((k * DEEP + j) * DEEP + i) * 4);
}
writeFileSync(new URL('clouds.bin', out), Buffer.concat([shape, volume]));
