// SPDX-License-Identifier: GPL-3.0-or-later
/** Draws what driving leaves on the ground: the marks of wheels, and where a sweeper has been, which the paving reads. */
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cross, distance, float, max, mix, normalize, positionGeometry, positionWorld, smoothstep, step, texture, varying, vec3, vec4, wgslFn } from 'three/tsl';
import { CELLS, DRIES, FADES, PIECE, PIECES, REACH, SIDE, type Marks, type Swept } from '../drive/traces.ts';
import { time, toSun, type F, type V2, type V3 } from './light';
import { ACROSS, ALONG } from '../drive/sand.ts';
import { shared, sharedArray } from './shared.ts';
import { square } from './shades';

/** Seconds that rubber and grooves stay, and over which they then fade; metres over the ground; metres from the eye over which they go. */
const RUBBER_STAYS = 60, GROOVES_STAY = 120, FADE = 30, LIFT = 0.015, FAR = [250, 350] as const;

/** What light a groove leaves, of that on flat ground: `u` runs across it from 0 to 1, `way` along it. In gravel it is shallow and ragged and has no tread. */
const groove = wgslFn(/* wgsl */`
fn groove(at: vec2f, u: f32, wide: f32, way: f32, across: vec3f, along: vec3f, toSun: vec3f, gravel: f32) -> f32 {
  let bar_m = 0.085;
  let detail = 1.0 - smoothstep(0.25, 0.6, fwidth(way) / bar_m);
  let crumble = grooveNoise(at * 9.0) * 0.6 + grooveNoise(at * 27.0) * 0.4 - 0.5;
  let stones = grooveNoise(at * 38.0);
  let half = wide * 0.5;
  let off = (u - 0.5) * wide + crumble * mix(0.035, 0.07, gravel) + (stones - 0.5) * 0.03 * gravel;
  let slope = (grooveHeight(off + 0.004, half) - grooveHeight(off - 0.004, half)) / 0.008 * mix(1.0, 0.45, gravel);
  let x = abs(off) / half;
  let bottom = 1.0 - smoothstep(0.38, 0.55, x);
  // A wheel that slides sideways ploughs its own bars away.
  let rolls = 1.0 - smoothstep(0.46, 0.6, wide);
  let bar = sin((way + abs(off) * 0.35) / bar_m * 6.2832) * 0.32 * bottom * detail * rolls * (1.0 - gravel);
  let grit = (grooveNoise(at * 60.0) - 0.5) * mix(0.25, 0.5, gravel) * (1.0 - smoothstep(0.7, 1.0, x)) * detail;
  let normal = normalize(vec3f(0.0, 1.0, 0.0) - across * (slope + grit) - along * bar);
  let flat_light = max(toSun.y, 0.08);
  let sky = 0.55;
  var light = (sky + max(dot(normal, toSun), 0.0) / max(flat_light, 0.35)) / (sky + flat_light / max(flat_light, 0.35));
  // The earth shows in patches between the stones that stayed, and pale loose ones lie on the rim.
  let bare = 0.52 * smoothstep(0.2, 0.7, grooveNoise(at * 5.0) * 0.6 + stones * 0.4);
  light *= 1.0 - mix(0.16, bare, gravel) * bottom;
  let r = (x - 0.72) / 0.17;
  light += 0.30 * gravel * exp(-r * r) * smoothstep(0.5, 0.75, stones) * detail;
  return clamp(light, 0.45, 1.35);
}
fn grooveHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(41.3, 289.1))) * 4375.85); }
fn grooveNoise(p: vec2f) -> f32 {
  let i = floor(p); let f = smoothstep(vec2f(0.0), vec2f(1.0), p - i);
  return mix(mix(grooveHash(i), grooveHash(i + vec2f(1.0, 0.0)), f.x), mix(grooveHash(i + vec2f(0.0, 1.0)), grooveHash(i + 1.0), f.x), f.y);
}
/** Metres: a pressed floor and a pushed-up rim. */
fn grooveHeight(u: f32, half: f32) -> f32 {
  let x = abs(u) / half; let r = (x - 0.72) / 0.15;
  return 0.022 * exp(-r * r) - 0.045 * (1.0 - smoothstep(0.42, 0.68, x));
}`);

/** All marks in one draw. They multiply what lies under them, so its colour and its light stay. */
export class MarksView {
  readonly mesh: THREE.Mesh; private readonly marks: Marks; private readonly rows: THREE.InstancedInterleavedBuffer;
  constructor(marks: Marks) {
    this.marks = marks; const g = square(); g.instanceCount = 0; this.rows = new THREE.InstancedInterleavedBuffer(marks.rows, PIECE);
    ['start', 'stop', 'ends', 'rest'].forEach((name, i) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.rows, 4, i * 4)));
    const from = attribute<'vec4'>('start', 'vec4'), to = attribute<'vec4'>('stop', 'vec4'), ends = attribute<'vec4'>('ends', 'vec4'), rest = attribute<'vec4'>('rest', 'vec4');
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor });
    const end = step(0, positionGeometry.z) as F, side = positionGeometry.x.mul(0.5) as F, way = to.xyz.sub(from.xyz), long = max(way.length(), 0.001), ahead = way.div(long), right = normalize(cross(ahead, vec3(0, 1, 0)));
    const slant = side.mul(to.w).mul(mix(ends.z, ends.w, end)) as F, at = mix(from.xyz, to.xyz, end).add(right.mul(side.mul(to.w))).add(ahead.mul(slant)).add(vec3(0, LIFT, 0)) as V3;
    // Towards the eye, which moves nothing in the picture: the ground never covers it from afar.
    m.positionNode = mix(cameraPosition, at, 0.996); m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -12;
    const kind = varying(rest.y), stays = mix(float(RUBBER_STAYS), GROOVES_STAY, step(0.5, rest.y)), strong = varying(mix(ends.x, ends.y, end).mul(smoothstep(stays, stays.add(FADE), time.sub(from.w)).oneMinus()).mul(smoothstep(FAR[0], FAR[1], distance(at, cameraPosition)).oneMinus()));
    const u = varying(side.add(0.5)), beside = u.mul(2).sub(1).abs(), wide = varying(to.w), rolled = varying(rest.x.add(end.mul(long)).add(slant));
    // Rubber is darker at the tread's edges, where a sliding tyre presses, and soft outside them.
    const rubber = float(1).sub(strong.mul(smoothstep(0.75, 1, beside).oneMinus()).mul(mix(0.65, 1, smoothstep(0.2, 0.7, beside))).mul(0.94));
    const pressed = mix(float(1), groove({ at: positionWorld.xz, u, wide, way: rolled, across: varying(right), along: varying(ahead), toSun, gravel: step(1.5, kind) }) as unknown as F, strong.mul(smoothstep(0.85, 1, beside).oneMinus()));
    m.colorNode = vec4(vec3(mix(rubber, pressed, step(0.5, kind))), 1);
    this.mesh = new THREE.Mesh(g, m); this.mesh.renderOrder = 1; this.mesh.frustumCulled = false; this.mesh.visible = false;
  }
  /** Only the pieces that changed go to the graphics card. */
  draw(): void {
    const { marks, mesh, rows } = this; mesh.visible = marks.count > 0 && time.value - marks.laid < GROOVES_STAY + FADE; if (marks.high < 0 || !mesh.visible) return;
    (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = marks.count; rows.clearUpdateRanges(); rows.addUpdateRange(marks.low * PIECE, (marks.high - marks.low + 1) * PIECE); rows.needsUpdate = true; marks.low = PIECES; marks.high = -1;
  }
}

const map = new THREE.DataArrayTexture(new Float32Array(CELLS * CELLS * SIDE * SIDE * 2), CELLS, CELLS, SIDE * SIDE); map.format = THREE.RGFormat; map.type = THREE.FloatType; map.needsUpdate = true;
/** The square of swept ground: x and z of its middle and how far it reaches, 0 without any. */
const around = shared(new THREE.Vector3()), tiles = texture(map);
/** How clean a place is swept and how wet that left it, both 0 to 1 and smooth between cells. */
const cleaned = wgslFn(/* wgsl */`
fn cleaned(at: vec2f, around: vec3f, now: f32, tiles: texture_2d_array<f32>) -> vec2f {
  let off = abs(at - around.xy);
  if (max(off.x, off.y) >= around.z) { return vec2f(0.0); }
  let p = at * 4.0 - 0.5; let i = vec2i(floor(p)); let f = fract(p);
  var sum = vec2f(0.0);
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1); let cell = i + o; let slot = (cell >> vec2u(7u)) & vec2i(${SIDE - 1});
    let was = textureLoad(tiles, cell & vec2i(${CELLS - 1}), slot.y * ${SIDE} + slot.x, 0).g;
    if (was > 0.0) {
      let share = mix(1.0 - f.x, f.x, f32(o.x)) * mix(1.0 - f.y, f.y, f32(o.y)); let age = now - was;
      sum += share * vec2f(1.0 - smoothstep(${FADES}.0, ${FADES * 2}.0, age), 1.0 - smoothstep(0.15, 1.0, age / ${DRIES}.0));
    }
  }
  return sum;
}`);
/** Seconds since a place was swept, -1 where it was not or is dirty again. */
const since = wgslFn(/* wgsl */`
fn since(at: vec2f, around: vec3f, now: f32, tiles: texture_2d_array<f32>) -> f32 {
  let off = abs(at - around.xy);
  if (max(off.x, off.y) >= around.z) { return -1.0; }
  let cell = vec2i(floor(at * 4.0)); let slot = (cell >> vec2u(7u)) & vec2i(${SIDE - 1});
  let was = textureLoad(tiles, cell & vec2i(${CELLS - 1}), slot.y * ${SIDE} + slot.x, 0).rg;
  return select(-1.0, now - was.x, was.x > 0.0 && now - was.y < ${FADES}.0);
}`);
export const sweptSince = (at: V2): F => since({ at, around, now: time, tiles }) as unknown as F;
export const swept = (at: V2): V2 => cleaned({ at, around, now: time, tiles }) as unknown as V2;

/** Shows the swept ground round a place. */
export function showSwept(swept: Swept, x: number, z: number): void {
  swept.centre(x, z); if (!swept.any) return; around.value.set(x, z, REACH);
  if (map.image.data !== swept.near) { map.image.data = swept.near; map.needsUpdate = true; }
  if (swept.changed.size) { for (const layer of swept.changed) map.addLayerUpdate(layer); swept.changed.clear(); map.needsUpdate = true; }
}

/** Sand before the gates of building sites, the nearest first (`SiteSand.rows`). */
const gates = sharedArray([0, 1, 2, 3].map(() => new THREE.Vector4()), 'vec4');
const sandy = wgslFn(/* wgsl */`
fn sandy(at: vec2f, a: vec4f, b: vec4f, c: vec4f, d: vec4f) -> f32 {
  var most = 0.0; var all = array<vec4f, 4>(a, b, c, d);
  for (var k = 0; k < 4; k++) {
    let site = all[k]; if (site.w <= 0.0) { break; }
    let way = vec2f(sin(site.z), cos(site.z)); let off = at - site.xy; let across = dot(off, way); let along = dot(off, vec2f(way.y, -way.x));
    if (abs(along) > ${ALONG[1]}.0 || across > ${ACROSS[1]}.0 || across < -3.0) { continue; }
    // Wheels draw it out along the street.
    let drawn = 0.6 * lumps(vec2f(along * 0.10, across * 1.7) + site.xy) + 0.4 * lumps(vec2f(along * 0.45, across * 0.9));
    most = max(most, site.w * (1.0 - smoothstep(${ALONG[0]}.0, ${ALONG[1]}.0, abs(along))) * (1.0 - smoothstep(${ACROSS[0]}, ${ACROSS[1]}.0, across)) * smoothstep(-3.0, -1.0, across) * (0.10 + 0.85 * smoothstep(0.30, 0.75, drawn)));
  }
  return most;
}`, [wgslFn(/* wgsl */`
fn lumps(p: vec2f) -> f32 {
  let i = floor(p); var f = p - i; f = f * f * (3.0 - 2.0 * f); let n = vec2f(127.1, 311.7);
  let q = fract(sin(vec4f(dot(i, n), dot(i + vec2f(1.0, 0.0), n), dot(i + vec2f(0.0, 1.0), n), dot(i + 1.0, n))) * 43758.5);
  return mix(mix(q.x, q.y, f.x), mix(q.z, q.w, f.x), f.y);
}`) as never]);
/** How much of it lies at a place, 0 to 0.95. */
export const siteSand = (at: V2): F => { const [a, b, c, d] = [0, 1, 2, 3].map(i => gates.element(i)); return sandy({ at, a, b, c, d } as never) as unknown as F; };
export function showSand(rows: Float32Array): void { (gates.array as THREE.Vector4[]).forEach((v, i) => v.fromArray(rows, i * 4)); }
