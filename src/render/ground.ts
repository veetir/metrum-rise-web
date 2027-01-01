// SPDX-License-Identifier: GPL-3.0-or-later
/** The ground: one mesh, and one picture of its colours painted when the map loads. */
import { picture as fetched } from './pictures';
import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, distance, dot, float, max, mix, normalize, positionWorld, smoothstep, texture, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { terrain } from './terrain';
import { HANDHELD } from '../ui/handheld.ts';
import type { World } from '../world/world';
import { WORKED, type Worked } from './worked';
import { hazed, lit, sky, sunlight, wetted, type F, type V2, type V3 } from './light';
import { noiseTexture, turfTexture } from './noise';
import { viewed } from './views.ts';

/** A phone has no room for more than it can show of the small land. */
const paintPx = (metres: number) => (!HANDHELD ? 4096 : metres > 2048 ? 2048 : 1024);

/** Ground and local water level, both relative to the main lake. */
export function reliefTexture(world: World): THREE.DataTexture {
  const n = world.header.samples;
  const data = new Uint16Array(n * n * 2), half = THREE.DataUtils.toHalfFloat, { lake } = world.header;
  for (let k = 0; k < n * n; k++) {
    data[k * 2] = half(world.height[k]! - lake);
    data[k * 2 + 1] = half(Math.max(0, world.water[k]! - lake));
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

/** Centre-of-texel map coordinates for the grid's pictures. */
export const gridUv = (world: World, xz: V2): V2 =>
  xz.add(world.half).div(world.header.cell).add(0.5).div(world.header.samples) as V2;

/** How much of each kind of ground, blurred a little: forest, herb-rich, wet; beach. */
function kindTexture(world: World) {
  const n = world.header.samples, data = new Uint8Array(n * n * 4);
  const slot: Record<number, number> = { 0: 0, 2: 0, 3: 0, 9: 0, 1: 1, 4: 2, 5: 2, 6: 2, 7: 2, 14: 3 };
  const map = new THREE.DataTexture(data, n, n);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  const fill = ([i0, j0, i1, j1]: readonly [number, number, number, number]) => {
    const end = Math.min(i1 + 1, n - 1), last = Math.min(j1 + 1, n - 1);
    for (let j = Math.max(j0 - 1, 0); j <= last; j++) for (let i = Math.max(i0 - 1, 0); i <= end; i++) {
      const k = (j * n + i) * 4; data.fill(0, k, k + 4);
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const jj = Math.min(Math.max(j + b, 0), n - 1), ii = Math.min(Math.max(i + a, 0), n - 1);
        const to = slot[world.biome[jj * n + ii]! & 15];
        if (to !== undefined) data[k + to]! += (a === 0 ? 2 : 1) * (b === 0 ? 2 : 1) * 15.9;
      }
    }
    map.needsUpdate = true;
  };
  fill([0, 0, n - 1, n - 1]);
  return { map, fill };
}

/** Wide drifts of lush and dry grass, with no edges to them; the tufts are for `standing`. */
function meadow(at: V2): V3 {
  const n = (m: number) => texture(noiseTexture(), at.div(m)), middle = n(74), fine = n(17), broad = n(310).a.mul(0.45).add(middle.r.mul(0.35)).add(fine.r.mul(0.20));
  const grass = mix(vec3(0.112, 0.168, 0.036), vec3(0.200, 0.250, 0.074), smoothstep(0.25, 0.78, broad));
  return mix(grass, vec3(0.262, 0.262, 0.102), smoothstep(0.50, 0.90, fine.g.mul(0.3).add(middle.g.mul(0.7))).mul(0.55)).mul(n(6.1).g.mul(0.30).add(0.85)) as V3;
}
const tufts = (at: V2) => texture(turfTexture(), at.div(22));
/**
 * Grass past the reach of its blades: tufts with dark between them, near ones and, further out, groups of them. From above one looks
 * down between the blades, from the side one sees only their tips in the light.
 */
function standing(ground: V3, at: V2, far: F, up: F, near = tufts(at)): V3 {
  const turf = turfTexture(), wide = texture(turf, vec2(at.x.mul(0.8).sub(at.y.mul(0.6)), at.x.mul(0.6).add(at.y.mul(0.8))).div(83));
  const high = near.r.sub(0.5).mul(0.4).add(wide.r.sub(0.5).mul(0.35)), dry = near.g.mul(0.5).add(wide.g.mul(0.5)).sub(0.5);
  const side = float(1).sub(up).clamp(0, 1), tips = side.mul(side);
  const tint = vec3(1.0, 0.86, 0.8).mul(dry).mul(0.55).add(1);
  const seen = ground.mul(high.add(1).max(0.25)).mul(tint).mul(mix(vec3(0.86, 0.90, 0.90), vec3(1.26, 1.18, 1.10), tips));
  return mix(ground, seen, smoothstep(HANDHELD ? 1 : 6, HANDHELD ? 14 : 40, far).mul(smoothstep(0.05, 0.13, ground.y))) as V3;
}

type Area = readonly [number, number, number, number];
/** Paints the map's colours into one picture, all or an area of it. Square roots are kept, so that 8 bits reach the dark forest floor. */
function painter(world: World, renderer: THREE.WebGPURenderer, relief: THREE.Texture) {
  const { map, fill } = kindTexture(world), noise = noiseTexture();
  const at = uv().mul(world.header.size).sub(world.half) as V2;
  const warp = texture(noise, at.div(537)).rg.sub(0.5).mul(22);
  const n = (m: number) => texture(noise, at.add(warp).div(m));
  const middle = n(74), fine = n(17), tiny = n(6.1);
  const bent = at.add(vec2(middle.r, middle.a).sub(0.5).mul(14)).add(vec2(fine.g, fine.r).sub(0.5).mul(7)) as V2;
  const a = texture(map, gridUv(world, bent));
  const edge = (w: F) => smoothstep(0.32, 0.68, w.add(tiny.r.sub(0.5).mul(0.35)));
  const sample = texture(relief, gridUv(world, at)), over = sample.r.sub(sample.g);

  const grass = meadow(at);
  const moss = smoothstep(0.34, 0.72, fine.r.mul(0.4).add(middle.a.mul(0.35)).add(n(620).a.mul(0.25)));
  // Bilberry over most of it, moss where it is damp, and needles on bare soil in between.
  const shrubs = mix(vec3(0.044, 0.068, 0.022), vec3(0.082, 0.108, 0.026), moss), bare = smoothstep(0.60, 0.72, fine.a.mul(0.5).add(tiny.g.mul(0.5)));
  const forest = mix(shrubs, vec3(0.064, 0.046, 0.024), bare).mul(tiny.r.mul(0.7).add(0.65));
  const herbs = mix(vec3(0.060, 0.070, 0.022), vec3(0.092, 0.145, 0.034), moss).mul(tiny.r.mul(0.9).add(0.55));
  // Sedge and moss hide most of the peat.
  const wet = mix(mix(vec3(0.094, 0.122, 0.040), vec3(0.142, 0.178, 0.050), smoothstep(0.3, 0.7, middle.a.mul(0.5).add(fine.r.mul(0.5)))), vec3(0.090, 0.076, 0.034), smoothstep(0.52, 0.76, fine.g.mul(0.5).add(tiny.r.mul(0.5))).mul(0.75)).mul(tiny.g.mul(0.4).add(0.8));
  const sand = mix(vec3(0.50, 0.44, 0.38), vec3(0.62, 0.555, 0.49), fine.r).mul(tiny.g.mul(0.12).add(0.94));
  let colour = grass as V3;
  colour = mix(colour, herbs, edge(a.g as F)) as V3;
  colour = mix(colour, forest, edge(a.r as F)) as V3;
  colour = mix(colour, wet, edge(a.b as F)) as V3;
  const beach = edge(a.a as F);
  // A dark damp line where the grass meets the water, and wet sand on the beach.
  colour = mix(colour, vec3(0.055, 0.050, 0.022), smoothstep(0.55, 0.05, over.add(tiny.r.mul(0.25)))) as V3;
  colour = mix(colour, sand.mul(mix(0.52, 1, smoothstep(0.10, 0.75, over.add(fine.g.mul(0.3))))), beach) as V3;
  colour = mix(colour, mix(vec3(0.075, 0.066, 0.036), vec3(0.26, 0.21, 0.13), beach), smoothstep(0.02, -0.15, over)) as V3;

  const green = float(1).sub(beach).mul(smoothstep(-0.12, 0.08, over));

  const PAINT_PX = paintPx(world.header.size), target = new THREE.RenderTarget(PAINT_PX, PAINT_PX, { depthBuffer: false, generateMipmaps: true });
  target.texture.minFilter = THREE.LinearMipmapLinearFilter;
  target.texture.anisotropy = 8;
  const material = new THREE.MeshBasicNodeMaterial();
  material.fragmentNode = vec4(colour.sqrt(), green);
  const quad = new THREE.QuadMesh(material);
  const px = (v: number) => Math.min(Math.max(((v + world.half) / world.header.size) * PAINT_PX, 0), PAINT_PX);
  const paint = (area?: Area) => {
    if (area) { const x = Math.floor(px(area[0])), z = Math.floor(px(area[1])); target.scissor.set(x, z, Math.ceil(px(area[2])) - x, Math.ceil(px(area[3])) - z); }
    target.scissorTest = Boolean(area);
    const clears = renderer.autoClear; renderer.autoClear = false;
    renderer.setRenderTarget(target); quad.render(renderer); renderer.setRenderTarget(null); renderer.autoClear = clears;
  };
  paint();
  // Edges wander some 12 m, and are blurred over a sample more.
  const repaint = (rect: Area) => { const { cell } = world.header, m = (v: number, more: number) => v * cell - world.half + more; paint([m(rect[0], -24), m(rect[1], -24), m(rect[2], 24), m(rect[3], 24)]); };
  return { picture: target.texture, repaint, types: (rect: Area) => { fill(rect); repaint(rect); } };
}

export interface Land {
  picture: THREE.Texture;
  mesh: THREE.Mesh;
  cursor: V3;
  /** The same surface for ground that brings its own shape. */
  bare(): THREE.Material;
  /** Worked land, and coal and peat, over that. */
  coats(): THREE.Material[];
  follow(camera: THREE.PerspectiveCamera): void;
  /** The ground's own colour under a surface that lies on it, such as a road's bank. */
  colour(): V3;
  /** Grass, wherever the ground of the map is something else. */
  lawn(): V3;
  /** Takes up the heights of samples i0, j0 to i1, j1 after they changed. */
  refresh(rect: readonly [number, number, number, number]): void;
  /** Paints these samples again: their type has changed, or how high they lie. */
  types(rect: readonly [number, number, number, number]): void;
}

export async function makeGround(world: World, renderer: THREE.WebGPURenderer, relief: THREE.DataTexture, worked: Worked): Promise<Land> {
  const { picture, types, repaint } = painter(world, renderer, relief), noise = noiseTexture();
  const blades = await fetched('/ground/grass.webp');
  blades.wrapS = blades.wrapT = THREE.RepeatWrapping; blades.colorSpace = THREE.SRGBColorSpace; blades.anisotropy = 8;
  const at = positionWorld.xz as V2, far = distance(positionWorld, cameraPosition);
  // Darker than its own colour: the light is on the blades that stand on it.
  const bladesAt = (): F => texture(blades, at.div(3.1)).g.div(0.20).clamp(0.4, 1.8).mul(0.62) as F;
  const { samples: n } = world.header, half = THREE.DataUtils.toHalfFloat, sunk = world.sunk && new THREE.DataTexture(new Uint16Array(n * n), n, n, THREE.RedFormat, THREE.HalfFloatType);
  if (sunk) { sunk.minFilter = sunk.magFilter = THREE.LinearFilter; sunk.needsUpdate = true; }
  const grid = terrain(world, relief, sunk);
  const level = normalize(cameraPosition.sub(positionWorld)).y as F;
  const near = tufts(at);
  const surface = (up: F) => {
  const painted = texture(picture, at.add(world.half).div(world.header.size));
  const inside = smoothstep(world.half + 30, world.half - 2, max(abs(at.x), abs(at.y)));
  // Past the map the forest goes on.
  const wild = mix(vec3(0.050, 0.075, 0.026), vec3(0.105, 0.140, 0.050), texture(noise, at.div(420)).r);
  let albedo = mix(wild, painted.rgb.mul(painted.rgb), inside) as V3;
  // Close up, the blades and the grit take over.
  const close = smoothstep(130, 15, far);
  const bladeLight = bladesAt();
  const grit = texture(noise, at.div(2.3)).g.mul(0.5).add(0.75);
  albedo = albedo.mul(mix(float(1), mix(grit, bladeLight, painted.a), close)) as V3;
  albedo = mix(albedo, standing(albedo, at, far as F, up, near), painted.a.mul(inside)) as V3;
  return { albedo, painted };
  };
  /** The land's surface on ground that lies along `up`. */
  const clad = (up: V3) => {
  const { albedo, painted } = surface(dot(normalize(up), normalize(cameraPosition.sub(positionWorld))) as F);
  const soft = near.rg.sub(0.5).mul(painted.a).mul(0.35);
  const normal = normalize(up.add(vec3(soft.x, 0, soft.y))) as V3;
  // The land past the map dissolves into the sky behind it.
  const rim = sky(normalize(positionWorld.sub(cameraPosition)) as V3);
  const material = new THREE.MeshBasicNodeMaterial();
  material.fragmentNode = vec4(mix(rim, hazed(lit(viewed(wetted(albedo, normal.y as F)), normal, sunlight())), smoothstep(world.half + 700, world.half, max(abs(at.x), abs(at.y)))), 1);
  return material;
  };
  const material = clad(grid.normal); material.positionNode = grid.position;
  const mesh = new THREE.Mesh(grid.geometry, material);
  mesh.frustumCulled = false;
  const [land, mark] = worked.coats(grid.normal, grid.position), coat = new THREE.Mesh(grid.over, land); for (const m of [coat, new THREE.Mesh(grid.geometry, mark)]) { m.frustumCulled = false; m.renderOrder = WORKED; mesh.add(m); }
  const upright = () => varying(attribute<'vec3'>('normal', 'vec3')) as V3;
  const refresh = (rect: Area) => {
    const [i0, j0, i1, j1] = rect, heights = relief.image.data as Uint16Array, read = THREE.DataUtils.fromHalfFloat;
    // Grading leaves land types alone. Only the damp band by water changes colour.
    let changed = false, shore = false;
    for (let j = Math.max(0, j0 - 1); j <= Math.min(n - 1, j1 + 1); j++) for (let i = Math.max(0, i0 - 1); i <= Math.min(n - 1, i1 + 1); i++) {
      const k = (j * n + i) * 2, was = heights[k]!, now = half(world.height[k / 2]! - world.header.lake);
      if (!shore && Math.min(read(was), read(now)) - read(heights[k + 1]!) < 1) shore = true;
      if (was !== now && i >= i0 && i <= i1 && j >= j0 && j <= j1) { changed = true; heights[k] = now; }
    }
    if (changed) { relief.needsUpdate = true; if (shore) repaint(rect); }
    if (sunk) { const depths = sunk.image.data as Uint16Array; for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) depths[j * n + i] = half(world.sunk![j * n + i]!); sunk.needsUpdate = true; }
  };
  return { coats: () => worked.coats(upright()), bare: () => clad(upright()), cursor: grid.cursor, follow: camera => { grid.follow(camera); coat.visible = worked.any; if (worked.any) grid.pick(worked.meets); }, mesh, picture, colour: () => surface(level).albedo, lawn: () => standing(meadow(at).mul(mix(float(1), bladesAt(), smoothstep(130, 15, far))) as V3, at, far as F, level), refresh, types };
}
