// SPDX-License-Identifier: GPL-3.0-or-later
/** Shrubs, flowers, hedges, rocks and dead wood: each kind a batch, with simpler models farther off. */
import { pictureAt, unpack } from './pictures';
import { HANDHELD } from '../ui/handheld.ts';
import * as THREE from 'three/webgpu';
import { abs, attribute, cos, float, floor, interleavedGradientNoise, mix, mod, normalize, positionLocal, pow, screenCoordinate, select, sin, smoothstep, texture, uint, uv, varying, vec3 } from 'three/tsl';
import { NUMBERS, read, sortOf, squaresIn, SQUARE, TREES, type Stands } from '../world/plants.ts';
import { freeEnds } from '../world/hedge.ts';
import type { World } from '../world/world';
import { gridUv } from './ground';
import { crown, eye, greyed, kind, place, tint, turnBy } from './leaf';
import { pushed } from './downwash';
import { blows, hazed, lit, sunlight, time, wetted, type F, type V2, type V3 } from './light';
import { SMALL } from './scatter.ts';
import { nearby } from './stands';
import type { Casters } from './shadows';

type Look = 'leaves' | 'hedge' | 'stone' | 'wood';
interface Model { name: string; look: Look; height: number; levels: { at: number; corners: number; triangles: number }[] }
/** Bytes of a corner in plants.bin; floats of a plant here: its place and kind as in leaf.ts, then the metres between which this level shows. */
const CORNER = 28, FLOATS = 10;
/** Share of its distance over which a level gives way to the next. */
const BAND = 0.12;
const span = attribute<'vec2'>('span', 'vec2');

/** The metres to which each level of a model is drawn. */
/** Metres to where each of a model's shapes gives way to the next; nearer on a phone. */
const reaches = (model: Model): number[] => (HANDHELD ? reached(model).map(m => m * 0.45) : reached(model));
function reached({ name, height, levels, look }: Model): number[] {
  if (name.startsWith('hedge')) return [24, 90, 520];
  if (name.startsWith('trunk')) return [130];
  if (look === 'stone' || look === 'wood') return [Math.min(Math.max(height * 160, 55), 300)];
  const near = Math.max(12 + height * 8, 18), end = Math.min(Math.max(height * 115, 48), 400);
  return levels.length === 2 ? [near, end] : [near, near * 3, Math.max(end, near * 3.6)];
}

class Batch {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry>;
  private buffer!: THREE.InstancedInterleavedBuffer; private used = 0;
  constructor(shape: THREE.BufferGeometry, material: THREE.Material) {
    const g = new THREE.InstancedBufferGeometry(); g.setIndex(shape.index);
    for (const key in shape.attributes) g.setAttribute(key, shape.getAttribute(key));
    this.mesh = new THREE.Mesh(g, material); this.mesh.frustumCulled = false; this.mesh.visible = false; this.room(64);
  }
  private room(plants: number): void {
    const old = this.buffer?.array as Float32Array | undefined, g = this.mesh.geometry; this.buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(plants * FLOATS), FLOATS);
    if (old) this.buffer.array.set(old);
    g.setAttribute('place', new THREE.InterleavedBufferAttribute(this.buffer, 4, 0)); g.setAttribute('kind', new THREE.InterleavedBufferAttribute(this.buffer, 4, 4)); g.setAttribute('span', new THREE.InterleavedBufferAttribute(this.buffer, 2, 8));
  }
  put(from: Float32Array, at: number, near: number, far: number): void {
    if (this.used + FLOATS > this.buffer.array.length) this.room(this.buffer.array.length / FLOATS * 2);
    const to = this.buffer.array, k = this.used;
    for (let c = 0; c < 8; c++) to[k + c] = from[at + c]!;
    to[k + 8] = near; to[k + 9] = far; this.used += FLOATS;
  }
  finish(): void {
    const { used, mesh, buffer } = this;
    mesh.visible = used > 0; mesh.geometry.instanceCount = used / FLOATS; this.used = 0;
    if (used) { buffer.clearUpdateRanges(); buffer.addUpdateRange(0, used); buffer.needsUpdate = true; }
  }
}

/** Noise from -1 to 1 over the ground, `cell` metres a step: level about each corner, with a slope `ramp` steps to either side between them. */
function steps(at: V2, cell: number, ramp = 0.5): F {
  const p = at.div(cell), c = floor(p), f = smoothstep(0.5 - ramp, 0.5 + ramp, p.sub(c));
  const one = (x: number, z: number) => {
    const h = uint(c.x.add(x).toInt()).mul(uint(374761393)).add(uint(c.y.add(z).toInt()).mul(uint(668265263))), k = h.bitXor(h.shiftRight(uint(13))).mul(uint(1274126177));
    return float(k.bitXor(k.shiftRight(uint(16))).bitAnd(uint(16777215))).div(16777216);
  };
  return mix(mix(one(0, 0), one(1, 0), f.x), mix(one(0, 1), one(1, 1), f.x), f.y).mul(2).sub(1) as F;
}
/** How far inside a free end a hedge starts to round off, and how far the dark core stays inside the leaves there, metres. */
const ROUND = 0.49, INSET = 0.06;
/** One corner of a hedge, standing as clipped hedges do: no two plants alike, each stretch cut to its own height, and the sides turned in to meet at a free end.
 *  The last numbers of the corner's normal and colour say where its leaf is anchored; of `kind.z`, 2 a free start and 4 a free end. */
function clipped(): { at: V3; normal: V3; light: F } {
  const marked = attribute<'vec4'>('normal', 'vec4'), core = marked.w.greaterThan(0.27), n = marked.xyz;
  const ax = marked.w.sub(select(core, float(0.5), float(0))).mul(4), az = attribute<'vec4'>('colour', 'vec4').w.sub(0.5).mul(2);
  const way = select(ax.lessThan(0), float(-1), float(1)), hand = select(az.lessThan(0), float(-1), float(1)), inside = float(0.5).sub(abs(ax));
  const free = select(ax.lessThan(0), mod(kind.z, 4).greaterThan(1.5), kind.z.greaterThan(3.5)).and(inside.lessThan(ROUND));
  const angle = float(1).sub(inside.div(ROUND)).min(1.1).mul(Math.PI / 2), c = cos(angle), s = sin(angle), size = pow(pow(abs(c), 3).add(pow(s, 3)), 1 / 3);
  // A leaf turns as a whole about its anchor, drawn out along the longer way round.
  const ahead = positionLocal.x.sub(ax).mul(way).mul(mix(1, 1.4, s)), out = positionLocal.z.sub(az).mul(hand);
  const along = way.mul(float(0.5 - ROUND).add(s.div(size).mul(float(ROUND).sub(select(core, float(INSET), float(0))))).add(out.mul(s)).add(ahead.mul(c)));
  const across = hand.mul(abs(az).mul(c.div(size)).add(out.mul(c)).sub(ahead.mul(s))), side = n.z.mul(hand), on = n.x.mul(way);
  const at = select(free, vec3(along, positionLocal.y.mul(mix(0.9, 1, c.max(0))), across), positionLocal);
  const normal = select(free, vec3(way.mul(side.mul(s).add(on.mul(c))), n.y, hand.mul(side.mul(c).sub(on.mul(s)))), n);
  const xz = place.xz.add(turnBy(vec3(at.x, 0, 0) as V3, place.w).xz) as V2, swell = steps(xz.add(17.3) as V2, 2.7), bulge = steps(xz.sub(41.9) as V2, 0.9), cut = steps(xz.add(211.7) as V2, 21, 0.14);
  const high = cut.mul(float(1.5).sub(cut.mul(cut).mul(0.5))).mul(0.32).add(steps(xz.add(83.1) as V2, 3.4).mul(0.05)).add(bulge.mul(0.035)).add(1.12), wide = swell.mul(0.07).add(bulge.mul(0.05)).add(1);
  return { at: at.mul(vec3(1, high, wide)) as V3, normal: normal as V3, light: swell.mul(0.07).add(1) as F };
}

function material(world: World, relief: THREE.Texture, look: Look, map: THREE.Texture, forShadow: boolean): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ side: look === 'leaves' || look === 'hedge' ? THREE.DoubleSide : THREE.FrontSide }), leafy = look === 'leaves' || look === 'hedge', long = kind.z.min(1), form = look === 'hedge' ? clipped() : undefined;
  const local = turnBy((form?.at ?? positionLocal).mul(vec3(kind.x, kind.y, kind.x)) as V3, place.w), wave = sin(place.x.mul(0.94).add(place.z.mul(0.43)).sub(time.mul(2.5)));
  const bend = look === 'leaves' && !forShadow ? wave.mul(local.y.max(0)).mul(float(0.022).sub(long.mul(0.018))) : float(0);
  // What is long lies along the ground.
  const level = (xz: V2) => texture(relief, gridUv(world, xz)).level(float(0)).r, foot = place.xyz.add(vec3(local.x, 0, local.z));
  const stood = foot.add(vec3(bend.mul(blows.x), local.y.add(level(foot.xz as V2).sub(level(place.xz as V2)).mul(long)), bend.mul(blows.y)));
  // A clipped hedge gives a hand's width, a leafy shrub more towards its top.
  const world3 = leafy && !forShadow ? pushed(stood as V3, local.y.max(0).mul(look === 'hedge' ? 0.06 : 0.35) as F) : stood;
  m.positionNode = world3;
  // The last number of a corner's colour: leaf, or the wood of a shrub.
  const colour = varying(attribute<'vec4'>('colour', 'vec4')), leaf = texture(map, uv());
  if (leafy) { m.opacityNode = form ? leaf.a : mix(1, leaf.a, colour.a); m.alphaTest = forShadow ? 0.3 : 0.38; }
  if (forShadow) { m.colorNode = vec3(1); return m; }
  const off = varying(place.xyz.distance(eye)), noise = interleavedGradientNoise(screenCoordinate.xy), from = varying(span.x), until = varying(span.y);
  m.maskNode = noise.greaterThanEqual(smoothstep(until.mul(1 - BAND), until, off)).and(noise.lessThan(smoothstep(from.mul(1 - BAND), from.max(0.01), off)));
  const at = varying(world3) as V3, normal = varying(turnBy(form?.normal ?? attribute<'vec4'>('normal', 'vec4').xyz as V3, place.w)) as V3, tinted = varying(tint().mul(form?.light ?? 1)), own = varying(kind.y);
  // The foot of a plant is darker: its own leaves and the grass hide the sky there.
  const height = varying(local.y);
  const sun = leafy ? sunlight(at, 5.6, 0.3) : sunlight(at, 5, 0.08);
  if (leafy) {
    m.alphaToCoverage = !HANDHELD;
    const albedo = (form ? leaf.rgb.mul(colour.rgb).mul(2) : mix(colour.rgb.mul(2), leaf.rgb.mul(colour.rgb).mul(2), colour.a)).mul(tinted) as V3, shade = smoothstep(-0.1, 0.7, height).mul(0.5).add(0.5) as F;
    m.colorNode = hazed(crown(greyed(albedo, float(0.8) as F), normalize(normal.add(vec3(0, 0.45, 0))) as V3, sun, shade), at);
    return m;
  }
  const n = normalize(normal) as V3, contact = smoothstep(-0.06, 0.28, height.div(own.max(0.4))).mul(0.6).add(0.4) as F;
  let skin = leaf.rgb as V3;
  if (look === 'stone') {
    // The grain is laid on in metres from three sides.
    const q = varying(positionLocal.mul(vec3(kind.x, kind.y, kind.x)).mul(1.7)), w = varying(attribute<'vec4'>('normal', 'vec4').xyz.pow(2));
    skin = texture(map, q.xz).rgb.mul(w.y).add(texture(map, q.zy).rgb.mul(w.x)).add(texture(map, q.xy).rgb.mul(w.z)).div(w.x.add(w.y).add(w.z)) as V3;
  }
  m.colorNode = hazed(lit(wetted(greyed(skin.mul(colour.rgb).mul(2).mul(tinted) as V3, float(look === 'stone' ? 0.6 : 0.85) as F), n.y as F, 0.8), n, sun, contact), at);
  return m;
}

export interface Low { group: THREE.Group; casters: Casters; follow(at: THREE.Vector3): void;
  /** Stands the low plants of an area on the ground, but for those in the way; true if what casts a shadow came or went. */
  settle(stands: Stands, area: readonly [number, number, number, number], ground: (x: number, z: number) => number, blocked: (x: number, z: number, model: number) => boolean): boolean }

export async function makeLow(world: World, relief: THREE.Texture): Promise<Low> {
  const pictures = new THREE.TextureLoader(), load = async (path: string) => {
    const map = await (path.startsWith('/floor/') ? unpack(path) : pictures.loadAsync(path)); map.flipY = false; map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 4; return map;
  };
  const [models, corners, leaves, stone, wood] = await Promise.all([fetch('/low/plants.json').then(a => a.json() as Promise<Model[]>), fetch('/low/plants.bin').then(a => a.arrayBuffer()), load(pictureAt('/low/leaves.webp')), load('/floor/granite.webp'), load('/floor/ground.webp')]);
  const maps = { leaves, hedge: leaves, stone, wood }, made = new Map<string, THREE.Material>(), group = new THREE.Group(), casters = { simple: new THREE.Group(), full: new THREE.Group(), light: new THREE.Group() };
  const skin = (look: Look, forShadow: boolean) => { const key = `${look}${forShadow}`; let m = made.get(key); if (!m) made.set(key, m = material(world, relief, look, maps[look], forShadow)); return m; };
  const drawn = models.map(model => {
    const shapes = model.levels.map(({ at, corners: many, triangles }) => {
      const g = new THREE.BufferGeometry(), all = new THREE.InterleavedBuffer(new Float32Array(corners, at, many * CORNER / 4), CORNER / 4), bytes = at + 20;
      g.setAttribute('position', new THREE.InterleavedBufferAttribute(all, 3, 0)); g.setAttribute('uv', new THREE.InterleavedBufferAttribute(all, 2, 3));
      const turned = new Int8Array(many * 4), tinted = new Uint8Array(many * 4), signed = new Int8Array(corners), plain = new Uint8Array(corners);
      for (let k = 0; k < many; k++) for (let c = 0; c < 4; c++) { turned[k * 4 + c] = signed[bytes + k * CORNER + c]!; tinted[k * 4 + c] = plain[bytes + k * CORNER + 4 + c]!; }
      g.setAttribute('normal', new THREE.BufferAttribute(turned, 4, true)); g.setAttribute('colour', new THREE.BufferAttribute(tinted, 4, true)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(corners, at + many * CORNER, triangles * 3), 1));
      return g;
    });
    const levels = shapes.map(g => new Batch(g, skin(model.look, false))), shadow = model.height > 0.85 ? new Batch(shapes[shapes.length - 1]!, skin(model.look, true)) : undefined;
    for (const b of levels) { b.mesh.layers.set(SMALL); group.add(b.mesh); }
    if (shadow) casters.simple.add(shadow.mesh);
    const thrown = [0, Math.min(1, shapes.length - 1)].map(l => new Batch(shapes[l]!, skin(model.look, true))); casters.full.add(thrown[0]!.mesh); casters.light.add(thrown[1]!.mesh);
    return { levels, shadow, thrown, high: model.height, reach: reaches(model), hedge: model.look === 'hedge', long: model.name.startsWith('trunk') ? 1 : 0, sunk: model.look === 'leaves' || model.look === 'hedge' ? 0.03 : 0.05 };
  });
  const longest = Math.max(...drawn.map(d => d.reach[d.reach.length - 1]!));

  /** The low plants of each square: eight floats as in leaf.ts, and which model each one is. */
  const squares = new Map<number, { x: number; z: number; t: Float32Array; of: Uint8Array }>(), last = new THREE.Vector3(Infinity, 0, 0);
  let moved = false;
  const follow = (at: THREE.Vector3) => {
    if (moved) {
      moved = false;
      for (const { t, of } of squares.values()) for (let k = 0; k < of.length; k++) if (t[k * 8 + 4]) drawn[of[k]!]!.shadow?.put(t, k * 8, 0, 0);
      for (const { shadow } of drawn) shadow?.finish();
    }
    if (at.distanceToSquared(last) < 1) return;
    last.copy(at);
    for (const { x, z, t, of } of squares.values()) {
      if (Math.hypot(Math.max(x - at.x, at.x - x - SQUARE, 0), Math.max(z - at.z, at.z - z - SQUARE, 0)) > longest) continue;
      for (let k = 0; k < of.length; k++) {
        const i = k * 8, size = t[i + 4]!;
        if (!size) continue;
        const { levels, reach } = drawn[of[k]!]!, dx = t[i]! - at.x, dy = t[i + 1]! - at.y, dz = t[i + 2]! - at.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        // Two metres either way: the lists are made again only once the eye has gone one.
        for (let l = 0, from = 0; l < levels.length; l++) { const until = reach[l]!; if (d < until + 2 && d > from * (1 - BAND) - 2) levels[l]!.put(t, i, from, until); from = until; }
      }
    }
    for (const { levels } of drawn) for (const b of levels) b.finish();
  };
  const settle: Low['settle'] = (stands, area, ground, blocked) => {
    let turned = false, any = false;
    // A hedge's end is free or not by what stands in the next square.
    for (const key of squaresIn(area)) {
      const stand = stands.get(key), before = squares.get(key), rows: number[] = [], of: number[] = [];
      if (stand) for (let at = 0; at < stand.length; at += NUMBERS) {
        if (sortOf(stand[at + 5]! & 63) === 'tree') continue;
        const p = read(key, stand, at), model = p.model - TREES.length, { long, hedge, sunk } = drawn[model]!, [start, end] = hedge ? freeEnds(stands, p) : [false, false], there = blocked(p.x, p.z, p.model) ? 0 : 1;
        rows.push(p.x, ground(p.x, p.z) - sunk, p.z, p.yaw, p.width * there, p.height * there, hedge ? 1 + (start ? 2 : 0) + (end ? 4 : 0) : long, p.tint); of.push(model);
      }
      if (!rows.length && !before) continue;
      any = true;
      const casts = (list: ArrayLike<number>, t: ArrayLike<number>) => { let n = 0; for (let k = 0; k < list.length; k++) if (drawn[list[k]!]!.shadow && t[k * 8 + 4]) n += t[k * 8]! + t[k * 8 + 2]! * 3; return n; };
      if (casts(before?.of ?? [], before?.t ?? []) !== casts(of, rows)) turned = true;
      if (rows.length) { const x = Math.floor(rows[0]! / SQUARE) * SQUARE, z = Math.floor(rows[2]! / SQUARE) * SQUARE; squares.set(key, { x, z, t: Float32Array.from(rows), of: Uint8Array.from(of) }); } else squares.delete(key);
    }
    if (!any) return false;
    last.x = Infinity; moved = true;
    return turned;
  };
  const cast: Casters['cast'] = (into, light) => {
    for (const { x, z, t, of } of squares.values()) {
      if (!of.length || !into(x + SQUARE / 2, t[1]!, z + SQUARE / 2, SQUARE)) continue;
      for (let k = 0; k < of.length; k++) { const i = k * 8, { thrown, high } = drawn[of[k]!]!; if (t[i + 4] && into(t[i]!, t[i + 1]! + high / 2, t[i + 2]!, 3 * t[i + 4]!)) thrown[Number(light)]!.put(t, i, 0, 0); }
    }
    for (const { thrown } of drawn) thrown[Number(light)]!.finish();
  };
  const near = nearby(576, settle, follow, 2);
  return { group, casters: { ...casters, cast }, settle: near.settle, follow: at => {
    group.visible = casters.simple.visible = at.y < world.header.high + longest;
    if (group.visible) near.follow(at);
  } };
}
