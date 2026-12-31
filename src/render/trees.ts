// SPDX-License-Identifier: GPL-3.0-or-later
/** Forests: models near the eye, baked pictures beyond, each kind drawn as one batch. */
import * as THREE from 'three/webgpu';
import { picture as fetched, unpack } from './pictures';
import { file as bytes } from '../files.ts';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { abs, attribute, cameraPosition, clamp, cross, dot, exp, float, Fn, floor, fract, If, interleavedGradientNoise, max, mix, normalize, positionLocal, screenCoordinate, select, smoothstep, texture, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { shared, sharedArray } from './shared.ts';
import { areaOf, count, MOST, NUMBERS, read, sortOf, squaresIn, TREES, type Stand, type Stands } from '../world/plants.ts';
import { TREE_FLOATS } from '../world/world';
import { noiseTexture } from './noise';
import { crown, eye, greyed, kind, place, tint, turnBy } from './leaf';
import { pushed } from './downwash';
import { drenched, hazed, lit, sunlight, toSun, type F, type V2, type V3 } from './light';
import { canopy } from './canopy';
import { nearby } from './stands';
import type { Casters } from './shadows';
import { HANDHELD } from '../ui/handheld.ts';

/** Metres at which a tree swaps full model for light model, and light model for picture. A phone's graphics card has no time for as many leaves. */
const FULL_M = HANDHELD ? 8 : 45, LIGHT_M = HANDHELD ? 130 : 190, BAND = 0.12, LAST_BAND = 0.22;
/** From where to where the shade between crowns comes in: nearer, each tree shows its own. */
const DEEP_M = [148, 340] as const;
const FRAMES = 8;
/** Room past the most plants, for what one touch of a brush may add. */
const SPARE = 4096;
const LEAF_LIGHT: Record<string, number> = { pine: 0.74, spruce: 0.62, birch: 0.60, aspen: 0.54, alder: 0.54, rowan: 0.48, snag: 0.8 };
/** Share of their colour the leaves keep: birch and aspen are the livelier. */
const LEAF_COLOUR: Record<string, number> = { pine: 0.76, spruce: 0.78, birch: 0.84, aspen: 0.84, alder: 0.84, rowan: 0.78, snag: 1 };
const SPECIES = [...new Set(TREES.map(m => m.split('_')[0]!))];
/** Half the width of each form's crown, as a share of its picture. */
const CROWN_HALF = [0.13, 0.13, 0.26, 0.11, 0.12, 0.19, 0.20, 0.20, 0.26, 0.25, 0.22, 0.26, 0.36, 0.38, 0.26, 0.39, 0.32, 0.26, 0.07, 0.07, 0.07];
/** Pictures side by side in their sheet. */
const ACROSS = 4;
/** Where the ground is being worked: x, z and metres. Most trees there step aside, so that it can be seen. */
export const clearing = shared(new THREE.Vector3(1e6, 1e6, 1));
type Form = { centre: [number, number, number]; size: number };

const aside = () => fract(place.w.mul(57.3)).greaterThan(mix(0.14, 1, smoothstep(clearing.z.mul(0.92), clearing.z.mul(1.08), place.xz.distance(clearing.xy))));
const decode = (cell: V2): V3 => {
  const u = cell.add(0.5).div(FRAMES).mul(2).sub(1);
  const p = vec2(u.x.add(u.y), u.x.sub(u.y)).mul(0.5);
  return normalize(vec3(p.x, float(1).sub(abs(p.x)).sub(abs(p.y)), p.y)) as V3;
};

/** The picture trees. `towards` is the eye, or the sun for the shadow map. */
function pictureMaterial(forms: Form[], albedoMap: THREE.Texture, normalMap: THREE.Texture, forShadow: boolean): THREE.NodeMaterial {
  const box = sharedArray(forms.map(f => new THREE.Vector4(...f.centre, f.size)), 'vec4');
  // x: how light the leaves are, y: how much colour they keep, z: half the crown's width, w: how bright its sunlit side is far off.
  const leaf = sharedArray(forms.map((_, i) => { const s = SPECIES[Math.floor(i / 3)]!; return new THREE.Vector4(LEAF_LIGHT[s]!, LEAF_COLOUR[s]!, CROWN_HALF[i]!, i < 6 ? 1.4 : 1.7); }), 'vec4');
  const uv0 = varying(vec2(0), 'vUv0'), uv1 = varying(vec2(0), 'vUv1'), uv2 = varying(vec2(0), 'vUv2');
  const cells0 = varying(vec4(0), 'vCells0'), cells1 = varying(vec2(0), 'vCells1'), weights = varying(vec3(0), 'vWeights');
  const middle = varying(vec3(0), 'vMiddle'), tinted = varying(vec3(0), 'vTint');
  // One slot each: height up the form, share of the picture, form, bearing; and crowding, distance, metres up, place across the crown.
  const form4 = varying(vec4(0), 'vForm'), stand = varying(vec4(0), 'vStand'), rise = form4.x, swap = form4.y, model = form4.z, turned = form4.w;
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  m.positionNode = Fn(() => {
    const form = box.element(kind.z.toInt()) as unknown as THREE.Node<'vec4'>, scale = vec3(kind.x, kind.y, kind.x);
    const centre = place.xyz.add(turnBy(form.xyz.mul(scale) as V3, place.w));
    const view = turnBy((forShadow ? toSun : normalize(cameraPosition.sub(centre))) as V3, place.w.negate()).toVar();
    const d = vec3(view.x, max(view.y, 0), view.z);
    const a = d.div(abs(d.x).add(abs(d.y)).add(abs(d.z)));
    const f = vec2(a.x.add(a.z), a.x.sub(a.z)).mul(0.5).add(0.5).mul(FRAMES).sub(0.5);
    const base = floor(f), part = fract(f), lower = part.x.add(part.y).lessThan(1);
    const limit = (c: V2) => clamp(c, vec2(0), vec2(FRAMES - 1)) as V2;
    const c0 = limit(select(lower, base, base.add(1)) as V2).toVar();
    const c1 = limit(base.add(vec2(1, 0)) as V2).toVar(), c2 = limit(base.add(vec2(0, 1)) as V2).toVar();
    weights.assign(select(lower, vec3(float(1).sub(part.x).sub(part.y), part.x, part.y),
      vec3(part.x.add(part.y).sub(1), float(1).sub(part.y), float(1).sub(part.x))));
    const right = normalize(cross(vec3(0, 1, 0), view)).toVar(), up = cross(view, right).toVar();
    const offset = right.mul(positionLocal.x).add(up.mul(positionLocal.y)).toVar();
    const project = (cell: V2): V2 => {
      const dir = decode(cell), r = normalize(cross(vec3(0, 1, 0), dir));
      return vec2(dot(offset, r), dot(offset, cross(dir, r)).negate()).add(0.5) as V2;
    };
    uv0.assign(project(c0 as V2)); uv1.assign(project(c1 as V2)); uv2.assign(project(c2 as V2));
    cells0.assign(vec4(c0, c1)); cells1.assign(c2);
    tinted.assign(tint());
    const local = form.xyz.add(offset.mul(form.w));
    const crown = float(1).sub(smoothstep(lastCrown.mul(0.8), lastCrown, place.xyz.distance(eye)));
    const world = place.xyz.add(turnBy(local.mul(scale).mul(crown) as V3, place.w)).toVar();
    middle.assign(centre);
    const off = place.xyz.distance(eye), shown = smoothstep(LIGHT_M * (1 - LAST_BAND), LIGHT_M, off).toVar();
    form4.assign(vec4(local.y.div(form.y.mul(2)), shown, floor(kind.z), place.w));
    stand.assign(vec4(fract(kind.z).mul(2), smoothstep(...DEEP_M, off), local.y.mul(kind.y), positionLocal.x.div((leaf.element(kind.z.toInt()) as unknown as THREE.Node<'vec4'>).z)));
    if (!forShadow) If(shown.lessThanEqual(0).or(aside()), () => { world.assign(place.xyz); });
    return world;
  })();
  const down = Math.ceil(forms.length / ACROSS), which = floor(model.add(0.5));
  const at = (st: V2, cell: V2): V2 => {
    const inside = cell.add(clamp(st, vec2(0.02), vec2(0.98))).div(FRAMES);
    return vec2(inside.x.add(which.mod(ACROSS)).div(ACROSS), inside.y.add(floor(which.div(ACROSS))).div(down)) as V2;
  };
  const blend = (map: THREE.Texture) => texture(map, at(uv0 as V2, cells0.xy as V2)).mul(weights.x)
    .add(texture(map, at(uv1 as V2, cells0.zw as V2)).mul(weights.y)).add(texture(map, at(uv2 as V2, cells1 as V2)).mul(weights.z));
  const picture = blend(albedoMap);
  // A frame is 64 texels: finer clumps of leaves are cut and shaded by noise that stays on the crown.
  const clumps = texture(noiseTexture(), uv0.mul(1.7).add(turned)).b.mul(0.6).add(texture(noiseTexture(), uv0.mul(0.9).add(turned)).g.mul(0.4)).sub(0.5);
  const albedo = vec4(picture.rgb.mul(clumps.mul(1.1).add(1)), forShadow ? picture.a : picture.a.add(clumps.mul(0.55).mul(smoothstep(0.95, 0.5, picture.a))));
  m.opacityNode = albedo.a;
  // Without smoothed edges a leaf is there or not: half clear is the edge.
  m.alphaTest = forShadow ? 0.3 : HANDHELD ? 0.45 : 0.24;
  if (forShadow) { m.colorNode = vec3(1); return m; }
  m.alphaToCoverage = !HANDHELD;
  // The swap picks pixels by a mask: in the alpha it would thin the leaves' smoothed edges as well.
  m.maskNode = interleavedGradientNoise(screenCoordinate.xy).lessThan(swap);
  const flat = blend(normalMap).xyz.mul(2).sub(1), crowd = stand.x, deep = stand.y, tall = stand.z;
  // Far off the picture's normals blur into one that faces the eye; the crown's own roundness keeps a lit and a shaded side.
  const view = normalize(cameraPosition.sub(middle)), across = stand.w.clamp(-0.95, 0.95);
  const round = normalize(cross(vec3(0, 1, 0), view)).mul(across).add(view.mul(across.mul(across).oneMinus().sqrt())).add(vec3(0, 0.3, 0));
  const normal = normalize(mix(turnBy(flat as V3, turned).add(vec3(0, 0.25, 0)), round, deep.mul(0.6))) as V3;
  const kindOf = leaf.element(model.add(0.5).toInt()) as unknown as THREE.Node<'vec4'>;
  const colour = greyed(albedo.rgb as V3, kindOf.y).mul(tinted).mul(kindOf.x) as V3;
  // Neighbours take the sun and then the sky from the lower crown: the denser the stand and the lower the sun, the sooner.
  const beneath = max(float(STAND_TOP_M).sub(tall), 0), way = beneath.mul(toSun.xz.length()).div(max(toSun.y, 0.08));
  const past = mix(float(1), mix(0.28, 1, exp(way.mul(crowd).mul(-0.10))), deep), below = mix(float(1), smoothstep(0, STAND_TOP_M * 0.6, tall).mul(0.72).add(0.28), deep.mul(crowd.mul(0.75).add(0.25)));
  // Crowns stand in groups, some deeper in the wood than others.
  const group = mix(float(1), texture(noiseTexture(), middle.xz.div(400)).a.mul(0.6).add(0.72), deep.mul(crowd));
  const shade = mix(float(0.45), float(1.05), smoothstep(0, 0.75, rise)).mul(below).mul(group) as F;
  const sun = sunlight(middle as V3, SELF_M, SELF_M).min(past).mul(group) as F;
  m.colorNode = hazed(mix(crown(colour, normal, sun, shade), lit(drenched(colour), normal, sun.mul(kindOf.w) as F, shade), deep.mul(0.55)) as V3, middle as V3);
  return m;
}
/** Metres from the eye to where the last pictures are gone and `canopy.ts` has taken over. */
const lastCrown = shared(HANDHELD ? 480 : 1160);
/** A picture tree must not darken itself: its shadow is taken this many metres sunward. */
const SELF_M = 18.5;

interface Batch { near: THREE.InstancedInterleavedBuffer; meshes: THREE.Mesh[]; geometries: THREE.InstancedBufferGeometry[] }

/** Height of a grown stand's canopy. */
const STAND_TOP_M = 19;
/** Metres over which neighbours crowd a tree. */
const REACH = 18;

export interface Trees { group: THREE.Group; casters: Casters; follow(at: THREE.Vector3): void;
  /** Stands the plants of an area on the ground, but for those in the way; true if any came or went. All that changed must lie in the area. */
  settle(stands: Stands, area: readonly [number, number, number, number], ground: (x: number, z: number) => number, blocked: (x: number, z: number, model: number) => boolean): boolean }

/** Most plants of a map that is drawn whole. */
const WHOLE = HANDHELD ? 0 : 100_000;
export async function makeTrees(): Promise<Trees> {
  const [forms, albedoMap, normalMap] = await Promise.all([
    fetch('/impostors/trees.json').then(a => a.json() as Promise<Form[]>),
    fetched('/impostors/trees_albedo.webp'), fetched('/impostors/trees_normal.webp')]);
  for (const t of [albedoMap, normalMap]) { t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; }
  albedoMap.colorSpace = THREE.SRGBColorSpace; normalMap.colorSpace = THREE.NoColorSpace;

  const group = new THREE.Group(), casters = { simple: new THREE.Group(), full: new THREE.Group(), light: new THREE.Group() };
  let t = new Float32Array((MOST + SPARE) * TREE_FLOATS), all = new THREE.InstancedInterleavedBuffer(t, TREE_FLOATS);
  const pictured: THREE.InstancedBufferGeometry[] = [];
  const card = (material: THREE.Material) => {
    const g = new THREE.InstancedBufferGeometry(), plane = new THREE.PlaneGeometry(1, 1);
    g.setIndex(plane.index); g.setAttribute('position', plane.getAttribute('position')); g.setAttribute('uv', plane.getAttribute('uv'));
    g.setAttribute('place', new THREE.InterleavedBufferAttribute(all, 4, 0));
    g.setAttribute('kind', new THREE.InterleavedBufferAttribute(all, 4, 4));
    g.instanceCount = 0; pictured.push(g);
    const mesh = new THREE.Mesh(g, material); mesh.frustumCulled = false;
    return mesh;
  };
  group.add(card(pictureMaterial(forms, albedoMap, normalMap, false)));
  casters.simple.add(card(pictureMaterial(forms, albedoMap, normalMap, true)));

  // The models: two of each, a full one and a light one.
  const loaded = new Map(await Promise.all(SPECIES.map(async s => {
    const [bark, leaves] = await Promise.all([unpack(`/trees/${s}_bark.png`), unpack(`/trees/${s}_foliage.png`)]);
    for (const t of [bark, leaves]) { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; }
    return [s, { seen: [0, 1].map(level => [barkMaterial(bark, level), leafMaterial(leaves, s, level)]), dark: [shadeMaterial(), shadeMaterial(leaves)] }] as const;
  })));
  const models = new GLTFLoader();
  const thrown: Batch[][] = TREES.map(() => []);
  const batches: Batch[][] = await Promise.all(TREES.map((name, model) => Promise.all([0, 1].map(async level => {
    const file = await models.parseAsync(await bytes(`/trees/${name}${level ? '_lod1' : ''}.glb`), '');
    const empty = (): Batch => { const near = new THREE.InstancedInterleavedBuffer(new Float32Array(TREE_FLOATS * 512), TREE_FLOATS); return { near, meshes: [], geometries: [] }; };
    const batch = empty(), shade = empty(), { seen, dark } = loaded.get(name.split('_')[0]!)!;
    file.scene.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      const part = o.geometry as THREE.BufferGeometry, leafy = (o.material as THREE.Material).name.endsWith('foliage') ? 1 : 0;
      const put = (to: Batch, into: THREE.Group, material: THREE.Material, keys: readonly string[]) => {
        const g = new THREE.InstancedBufferGeometry(); g.setIndex(part.index); for (const key of keys) g.setAttribute(key, part.getAttribute(key));
        const mesh = new THREE.Mesh(g, material); mesh.frustumCulled = false; mesh.visible = false; to.meshes.push(mesh); to.geometries.push(g); into.add(mesh);
      };
      put(batch, group, seen[level]![leafy]!, ['position', 'normal', 'uv', 'color']);
      put(shade, level ? casters.light : casters.full, dark[leafy]!, ['position', 'uv']);
    });
    bind(batch); bind(shade); thrown[model]![level] = shade;
    return batch;
  }))));

  /** Where each square's plants are in the buffer; places given back are used again. */
  const homes = new Map<number, { stand: Stand; /** Where in the square's numbers its trees are. */ trees: number[]; at: number[] }>(), free: number[] = []; let top = 0;
  const house = (key: number, stand: Stand | undefined): number[] => {
    const old = homes.get(key);
    if (old?.stand === stand) return old?.at ?? [];
    const at = old?.at ?? [], trees: number[] = [];
    if (stand) for (let k = 0; k < stand.length; k += NUMBERS) if (sortOf(stand[k + 5]! & 63) === 'tree') trees.push(k);
    while (at.length > trees.length) { const k = at.pop()!; t[k * TREE_FLOATS + 4] = t[k * TREE_FLOATS + 5] = 0; free.push(k); }
    while (at.length < trees.length) at.push(free.pop() ?? top++);
    if (top > all.count) {
      const room = new Float32Array(t.length * 2);
      room.set(t); t = room;
      all = new THREE.InstancedInterleavedBuffer(t, TREE_FLOATS);
      for (const g of pictured) {
        g.dispose();
        g.setAttribute('place', new THREE.InterleavedBufferAttribute(all, 4, 0));
        g.setAttribute('kind', new THREE.InterleavedBufferAttribute(all, 4, 4));
      }
    }
    if (stand) homes.set(key, { stand, trees, at }); else homes.delete(key);
    return at;
  };
  const around = ([a, b, c, d]: readonly [number, number, number, number]) => [a - REACH, b - REACH, c + REACH, d + REACH] as const;
  /** How closely a tree is stood about by others, 0 to just under a half, kept behind the point of its form's number. */
  const crowd = (i: number) => {
    const x = t[i]!, z = t[i + 2]!; let near = 0;
    for (const key of squaresIn(around([x, z, x, z]))) for (const k of homes.get(key)?.at ?? []) {
      const o = k * TREE_FLOATS, dx = t[o]! - x, dz = t[o + 2]! - z, far = dx * dx + dz * dz;
      if (o !== i && far < REACH * REACH) near += (1 - Math.sqrt(far) / REACH) * t[o + 5]!;
    }
    t[i + 6] = Math.floor(t[i + 6]!) + Math.min(near / 1.6, 1) * 0.49;
  };
  const last = new THREE.Vector3(Infinity, 0, 0);
  const lists: number[][][] = TREES.map(() => [[], []]);
  const follow = (at: THREE.Vector3) => {
    if (at.distanceToSquared(last) < 1) return;
    last.copy(at);
    for (const pair of lists) for (const list of pair) list.length = 0;
    for (let i = 0; i < top * TREE_FLOATS; i += TREE_FLOATS) {
      const dx = t[i]! - at.x, dy = t[i + 1]! - at.y, dz = t[i + 2]! - at.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > LIGHT_M + 2 || t[i + 4] === 0) continue;
      const lists2 = lists[Math.floor(t[i + 6]!)]!;
      if (d < FULL_M + 2) lists2[0]!.push(i);
      if (d > FULL_M * (1 - BAND) - 2) lists2[1]!.push(i);
    }
    lists.forEach((levels, model) => levels.forEach((list, level) => fill(batches[model]![level]!, list, t)));
  };
  const settle: Trees['settle'] = (stands, area, ground, blocked) => {
    const [x0, z0, x1, z1] = area; let from = Infinity, to = -1; const turned = new Set<number>();
    for (const key of squaresIn(area)) {
      const stand = stands.get(key);
      if (!stand && !homes.has(key)) continue;
      const fresh = homes.get(key)?.stand !== stand, had = homes.get(key)?.at.slice() ?? [], at = house(key, stand), trees = homes.get(key)?.trees;
      if (fresh) { turned.add(key); for (const k of had) { from = Math.min(from, k); to = Math.max(to, k); } }
      at.forEach((k, n) => {
        const p = read(key, stand!, trees![n]!), i = k * TREE_FLOATS;
        if (!fresh && (p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1)) return;
        const gone = blocked(p.x, p.z, p.model);
        if ((t[i + 4] === 0) !== gone) turned.add(key);
        t[i] = p.x; t[i + 1] = ground(p.x, p.z); t[i + 2] = p.z; t[i + 3] = p.yaw; t[i + 4] = gone ? 0 : p.width; t[i + 5] = gone ? 0 : p.height; if (fresh) t[i + 6] = p.model; t[i + 7] = p.tint;
        from = Math.min(from, k); to = Math.max(to, k);
      });
    }
    const changed = areaOf(turned);
    if (changed) for (const key of squaresIn(around(changed))) for (const k of homes.get(key)?.at ?? []) { crowd(k * TREE_FLOATS); from = Math.min(from, k); to = Math.max(to, k); }
    if (to < 0) return false;
    all.addUpdateRange(from * TREE_FLOATS, (to - from + 1) * TREE_FLOATS); all.needsUpdate = true;
    for (const g of pictured) g.instanceCount = top;
    last.x = Infinity; return Boolean(changed);
  };
  const cast: Casters['cast'] = (into, light) => {
    const lists: number[][] = TREES.map(() => []);
    for (let i = 0; i < top * TREE_FLOATS; i += TREE_FLOATS) {
      if (t[i + 4] === 0) continue;
      const model = Math.floor(t[i + 6]!), { centre, size } = forms[model]!, high = t[i + 5]!;
      if (into(t[i]!, t[i + 1]! + centre[1] * high, t[i + 2]!, size * 0.6 * Math.max(high, t[i + 4]!))) lists[model]!.push(i);
    }
    lists.forEach((list, model) => fill(thrown[model]![Number(light)]!, list, t));
  };
  const near = nearby(HANDHELD ? 512 : 1216, settle, follow), far = canopy();
  // A map with few plants shows them all as they are, however far off.
  let whole: boolean | undefined;
  const forest = new THREE.Group(); forest.add(group, far.group);
  return { group: forest, casters: { ...casters, cast },
    settle: (...args) => {
      if (whole === undefined) { whole = count(args[0]) <= WHOLE; if (whole) lastCrown.value = 1e6; }
      if (whole) return settle(...args);
      far.settle(...args); return near.settle(...args);
    },
    follow: at => {
      eye.value.copy(at);
      if (whole) { follow(at); return; }
      group.visible = casters.simple.visible = at.y < 1450;
      if (group.visible) near.follow(at);
      far.follow(at);
    } };
}

function bind(batch: Batch): void {
  for (const g of batch.geometries) {
    g.setAttribute('place', new THREE.InterleavedBufferAttribute(batch.near, 4, 0));
    g.setAttribute('kind', new THREE.InterleavedBufferAttribute(batch.near, 4, 4));
  }
}

function fill(batch: Batch, list: number[], from: Float32Array): void {
  if (list.length * TREE_FLOATS > batch.near.array.length) {
    batch.near = new THREE.InstancedInterleavedBuffer(new Float32Array(TREE_FLOATS * list.length * 2), TREE_FLOATS);
    bind(batch);
  }
  const to = batch.near.array as Float32Array;
  list.forEach((at, k) => { for (let c = 0; c < TREE_FLOATS; c++) to[k * TREE_FLOATS + c] = from[at + c]!; });
  if (list.length) { batch.near.clearUpdateRanges(); batch.near.addUpdateRange(0, list.length * TREE_FLOATS); batch.near.needsUpdate = true; }
  batch.geometries.forEach(g => { g.instanceCount = list.length; });
  batch.meshes.forEach(m => { m.visible = list.length > 0; });
}

/** Bark, or leaves with a picture, for the shadow map. */
function shadeMaterial(map?: THREE.Texture): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  m.positionNode = place.xyz.add(turnBy(positionLocal.mul(vec3(kind.x, kind.y, kind.x)) as V3, place.w)); m.colorNode = vec3(1);
  if (map) { m.opacityNode = texture(map, uv()).a; m.alphaTest = 0.4; }
  return m;
}

function modelMaterial(level: number): { m: THREE.MeshBasicNodeMaterial; normal: V3; at: V3 } {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const still = place.xyz.add(select(aside(), vec3(0), turnBy(positionLocal.mul(vec3(kind.x, kind.y, kind.x)) as V3, place.w)));
  // Branches give more the further out they reach.
  const at = level === 0 ? pushed(still as V3, smoothstep(0.3, 3.5, positionLocal.xz.length()).mul(0.4) as F) : still;
  m.positionNode = at;
  const off = varying(place.xyz.distance(eye)), noise = interleavedGradientNoise(screenCoordinate.xy);
  const gone = level === 0 ? smoothstep(FULL_M * (1 - BAND), FULL_M, off) : smoothstep(LIGHT_M * (1 - LAST_BAND), LIGHT_M, off);
  const stays = noise.greaterThanEqual(gone);
  m.maskNode = level === 0 ? stays : stays.and(noise.lessThan(smoothstep(FULL_M * (1 - BAND), FULL_M, off)));
  return { m, normal: varying(turnBy(attribute<'vec3'>('normal', 'vec3') as V3, place.w)) as V3, at: varying(at) as V3 };
}

function barkMaterial(map: THREE.Texture, level: number): THREE.Material {
  const { m, normal, at } = modelMaterial(level);
  m.colorNode = hazed(lit(texture(map, uv()).rgb as V3, normalize(normal) as V3, sunlight(at, SELF_M, 0.35), float(0.8) as F), at);
  return m;
}

function leafMaterial(map: THREE.Texture, species: string, level: number): THREE.Material {
  const { m, normal, at } = modelMaterial(level);
  const leaf = texture(map, uv());
  m.opacityNode = leaf.a; m.alphaTest = 0.4; m.alphaToCoverage = !HANDHELD;
  const shade = varying(attribute<'vec4'>('color', 'vec4').r).mul(0.75).add(0.3) as F;
  m.colorNode = hazed(crown(greyed(leaf.rgb as V3, float(LEAF_COLOUR[species]!) as F).mul(varying(tint())).mul(LEAF_LIGHT[species]!) as V3, normalize(normal.add(vec3(0, 0.25, 0))) as V3, sunlight(at, SELF_M, 2.2), shade), at);
  return m;
}
