// SPDX-License-Identifier: GPL-3.0-or-later
/** Draws the buildings: every model file is one batch, with lighter models farther off. */
import * as THREE from 'three/webgpu';
import { picture as fetched } from './pictures';
import { file as bytes } from '../files.ts';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { attribute, cameraPosition, cos, cross, dFdx, dFdy, dot, float, interleavedGradientNoise, max, mix, normalize, positionLocal, positionWorld, pow, screenCoordinate, sin, smoothstep, step, texture, uniform, uv, varying, vec3, vec4 } from 'three/tsl';
import { shared } from './shared.ts';
import { MODELS, THINGS, toWorld, type Building, type Model } from '../buildings/site.ts';
import list from '../../made/catalogue.json' with { type: 'json' };
import { lens } from './lamps';
import { damp, glossy, hazed, mirrors, sunlight, toSun, type F, type V3 } from './light';
import type { Casters } from './shadows';

/** The share of its distance over which a model gives way to the next. */
const BAND = 0.08;
interface Look { colour: number[]; rough: number; metal?: number; albedo?: string; orm?: string; normal?: string; windows?: string; lens?: boolean; lamp?: boolean; clear?: number; thin?: boolean; /** Less than so much of the picture is open. */ cut?: number; /** Leaves, whose shadow is open where they are. */ leaf?: boolean }
/** Of a place: x, y, z and turn, then how much it rises along its x, and how much longer it is that way; below nought, how much larger it is every way. */
const WIDE = 6;
type Rooms = THREE.InstancedInterleavedBuffer;
const rooms = (n: number): Rooms => new THREE.InstancedInterleavedBuffer(new Float32Array(n * WIDE), WIDE);
const lay = (g: THREE.BufferGeometry, places: Rooms) => { g.setAttribute('place', new THREE.InterleavedBufferAttribute(places, 4, 0)); g.setAttribute('lean', new THREE.InterleavedBufferAttribute(places, 2, 4)); };
/** One that need not stand straight; where buildings are cut, `rise` is the height in the world up to which it is seen. */
export interface Leaning extends Building { readonly rise: number; readonly stretch: number }
/** Which of the shadow scenes a model stands in, from its finest shape on. */
const SORTS = ['full', 'light', 'simple'] as const; type Sort = typeof SORTS[number];
interface Batch { /** `WIDE` numbers each. */ places: Float32Array; from: number; to: number; buffer: Rooms; geometries: THREE.InstancedBufferGeometry[]; 
  /** What throws its shadows, at every place it stands (`all`) or at those a shadow window needs (`some`). */
  shades: Partial<Record<Sort, THREE.InstancedBufferGeometry[]>>; all: Rooms; some: Rooms; reach: number }
type Move = (v: V3, piece: F, turnOnly: boolean) => V3;
export interface BuildingsView {
  group: THREE.Group; casters: Casters; follow(at: THREE.Vector3, margin?: number): void; show(all: readonly Building[]): void;
  /** Fetches what a kind of building is drawn with, so that it is there when it is wanted. */
  fetch(type: string, look?: number): Promise<void>;
  /** A model whose pieces move, in one mesh: `move` gets each of its places with the number of its piece in `names`, -1 for the others, and turns them only when they are directions. Its kind has to be there. */
  pieces(file: string, names: readonly string[], move: Move): Promise<THREE.Mesh>;
  /** Stands such a mesh where a building is. */ put(mesh: THREE.Mesh, at: Pick<Building, 'x' | 'z' | 'yaw' | 'level'>): void;
  /** Leaves every model of one file undrawn, or none. */ veil(file: string | undefined): void;
  /** Once all that was fetched so far is there. */ settled(): Promise<unknown>;
}

/** Stands for a kind there is no model of. */
const PLAIN = 'plain', plain: Model = { name: '', wide: 10, deep: 10, top: 6, parts: [{ at: [0, 0, 0], turn: 0, lods: [{ file: PLAIN, to: 0 }] }], paved: [], bays: [], doors: [], gates: [] };
export const modelOf = (type: string): Model => MODELS[type] ?? THINGS[type] ?? plain;

const eye = shared(new THREE.Vector3()), place = attribute<'vec4'>('place', 'vec4'), lean = attribute<'vec2'>('lean', 'vec2');
const turned = (v: V3): V3 => { const c = cos(place.w), s = sin(place.w); return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s))) as V3; };
/** Whether a place is under the height at which a building is cut. */
const under = () => step(positionWorld.y, varying(lean.x)) as F;
const stood = (cut = false, move?: Move): V3 => { const p = (move ? move(positionLocal as V3, attribute<'float'>('piece', 'float') as F, false) : positionLocal) as V3; if (cut) return place.xyz.add(turned(p)) as V3; return place.xyz.add(turned(vec3(p.x.mul(lean.y.abs()), p.y.mul(max(lean.y.negate(), step(0, lean.y))).add(p.x.mul(lean.x)), p.z.mul(max(lean.y.negate(), step(0, lean.y)))) as V3)) as V3; };

/** Gets a mesh or a picture ready to be drawn, so that nothing waits for it when it is first seen. */
export interface Warm { mesh(o: THREE.Mesh): Promise<unknown>; picture(t: THREE.Texture): void; /** Nobody looks yet, so nothing has to wait for a frame. */ hurry(): boolean }
const frame = () => new Promise(requestAnimationFrame);

// Preview, construction and finished buildings use the same shapes and paint.
const shapes = new Map<string, Promise<{ g: THREE.BufferGeometry; id: string }[]>>();
const pictures = new Map<string, THREE.Texture>(), coming = new Map<string, Promise<void>>();

/** `cut`: they are seen only up to a height (`Leaning`). */
export function makeBuildings(changed: () => void, warm: Warm, cut = false): BuildingsView {
  const group = new THREE.Group(), casters = { simple: new THREE.Group(), full: new THREE.Group(), light: new THREE.Group() }, batches = new Map<string, Batch>(), looks = new Map<string, THREE.Material>();
  const files = new GLTFLoader(), wanted = new Map<string, Promise<void>>(), ready = new Set<string>();
  let moved = false, veiled: string | undefined, standing: readonly Building[] = []; const last = new THREE.Vector3(Infinity, 0, 0);
  /** What gets ready does so one piece a frame. */
  let line: Promise<unknown> = Promise.resolve();
  const inTurn = (what: () => unknown): Promise<unknown> => {
    const job = line.then(() => warm.hurry() ? undefined : frame()).then(what);
    line = job.catch(e => console.error(e)); return job;
  };
  const picture = (name: string, colour: boolean): Promise<void> => {
    let job = coming.get(name);
    if (!job) coming.set(name, job = load(name, colour).catch((e: unknown) => { coming.delete(name); throw e; }));
    return job;
  };
  const load = async (name: string, colour: boolean) => {
    // Keep fine colour and lit windows. The wall relief and gloss need less detail.
    const t = await fetched(`/buildings/${name}`, colour ? Infinity : 512); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    pictures.set(name, t); await inTurn(() => { warm.picture(t); });
  };

  const look = (id: string, tinted: boolean, from: number, to: number, move?: Move): THREE.Material => {
    const key = `${id},${tinted},${from},${to}`, had = move ? undefined : looks.get(key); if (had) return had;
    const l = (list.materials as Look[])[Number(id)]!, map = (name: string | undefined) => name && texture(pictures.get(name)!, uv());
    const m = new THREE.MeshBasicNodeMaterial({ side: l.thin ? THREE.DoubleSide : THREE.FrontSide }), at = positionWorld, view = normalize(cameraPosition.sub(at)) as V3;
    // Numbers go in as values, not as text of the shader: then all looks of a sort share one shader, and only the first has to be compiled.
    const given = (v: number) => uniform(v) as unknown as F, ends = given(to), starts = given(from);
    m.positionNode = stood(cut, move); if (cut) { m.opacityNode = under(); m.alphaTest = 0.5; }
    if (from || to) {
      const off = varying(place.xyz.distance(eye)), noise = interleavedGradientNoise(screenCoordinate.xy); let keep = float(1) as F;
      if (to) keep = keep.mul(step(smoothstep(ends.mul(1 - BAND), ends, off), noise)) as F;
      if (from) keep = keep.mul(step(noise, smoothstep(starts.mul(1 - BAND), starts, off))) as F;
      m.opacityNode = keep.mul((m.opacityNode ?? float(1)) as F); m.alphaTest = 0.5;
    }
    const flat = normalize(varying(turned(move ? move(attribute<'vec3'>('normal', 'vec3') as V3, attribute<'float'>('piece', 'float') as F, true) : attribute<'vec3'>('normal', 'vec3') as V3))) as V3, facing = l.thin ? flat.mul(mix(-1, 1, step(0, dot(flat, view)))) as V3 : flat;
    const bump = map(l.normal); let normal = facing;
    if (bump) {
      // The picture's right and down, from how the wall and the picture run over the screen.
      const px = dFdx(at), py = dFdy(at), st = uv(), a = dFdx(st), b = dFdy(st), p = cross(py, facing), q = cross(facing, px);
      const t = p.mul(a.x).add(q.mul(b.x)), u = p.mul(a.y).add(q.mul(b.y)), size = pow(max(max(dot(t, t), dot(u, u)), 1e-12), -0.5), n = bump.xyz.mul(2).sub(1);
      normal = normalize(t.mul(size).mul(n.x).sub(u.mul(size).mul(n.y)).add(facing.mul(n.z))) as V3;
    }
    const albedo = map(l.albedo), orm = map(l.orm), own = vec3(uniform(new THREE.Vector3(...(l.colour as [number, number, number]))));
    let colour = (albedo ? albedo.rgb.mul(own) : own) as V3; if (tinted) colour = colour.mul(varying(attribute<'vec4'>('color', 'vec4').rgb)) as V3;
    // Wire: far off, where its holes are finer than a pixel, as many pixels show it as it covers.
    if (l.cut && albedo) { const far = smoothstep(12, 45, varying(place.xyz.distance(eye))); m.opacityNode = step(mix(given(l.cut), interleavedGradientNoise(screenCoordinate.xy).max(0.02), far), albedo.a).mul((m.opacityNode ?? float(1)) as F); m.alphaTest = 0.5; }
    const shade = (orm ? orm.r : float(1)) as F, rough = (orm ? orm.g.mul(given(l.rough)) : given(l.rough)) as F, metal = (orm ? orm.b.mul(given(l.metal ?? 0)) : given(l.metal ?? 0)) as F;
    const dusk = smoothstep(0.10, 0.0, toSun.y);
    const wettest = damp(normal.y as F, float(1).sub(metal).mul(rough) as F);
    let seen = glossy(colour.mul(float(1).sub(wettest.mul(0.45))) as V3, normal, view, mix(rough, rough.min(0.35), damp(normal.y as F)) as F, metal, sunlight(at, 1.4, 0.12), shade);
    const windows = map(l.windows); if (windows) seen = seen.add(windows.rgb.mul(l.lens ? vec3(lens.mul(4)) : vec3(1.0, 0.76, 0.52).mul(dusk).mul(1.3))) as V3;
    if (l.lamp) seen = seen.add(own.mul(mix(float(0.5), 2.2, dusk))) as V3;
    m.colorNode = hazed(seen);
    if (l.clear) { m.transparent = true; m.depthWrite = false; m.opacityNode = max(given(1 - l.clear), mirrors(colour, normal, view, rough, metal).g).mul((m.opacityNode ?? float(1)) as F); m.alphaTest = 0.02; }
    if (!move) looks.set(key, m); return m;
  };
  const caster = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }); caster.positionNode = stood(cut); caster.colorNode = vec4(1); if (cut) { caster.opacityNode = under(); caster.alphaTest = 0.5; }
  const leafy = new Map<string, THREE.Material>(), casterOf = (l: Look) => {
    if (!l.leaf || !l.albedo) return caster; let m = leafy.get(l.albedo);
    if (!m) { const own = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }); own.positionNode = stood(cut); own.colorNode = vec4(1); const open = step(l.cut!, texture(pictures.get(l.albedo)!, uv()).a) as F; own.opacityNode = cut ? open.mul(under()) : open; own.alphaTest = 0.5; leafy.set(l.albedo, m = own); }
    return m;
  };

  const shapeOf = (file: string) => {
    let coming = shapes.get(file);
    if (file === PLAIN) return coming ?? Promise.resolve([{ g: new THREE.BoxGeometry(plain.wide, plain.top, plain.deep).translate(0, plain.top / 2, 0) as THREE.BufferGeometry, id: String((list.materials as Look[]).findIndex(l => !l.albedo && !l.clear && !l.lamp && !l.metal && !l.thin)) }]);
    if (!coming) shapes.set(file, coming = bytes(`/buildings/${file}`).then(b => files.parseAsync(b, '')).then(({ scene }) => {
      const parts: { g: THREE.BufferGeometry; id: string }[] = []; scene.updateMatrixWorld(true);
      scene.traverse(o => { if (o instanceof THREE.Mesh) parts.push({ g: (o.geometry as THREE.BufferGeometry).applyMatrix4(o.matrixWorld), id: (o.material as THREE.Material).name }); });
      return parts;
    }).catch((e: unknown) => { shapes.delete(file); throw e; }));
    return coming;
  };
  const batch = async (key: string, file: string, from: number, to: number, casts: readonly Sort[], swap: Record<string, number>) => {
    const parts = (await shapeOf(file)).map(({ g, id }) => ({ g, id: String(swap[id] ?? id) }));
    const about = parts.map(p => (list.materials as Look[])[Number(p.id)]!);
    await Promise.all(about.flatMap(l => [[l.albedo, true], [l.orm, false], [l.normal, false], [l.windows, true]] as const).map(([name, colour]) => name && picture(name, colour)));
    const none = () => rooms(4), b: Batch = { places: new Float32Array(0), from, to, buffer: none(), all: none(), geometries: [], shades: {}, some: none(), reach: Math.max(...parts.map(({ g }) => { g.computeBoundingSphere(); const s = g.boundingSphere!; return s.center.length() + s.radius; })) };
    const make = (g: THREE.BufferGeometry, keys: readonly string[]) => { const copy = new THREE.InstancedBufferGeometry(); copy.setIndex(g.index); for (const k of keys) if (g.hasAttribute(k)) copy.setAttribute(k, g.getAttribute(k)); return copy; };
    parts.forEach(({ g, id }, i) => {
      const own = make(g, ['position', 'normal', 'uv', 'color']), mesh = new THREE.Mesh(own, look(id, g.hasAttribute('color'), from, to)); mesh.frustumCulled = false; mesh.visible = false; if (about[i]!.clear) mesh.renderOrder = 5;
      b.geometries.push(own); group.add(mesh); own.userData.mesh = mesh;
      if (!about[i]!.clear && (!about[i]!.cut || about[i]!.leaf)) for (const sort of casts) { const dark = make(g, about[i]!.leaf ? ['position', 'uv'] : ['position']), shape = new THREE.Mesh(dark, casterOf(about[i]!)); shape.frustumCulled = false; shape.visible = false; (b.shades[sort] ??= []).push(dark); casters[sort].add(shape); dark.userData.mesh = shape; }
    });
    for (const g of b.geometries) lay(g, b.buffer); for (const sort of SORTS) for (const g of b.shades[sort] ?? []) lay(g, sort === 'simple' ? b.all : b.some);
    for (const g of b.geometries) await inTurn(async () => { const mesh = g.userData.mesh as THREE.Mesh; count(g, 1); try { await warm.mesh(mesh); } finally { count(g, 0); } });
    batches.set(key, b);
  };
  const making = new Map<string, Promise<void>>();
  const dress = (type: string, look: number) => `${type},${look}`;
  const fetch = (type: string, look = 0): Promise<void> => {
    const kind = dress(type, look), swap = modelOf(type).looks?.[look] ?? {}; let coming = wanted.get(kind);
    if (!coming) wanted.set(kind, coming = (async () => {
      const jobs: Promise<void>[] = [];
      for (const { lods } of modelOf(type).parts) lods.forEach(({ file, to }, i) => { const key = `${file},${look}`; let job = making.get(key); if (!job) making.set(key, job = batch(key, file, lods[i - 1]?.to ?? 0, to, SORTS.filter((_, k) => i === Math.min(k, lods.length - 1)), swap).catch((e: unknown) => { making.delete(key); throw e; })); jobs.push(job); });
      await Promise.all(jobs); ready.add(kind); moved = true;
    })().catch((e: unknown) => { wanted.delete(kind); throw e; }));
    return coming;
  };

  const count = (g: THREE.InstancedBufferGeometry, n: number) => { g.instanceCount = n; (g.userData.mesh as THREE.Mesh).visible = n > 0; };
  /** The places of one model, and how many there will be. */
  interface Lot { places: Float32Array; n: number; many: number }
  interface Part { at: readonly number[]; turn: number; lots: Lot[] }
  // Several models may finish together. Lay out the city once before its next picture.
  const stand = () => {
    if (!moved) return;
    moved = false;
    // What a kind of building is made of is worked out once, not for every house of a town.
    const at = new Map<string, Lot>(), kinds = new Map<string, Part[]>(), here: Building[] = [], made: Part[][] = [];
    for (const b of standing) {
      const kind = dress(b.type, b.look); let parts = kinds.get(kind);
      if (!parts) { if (!ready.has(kind)) continue; kinds.set(kind, parts = modelOf(b.type).parts.map(({ at: from, turn, lods }) => ({ at: from, turn, lots: lods.map(({ file }) => { const key = `${file},${b.look}`; let lot = at.get(key); if (!lot) at.set(key, lot = { places: new Float32Array(0), n: 0, many: 0 }); return lot; }) }))); }
      here.push(b); made.push(parts); for (const { lots } of parts) for (const lot of lots) lot.many++;
    }
    for (const lot of at.values()) lot.places = new Float32Array(lot.many * WIDE);
    here.forEach((b, i) => {
      const { rise = 0, stretch = 1 } = b as Partial<Leaning>;
      for (const { at: [x, y, z], turn, lots } of made[i]!) {
        const [wx, wz] = toWorld(b, x!, z!);
        for (const l of lots) { const p = l.places; let k = l.n; p[k++] = wx; p[k++] = b.level + y!; p[k++] = wz; p[k++] = b.yaw + turn; p[k++] = rise; p[k++] = stretch; l.n = k; }
      }
    });
    for (const [file, b] of batches) {
      b.places = at.get(file)?.places ?? new Float32Array(0); const n = b.places.length / WIDE;
      if (b.buffer.count < n) {
        b.buffer = rooms(n * 2); b.all = rooms(n * 2); b.some = rooms(n * 2);
        for (const [list, own] of [[b.geometries, b.buffer], [b.shades.simple ?? [], b.all], [[...b.shades.full ?? [], ...b.shades.light ?? []], b.some]] as const) for (const g of list) { g.dispose(); lay(g, own); }
      }
      (b.all.array as Float32Array).set(b.places); b.all.needsUpdate = true; for (const g of b.shades.simple ?? []) count(g, n);
    }
    last.x = Infinity; changed();
  };
  const follow = (at: THREE.Vector3, margin = 1) => {
    stand(); eye.value.copy(at);
    if (at.distanceToSquared(last) < 0.25) return;
    last.copy(at); if (margin > 1) last.x = Infinity;
    for (const [file, { places, buffer, from, to, geometries }] of batches) {
      if (veiled && file.startsWith(veiled)) { for (const g of geometries) if (g.instanceCount) count(g, 0); continue; }
      const out = buffer.array as Float32Array, near = Math.max(0, from * (1 - BAND) - margin) ** 2, far = to ? (to + margin) ** 2 : Infinity; let n = 0;
      for (let i = 0; i < places.length; i += WIDE) {
        const d = (places[i]! - at.x) ** 2 + (places[i + 1]! - at.y) ** 2 + (places[i + 2]! - at.z) ** 2;
        if (d > far || d < near) continue;
        for (let k = 0; k < WIDE; k++) out[n * WIDE + k] = places[i + k]!; n++;
      }
      if (n) buffer.needsUpdate = true;
      for (const g of geometries) if (g.instanceCount !== n) count(g, n);
    }
  };
  const show = (all: readonly Building[]) => { standing = all; moved = true; for (const b of all) if (!ready.has(dress(b.type, b.look))) void fetch(b.type, b.look); };
  const cast: Casters['cast'] = (into, light) => {
    stand();
    for (const { places, some, shades, reach } of batches.values()) {
      const list = shades[light ? 'light' : 'full']; if (!list) continue;
      const out = some.array as Float32Array; let n = 0;
      for (let i = 0; i < places.length; i += WIDE) if (into(places[i]!, places[i + 1]!, places[i + 2]!, reach)) { for (let k = 0; k < WIDE; k++) out[n * WIDE + k] = places[i + k]!; n++; }
      if (n) some.needsUpdate = true;
      for (const g of list) count(g, n);
    }
  };
  const veil = (file: string | undefined) => { veiled = file; last.x = Infinity; };
  const pieces = async (file: string, names: readonly string[], move: Move) => {
    const { scene } = await files.parseAsync(await bytes(`/buildings/${file}`), ''), parts: THREE.BufferGeometry[] = []; let id = ''; scene.updateMatrixWorld(true);
    scene.traverse(o => { if (!(o instanceof THREE.Mesh)) return; const g = o.geometry as THREE.BufferGeometry, piece = names.indexOf(o.name); if (piece < 0) g.applyMatrix4(o.matrixWorld); g.setAttribute('piece', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(piece), 1)); parts.push(g); id = (o.material as THREE.Material).name; });
    const all = mergeGeometries(parts), g = new THREE.InstancedBufferGeometry(); g.setIndex(all.index); for (const k of Object.keys(all.attributes)) g.setAttribute(k, all.getAttribute(k)); lay(g, rooms(1)); g.instanceCount = 1;
    const mesh = new THREE.Mesh(g, look(id, false, 0, 0, move)); mesh.frustumCulled = false; await inTurn(() => warm.mesh(mesh)); return mesh;
  };
  const put: BuildingsView['put'] = ({ geometry }, { x, z, yaw, level }) => { const { data } = geometry.getAttribute('place') as THREE.InterleavedBufferAttribute, to = data.array as Float32Array; if (to[0] === x && to[2] === z && to[1] === level && to[3] === yaw) return; to[0] = x; to[1] = level; to[2] = z; to[3] = yaw; to[4] = 0; to[5] = 1; data.needsUpdate = true; };
  return { group, casters: { ...casters, cast }, follow, show, pieces, put, veil, fetch, settled: () => Promise.all(wanted.values()).then(stand) };
}
