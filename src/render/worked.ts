// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Worked land: fields of grain, coal pits, peat fields and the felled parts of a forest, as the game's ground draws them
 * (`terrain_peat.gdshaderinc`, `terrain_felled.gdshaderinc`), and where coal and peat lie while a business that needs land is in hand.
 * All of it is colour on the ground as it lies; outside the rectangle around it a pixel reads nothing.
 */
import * as THREE from 'three/webgpu';
import { dFdx, dFdy, Discard, float, Fn, If, ivec2, max, mix, positionWorld, smoothstep, texture, uniform, vec3, vec4, wgsl, wgslFn } from 'three/tsl';
import type { World } from '../world/world';
import { daylight, hazed, lit, sunlight, wetted, type F, type V2, type V3 } from './light';
import { noiseTexture } from './noise';
import { viewed } from './views.ts';
import { AGES, areasOf, edges, felledOf, GRAIN, type Area, type Felled } from '../sim/worked.ts';

/** Metres from the edge of an area, inwards, that the picture of edges tells apart, and the texels it has at most a side. */
const LEAST = -8, SPAN = 32, MOST = 2048;
/** Before whatever else is drawn over the ground and lets it through. */
export const WORKED = -1;
type V4 = THREE.Node<'vec4'>;
type Rect = [number, number, number, number];
const picture = (data: Uint8Array<ArrayBuffer>, wide: number, deep: number, format: THREE.PixelFormat = THREE.RGBAFormat, filter: THREE.MagnificationTextureFilter = THREE.LinearFilter): THREE.DataTexture => { const t = new THREE.DataTexture(data, wide, deep, format); t.minFilter = t.magFilter = filter; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
const table = (data: Float32Array<ArrayBuffer>): THREE.DataTexture => { const t = new THREE.DataTexture(data, data.length / 4, 1, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; };

const tools = wgsl(/* wgsl */`
fn wk_hash(p: vec2f) -> f32 { let h = (bitcast<u32>(i32(p.x)) * 1597334677u) ^ (bitcast<u32>(i32(p.y)) * 3812015801u); let k = (h ^ (h >> 16u)) * 2246822519u; return f32((k ^ (k >> 13u)) & 0xffffu) / 65535.0; }
fn wk_noise(p: vec2f) -> f32 { let i = floor(p); let f = p - i; let u = f * f * (3.0 - 2.0 * f); return mix(mix(wk_hash(i), wk_hash(i + vec2f(1, 0)), u.x), mix(wk_hash(i + vec2f(0, 1)), wk_hash(i + vec2f(1, 1)), u.x), u.y); }
// The part of a pixel, from..to metres across the strips, that lines of that half width cover, one every strip: so they fade with distance.
fn wk_lines(span: vec2f, strip: f32, phase: f32, half: f32) -> f32 { let at = span - phase + half; let n = floor(at / strip); let c = n * 2.0 * half + min(at - n * strip, vec2f(2.0 * half)); return (c.y - c.x) / (span.y - span.x); }
fn wk_state(strip: f32, slot: f32, day: f32) -> u32 { var h = bitcast<u32>(i32(strip)) * 374761393u + u32(slot) * 668265263u + u32(day) * 2246822519u; h = (h ^ (h >> 13u)) * 3266489917u; return (h ^ (h >> 16u)) & 3u; }
fn wk_strip(strip: f32, slot: f32, day: f32, ridge: f32) -> vec4f {
  switch wk_state(strip, slot, day) {
    case 0u: { return vec4f(0.064, 0.047, 0.037, 0.45); }
    case 1u: { return vec4f(0.128, 0.093, 0.068, 1.0); }
    case 2u: { return vec4f(mix(vec3f(0.096, 0.070, 0.053), vec3f(0.172, 0.128, 0.094), ridge), 0.5); }
    default: { return vec4f(0.082, 0.062, 0.049, 0.3); }
  }
}`);
/** `edge`: metres inside the area; `row`: the way across its strips, how far off they start, and what it is: 1 grain, 2 coal, 3 peat. */
const worked = wgslFn(/* wgsl */`
fn worked(base: vec4f, at: vec2f, dx: vec2f, dy: vec2f, edge: f32, row: vec4f, slot: f32, day: f32) -> vec4f {
  let across = row.xy; let along = vec2f(-across.y, across.x); let s = dot(at, across) - row.z; let c = dot(at, along);
  let foot = max(abs(dot(dx, across)) + abs(dot(dy, across)), 0.06); let span = s + vec2f(-0.5, 0.5) * foot;
  let broad = wk_noise(at * 0.016 + vec2f(7, 2)); let middle = wk_noise(at * 0.05); let fine = mix(wk_noise(at * 1.9), 0.5, smoothstep(0.3, 1.5, foot));
  let share = smoothstep(-0.6, 0.8, edge);
  if (row.w < 1.5) {
    // Ripe grain: drills close by, and the pair of tracks the tractor keeps to.
    let drills = 1.0 + 0.10 * sin(6.2832 * s / 0.5) * (1.0 - smoothstep(0.1, 0.3, foot));
    let tracks = wk_lines(span, 18.0, 8.1, 0.22) + wk_lines(span, 18.0, 9.9, 0.22);
    var grain = mix(vec3f(0.300, 0.235, 0.088), vec3f(0.392, 0.305, 0.128), broad * 0.6 + middle * 0.4) * (0.84 + 0.32 * fine) * drills;
    grain = mix(grain, vec3f(0.165, 0.130, 0.062), min(tracks, 1.0) * 0.75);
    return mix(base, vec4f(grain, 1.0), share * 0.94);
  }
  if (row.w < 2.5) {
    let rubble = mix(wk_noise(at * 0.7), 0.5, smoothstep(0.8, 4.0, foot));
    var coal = mix(vec3f(0.036, 0.034, 0.032), vec3f(0.110, 0.098, 0.082), smoothstep(0.25, 0.8, broad * 0.35 + middle * 0.35 + rubble * 0.3)) * (0.7 + 0.6 * fine);
    // Wheels keep a band along the rim worn and pale.
    coal = mix(coal, vec3f(0.150, 0.128, 0.100) * (0.85 + 0.3 * fine), smoothstep(2.0, 4.0, edge) * (1.0 - smoothstep(9.0, 11.0, edge)) * 0.7);
    return mix(base, vec4f(coal, 1.0), share * 0.94);
  }
  var ditch = wk_lines(span, 20.0, 0.0, 0.75); let ridge = wk_lines(span, 20.0, 10.0, 0.9);
  let first = floor(span.x / 20.0); let last = floor(span.y / 20.0); let next = select(clamp((span.y - last * 20.0) / foot, 0.0, 1.0), 0.0, first == last);
  let strip = mix(wk_strip(first, slot, day, ridge), wk_strip(last, slot, day, ridge), next);
  var peat = mix(strip.rgb, vec3f(0.0925, 0.0680, 0.0518), smoothstep(12.0, 40.0, foot));
  let wobble = wk_noise(vec2f(c * 0.06, s * 0.4)) * 1.6;
  peat *= 1.0 + strip.a * (0.20 * sin(14.96 * s + wobble) * (1.0 - smoothstep(0.10, 0.28, foot)) + 0.10 * sin(2.513 * s + wobble * 1.3) * (1.0 - smoothstep(0.6, 1.6, foot)));
  let off = abs(s - round(s / 20.0) * 20.0); let beside = mix(1.0 - smoothstep(1.0, 7.0, off), 0.35, smoothstep(5.0, 20.0, foot));
  peat *= (1.0 - 0.4 * beside * smoothstep(0.40, 0.85, wk_noise(vec2f(c * 0.014, s * 0.05) + vec2f(13, 41)))) * (0.8 + 0.4 * fine);
  // The haul track along the longest side, with its ruts.
  let track = max(min(span.y, 9.5) - max(span.x, 1.5), 0.0) / foot; let rut = (1.0 - smoothstep(0.15, 0.40, abs(abs(abs(s - 5.5) - 1.9) - 0.9))) * (1.0 - smoothstep(0.3, 1.2, foot));
  peat = mix(peat, vec3f(0.205, 0.165, 0.128) * (1.0 - 0.35 * rut), track); ditch *= 1.0 - track;
  let water = (1.0 - smoothstep(0.27, 0.35, off + 0.24 * (wk_noise(vec2f(c * 0.9, s * 0.5)) - 0.5))) * (1.0 - smoothstep(0.15, 0.60, foot));
  let rim = smoothstep(0.0, 0.5, edge) * (1.0 - smoothstep(1.2, 1.7, edge)) * (1.0 - smoothstep(1.5, 5.0, foot));
  peat = mix(peat, mix(vec3f(0.028, 0.023, 0.020), vec3f(0.066, 0.074, 0.082), water * (1.0 - rim)), max(ditch, rim));
  return mix(base, vec4f(peat, 1.0), share);
}`, [tools]);
/** `cover`: how much of a pixel is felled; `age` in days. */
const felled = wgslFn(/* wgsl */`
fn felled(base: vec4f, at: vec2f, dx: vec2f, dy: vec2f, cover: f32, age: f32, upright: f32) -> vec4f {
  let across = select(vec2f(0, 1), vec2f(1, 0), upright > 0.5); let c = dot(at, across.yx); var s = dot(at, across);
  let strip = floor(s / 20.0); s += (wk_noise(vec2f(c, s * 0.25) / 70.0) - 0.5) * 3.2;
  let pixel = max(length(dx), length(dy)); let foot = max(abs(dot(dx, across)) + abs(dot(dy, across)), 0.06); let span = s + vec2f(-0.5, 0.5) * foot; let old = smoothstep(4.0, 10.0, age);
  let road = wk_lines(span, 20.0, 0.0, 1.9); let rut = clamp(wk_lines(span, 20.0, -1.15, 0.36) + wk_lines(span, 20.0, 1.15, 0.36), 0.0, 1.0) * mix(0.35, 1.0, smoothstep(0.30, 0.65, wk_noise(vec2f(c / 17.0, strip * 3.7))));
  let mats = wk_noise(vec2f(c / 1.7, s / 4.6) + strip * 7.0) * 0.72 + wk_noise(vec2f(c * 2.9 + s * 1.3, s * 1.1 - c * 0.7)) * 0.28;
  let brash = mix(0.38, smoothstep(0.42, 0.78, mats), 1.0 - smoothstep(0.6, 2.6, pixel)) * (1.0 - road);
  var ground = mix(mix(vec3f(0.196, 0.172, 0.112), vec3f(0.160, 0.156, 0.090), old), mix(vec3f(0.285, 0.258, 0.170), vec3f(0.195, 0.190, 0.120), old), brash);
  ground = mix(mix(ground, vec3f(0.158, 0.132, 0.090), road * 0.7), vec3f(0.100, 0.080, 0.057), rut) * mix(0.75, 1.15, wk_noise(at / 27.0 + vec2f(5, 19)) * 0.6 + wk_noise(at / 9.5) * 0.4) * 0.8;
  let seen = 1.0 - smoothstep(0.12, 0.40, pixel);
  if (seen > 0.0) {
    let cell = floor(at / 3.4); let r = mix(0.14, 0.25, wk_hash(cell + 37.0)); let middle = (cell + 0.12 + 0.76 * vec2f(wk_hash(cell), wk_hash(cell + 91.0))) * 3.4; let soft = max(pixel, 0.03);
    ground = mix(ground, mix(vec3f(0.56, 0.44, 0.27), vec3f(0.33, 0.285, 0.215), old), (1.0 - smoothstep(r - soft, r + soft, distance(at, middle))) * step(wk_hash(cell + 113.0), 0.8) * seen * (1.0 - road));
  }
  // The grass comes back in tufts first, then between them.
  let tufts = mix(wk_noise(at / 2.6) * 0.6 + wk_noise(at / 9.0) * 0.4, 0.5, smoothstep(1.0, 4.0, pixel)); let back = clamp((age - 9.0) / 7.0, 0.0, 1.0);
  return mix(base, vec4f(ground, 1.0), cover * (1.0 - (1.0 - smoothstep(0.55, 0.80, tufts + 0.35 - back * 0.55)) * step(0.0001, back)));
}`, [tools]);

/** A rectangle of the map with a picture on it. */
class Sheet {
  readonly corner = uniform(new THREE.Vector2()); readonly size = uniform(new THREE.Vector2(1, 1)); readonly on = uniform(0); private readonly texels = uniform(new THREE.Vector2(1, 1));
  readonly map; constructor(first: THREE.DataTexture) { this.map = texture(first); }
  lay(next: THREE.DataTexture, x: number, z: number, cell: number): void { const { width, height } = next.image as { width: number; height: number }; this.map.value.dispose(); this.map.value = next; this.corner.value.set(x, z); this.size.value.set(width * cell, height * cell); this.texels.value.set(width, height); this.on.value = 1; }
  /** The texel a place on it lies in, as it was written. */
  own(uv: V2) { return this.map.load(ivec2(uv.mul(this.texels))); }
  /** Does this for a pixel on it. */
  within(at: V2, does: (uv: V2) => void): void { If(this.on.greaterThan(0), () => { const uv = at.sub(this.corner).div(this.size).toVar(); If(uv.x.greaterThan(0).and(uv.y.greaterThan(0)).and(uv.x.lessThan(1)).and(uv.y.lessThan(1)), () => does(uv as V2)); }); }
}

export class Worked {
  /** Days since the city began; the peat's strips are worked by it. */
  readonly day = uniform(1);
  private readonly riches = new Sheet(picture(new Uint8Array(4), 1, 1)); private readonly fields = new Sheet(picture(new Uint8Array(4), 1, 1)); private readonly cut = new Sheet(picture(new Uint8Array(4), 1, 1));
  private readonly rows = texture(table(new Float32Array(4))); private rich = false; private boxes: Rect[] = []; private wanted = false; private areas: readonly Area[] = []; private bare: Felled | undefined;
  private readonly lands: THREE.Material[] = []; private readonly marks: THREE.Material[] = [];
  private readonly world: World;
  constructor(world: World) { this.world = world; }

  /** Takes up where coal and peat lie: the first sample across and down, how many, and a word each. */
  lies(w: Uint32Array): void {
    this.rich = w.length > 0; if (!this.rich) { this.riches.on.value = 0; this.seen(); return; }
    const [i, j, wide, deep] = w as unknown as [number, number, number, number], { cell } = this.world.header, { half } = this.world, data = new Uint8Array((wide + 2) * (deep + 2) * 4);
    // A bare rim, so that nothing is drawn past the edge.
    for (let b = 0; b < deep; b++) for (let a = 0; a < wide; a++) { const at = ((b + 1) * (wide + 2) + a + 1) * 4, word = w[4 + b * wide + a]!; data[at] = word & 255; data[at + 1] = word >> 8 & 255; }
    this.riches.lay(picture(data, wide + 2, deep + 2), (i - 1.5) * cell - half, (j - 1.5) * cell - half, cell); this.riches.on.value = Number(this.wanted); this.seen();
  }
  /** Shows coal and peat on the ground, or not. */
  show(on: boolean): void { this.wanted = on; this.riches.on.value = Number(on && this.rich); this.seen(); }

  /** Takes up the fields, pits and peat fields; gives the rectangles in which something has come or gone. */
  put(words: Uint32Array): Rect[] {
    const next = areasOf(words), key = (a: Area) => [a.kind, ...a.corners].join(), had = new Set(this.areas.map(key)), has = new Set(next.map(key));
    const moved = [...this.areas.filter(a => !has.has(key(a))), ...next.filter(a => !had.has(key(a)))].map(a => a.box); this.areas = next;
    if (!next.length) { this.fields.on.value = 0; this.seen(); return moved; }
    const box = next.reduce<Rect>((b, { box: o }) => [Math.min(b[0], o[0]), Math.min(b[1], o[1]), Math.max(b[2], o[2]), Math.max(b[3], o[3])], [Infinity, Infinity, -Infinity, -Infinity]).map((v, k) => v + (k < 2 ? LEAST : -LEAST)) as Rect;
    const cell = Math.max(2, (box[2] - box[0]) / MOST, (box[3] - box[1]) / MOST), wide = Math.ceil((box[2] - box[0]) / cell) + 1, deep = Math.ceil((box[3] - box[1]) / cell) + 1;
    this.fields.lay(picture(edges(next, box[0], box[1], cell, wide, deep, LEAST, SPAN), wide, deep, THREE.RGFormat), box[0], box[1], cell);
    this.rows.value.dispose(); this.rows.value = table(Float32Array.from([0, 0, 0, 0, ...next.flatMap(a => [...a.frame.slice(0, 3), a.kind])])); this.seen();
    return moved;
  }
  /** Takes up the felled parts of the forests, likewise. */
  fell(words: Uint32Array): Rect[] {
    const was = this.bare, now = this.bare = felledOf(words); if (!now) { this.cut.on.value = 0; this.seen(); return was ? [was.box] : []; }
    this.cut.lay(picture(now.bytes, now.wide, now.deep, THREE.RGFormat), now.box[0], now.box[1], now.cell); this.seen();
    return was ? now.since(was) : [now.box];
  }
  /** What grows on worked land in place of what the land grows by itself: grain, nothing (-1), or undefined where none is worked. */
  readonly grows = (x: number, z: number): number | undefined => {
    for (const a of this.areas) if (a.holds(x, z)) return a.kind === 1 ? GRAIN : -1;
    return this.bare?.bare(x, z, this.day.value) ? -1 : undefined;
  };

  /**
   * All this as a coat over ground that is drawn already, on its own triangles: only what it covers costs anything, and nothing while there is none.
   * In the ground's own shader it cost every pixel of the land 2 ms a frame.
   */
  coats(normal: V3, position?: V3): THREE.Material[] {
    const at = positionWorld.xz as V2, over = (how: THREE.Material[], colour: () => V4) => {
      const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
      if (position) m.positionNode = position; m.fragmentNode = Fn(() => { const all = colour().toVar(); If(all.a.lessThan(0.004), () => { Discard(); }); return all; })(); m.visible = false; how.push(m); return m;
    };
    return [over(this.lands, () => { const all = this.over(at).toVar(); If(all.a.greaterThan(0.004), () => { all.rgb.assign(hazed(lit(viewed(wetted(all.rgb.div(all.a) as V3, normal.y as F)), normal, sunlight()))); }); return all; }), over(this.marks, () => this.lie(at))];
  }
  /** Makes the coats ready before the first of them is seen. */
  async warm(draw: () => Promise<void>): Promise<void> { for (const m of [...this.lands, ...this.marks]) m.visible = true; try { await draw(); } finally { this.seen(); } }
  /** Whether there is anything to draw. */
  get any(): boolean { return this.boxes.length > 0; }
  /** Whether any of it lies in a rectangle. */
  readonly meets = (x0: number, z0: number, x1: number, z1: number): boolean => { for (const b of this.boxes) if (b[0] < x1 && b[2] > x0 && b[1] < z1 && b[3] > z0) return true; return false; };
  private seen(): void {
    const rim = 2;
    this.boxes = [...this.areas.map(({ box: b }): Rect => [b[0] - rim, b[1] - rim, b[2] + rim, b[3] + rim]), ...(this.bare?.parts ?? [])];
    for (const m of this.lands) m.visible = this.any; for (const m of this.marks) m.visible = this.riches.on.value > 0;
  }
  /** Coal and peat, in plain daylight: a mark on the land, seen far and wide while a place is chosen. In a material of its own, as the other is too heavy for the whole view. */
  private lie(at: V2): V4 {
    const { riches } = this, uv = at.sub(riches.corner).div(riches.size), rich = riches.map.sample(uv).level(float(0)), within = uv.sub(0.5).abs(), most = max(rich.r, rich.g);
    const coal = mix(vec3(0.16, 0.135, 0.105), vec3(0.025, 0.023, 0.021), rich.r), peat = mix(vec3(0.36, 0.22, 0.12), vec3(0.20, 0.105, 0.045), rich.g);
    return vec4(rich.r.greaterThanEqual(rich.g).select(coal, peat).mul(daylight), most.mul(0.7).mul(max(within.x, within.y).lessThan(0.5).select(1, 0))) as V4;
  }
  /** The colour, times how much there is of it, and that. */
  private over(at: V2): V4 {
    const { fields, cut, rows, day } = this;
    return Fn(() => {
      const out = vec4(0).toVar(), dx = dFdx(at).toVar(), dy = dFdy(at).toVar();
      cut.within(at, uv => {
        const sway = texture(noiseTexture(), at.div(420)).level(float(0)).gb.sub(0.5).mul(16), there = uv.add(sway.div(cut.size)).clamp(0, 0.9999).toVar(), cover = cut.map.sample(there).level(float(0)).r.toVar();
        If(cover.greaterThan(0.2), () => {
          const code = cut.own(there as unknown as V2).g.mul(255).add(0.5).floor(), upright = code.greaterThanEqual(AGES).select(1, 0), born = code.mod(AGES);
          out.assign(felled(out, at, dx, dy, smoothstep(0.38, 0.62, cover), day.sub(born).mod(AGES), upright) as unknown as V4);
        });
      });
      fields.within(at, uv => {
        const edge = fields.map.sample(uv).level(float(0)).r.mul(SPAN).add(LEAST).toVar();
        If(edge.greaterThan(-0.7), () => { const slot = fields.own(uv).g.mul(255).add(0.5).floor().toVar(); out.assign(worked(out, at, dx, dy, edge, rows.load(ivec2(slot.toInt(), 0)), slot, day) as unknown as V4); });
      });
      return out;
    })() as unknown as V4;
  }
}
