// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Grass that is never too small to see. It is planted in rings about the eye, each twice as far as the one before with tufts twice as
 * large and twice as far apart, so that a tuft takes as much of the picture at any distance and their number has a limit. Every other
 * tuft of a ring, both ways, is also a tuft of the next ring: it stays and grows while those between it shrink into the ground.
 * The forest floor and the rock have low clumps of leaves in the same way, wherever the ground is painted green, and a stone here and there. So have the reeds,
 * in the water and on the shore; they keep their height, and those between only get thinner.
 */
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, float, ivec2, max, mix, positionGeometry, smoothstep, texture, varying, vec2, vec3, vec4, wgslFn } from 'three/tsl';
import { HANDHELD } from '../ui/handheld.ts';
import type { World } from '../world/world.ts';
import { gridUv } from './ground';
import { blows, hazed, lit, sunlight, time, wetted, type F, type V2, type V3 } from './light';
import { parted, pressed } from './pressed';
import type { Roots } from './roots.ts';
import { UNMIRRORED } from './scatter.ts';
import { LILY, REED, SEDGE, type WaterPlants } from '../world/water_plants.ts';

/** Where the first ring begins, how many rings there are, tufts from the eye to a ring's beginning, and tufts along a patch. Patches are looked for four at a time. */
/** The chance of each of the four plants by which a bed is known from afar. */
const GRAINS = [0.15, 0.6, 0.85, 0.4] as const;
/** A phone's picture is lower: with fewer tufts, each so much wider, they are as large in it as on a desk. */
const NEAR = 4, RINGS = 9, FINE = HANDHELD ? 48 : 72, WIDER = 72 / FINE, PATCH = 8;
const BLADES = 7, MOST = 8192;
/** Plots per side of a block in the coarse map of where grass stands. */
const BLOCK = 2;
/** Rings that have clumps: the trees hide them past some distance. */
const FIRST = 0, LAST = 6;

/** A patch of tufts. Each corner knows its tuft's cell and a number of its blade. */
function patch(blades = BLADES): THREE.InstancedBufferGeometry {
  const p: number[] = [], cell: number[] = [];
  for (let j = 0; j < PATCH; j++) for (let i = 0; i < PATCH; i++) for (let b = 0; b < blades; b++) {
    const a = b * 2.4 + i * 1.7 + j * 2.9, dx = Math.cos(a), dz = Math.sin(a), out = 0.10 + 0.05 * b, lean = 0.30 + 0.075 * b, high = 1 - 0.07 * b, w = 0.07;
    for (const [side, t] of [[-1, 0], [1, 0], [0, 1]] as const) {
      const r = out + lean * t;
      p.push(dx * r - dz * w * side, high * t, dz * r + dx * w * side); cell.push(i, j);
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('cell', new THREE.Float32BufferAttribute(cell, 2));
  return g;
}

/** The same with clumps: leaves in two tiers, broad and lying outwards. */
function clumps(): THREE.InstancedBufferGeometry {
  const p: number[] = [], cell: number[] = [];
  for (let j = 0; j < PATCH; j++) for (let i = 0; i < PATCH; i++) for (let b = 0; b < 8; b++) {
    const top = b < 3, a = b * (top ? 2.09 : 1.257) + i * 1.7 + j * 2.9, dx = Math.cos(a), dz = Math.sin(a), w = top ? 0.34 : 0.42;
    for (const [side, r, h] of [[-1, top ? 0.12 : 0.34, top ? 1 : 0.62], [1, top ? 0.12 : 0.34, top ? 0.9 : 0.55], [0, top ? 0.72 : 1.05, top ? 0.55 : 0]] as const) {
      p.push(dx * r - dz * w * side, h, dz * r + dx * w * side); cell.push(i, j);
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('cell', new THREE.Float32BufferAttribute(cell, 2));
  return g;
}

/** Place of a tuft in metres in xy, a number of its own in z, and in w whether the next ring has it too. */
const planted = wgslFn(`
fn planted(at: vec2f, ring: f32, step: f32) -> vec4f {
  let whole = vec2i(round(at)) * i32(exp2(ring));
  var rank = 0; for (var k = 0; k < ${RINGS + 1}; k++) { let s = 1 << u32(k); if (((whole.x | whole.y) & (s - 1)) == 0) { rank = k; } }
  var h = (u32(whole.x) * 1597334677u) ^ (u32(whole.y) * 3812015801u);
  h = (h ^ (h >> 16u)) * 2246822519u; h = (h ^ (h >> 13u)) * 3266489917u; h = h ^ (h >> 16u);
  let r = vec3f(f32(h & 1023u), f32((h >> 10u) & 1023u), f32((h >> 20u) & 1023u)) / 1023.0;
  return vec4f((vec2f(whole) + (r.xy - 0.5) * f32(1 << u32(rank)) * 0.95) * step, r.z, select(0.0, 1.0, f32(rank) > ring));
}`);

export function makeSwell(world: World, picture: THREE.Texture, relief: THREE.Texture, roots: Roots, beds: WaterPlants) {
  const plot = Math.max(2, world.header.size / 2304), side = Math.ceil(world.header.size / plot), grown = new Uint8Array(side * side * 4);
  const field = new THREE.DataTexture(grown, side, side, THREE.RGBAFormat); field.minFilter = THREE.LinearMipmapLinearFilter; field.magFilter = THREE.LinearFilter; field.generateMipmaps = true;
  // What changed since it was last surveyed, in metres: x0, z0, x1, z1.
  let stale: (readonly [number, number, number, number])[] = [[-world.half, -world.half, world.half, world.half]];
  const kind = (x: number, z: number) => roots.biome(x, roots.height(x, z), z);
  const grass = (biome: number) => biome === 8 ? 127 : biome >= 4 && biome <= 7 ? 100 : 0, low = (biome: number) => (biome >= 0 && biome <= 3) || biome === 9 ? 127 : 0;
  // What grows in each block, 1 for grass and 2 for clumps, and in four blocks together, and so on.
  const coarse: Uint8Array[] = [], across: number[] = [];
  for (let n = Math.ceil(side / BLOCK); ; n = Math.ceil(n / 2)) { coarse.push(new Uint8Array(n * n)); across.push(n); if (n === 1) break; }
  const gather = (i0: number, j0: number, i1: number, j1: number) => {
    for (let b = Math.floor(j0 / BLOCK); b <= Math.floor(j1 / BLOCK); b++) for (let a = Math.floor(i0 / BLOCK); a <= Math.floor(i1 / BLOCK); a++) {
      let has = 0;
      for (let j = b * BLOCK; j < Math.min((b + 1) * BLOCK, side); j++) for (let i = a * BLOCK; i < Math.min((a + 1) * BLOCK, side); i++) has |= (grown[(j * side + i) * 4] ? 1 : 0) | (grown[(j * side + i) * 4 + 1] ? 2 : 0) | (grown[(j * side + i) * 4 + 2] ? 4 : 0);
      coarse[0]![b * across[0]! + a] = has;
    }
  };
  const merge = () => {
    for (let l = 1; l < coarse.length; l++) {
      const from = coarse[l - 1]!, to = coarse[l]!, n = across[l - 1]!, m = across[l]!; to.fill(0);
      for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) to[(b >> 1) * m + (a >> 1)]! |= from[b * n + a]!;
    }
  };
  /** What grows within so many metres of a place, or a little further. */
  const near = (x: number, z: number, reach: number) => {
    // Blocks a quarter as wide as the place: larger ones reach far past it and find what is not there.
    let l = 0, wide = plot * BLOCK; while (wide < reach / 2 && l < coarse.length - 1) { l++; wide *= 2; }
    const n = across[l]!, at = coarse[l]!; let has = 0;
    for (let b = Math.max(Math.floor((z - reach + world.half) / wide), 0); b <= Math.min((z + reach + world.half) / wide, n - 1); b++)
      for (let a = Math.max(Math.floor((x - reach + world.half) / wide), 0); a <= Math.min((x + reach + world.half) / wide, n - 1); a++) has |= at[b * n + a]!;
    return has;
  };
  /** Where the tall reeds of the shore stand, as in cover.ts. */
  const shore = (x: number, z: number) => { const y = roots.height(x, z), over = y - world.level(x, z); if (over >= 0.59) return false; const biome = roots.biome(x, y, z); return biome >= 0 && biome !== 14; };
  const survey = (area: readonly [number, number, number, number]) => {
    const [i0, j0, i1, j1] = area.map((v, k) => Math.min(Math.max(Math.floor((v + world.half) / plot) + (k < 2 ? -1 : 1), 0), side - 1)) as [number, number, number, number], q = plot / 4;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = (i + 0.5) * plot - world.half, z = (j + 0.5) * plot - world.half;
      const a = kind(x - q, z - q), b = kind(x + q, z + q), k = (j * side + i) * 4;
      grown[k] = grass(a) + grass(b); grown[k + 1] = low(a) + low(b);
      // Four plants of the bed: sedge is written low and reeds high, each the higher the more of it stands; one alone is left out.
      const wet = beds.at(x, z, 0.5); let reeds = 0, sedges = 0;
      for (let n = 0; n < 4; n++) { const w = beds.at(x + (n & 1 ? q : -q), z + (n & 2 ? q : -q), GRAINS[n]!); if (w === REED) reeds++; else if (w === SEDGE) sedges++; }
      grown[k + 2] = shore(x, z) ? 255 : reeds + sedges < 2 ? 0 : reeds >= sedges ? 175 + reeds * 20 : 50 + sedges * 15; grown[k + 3] = wet === LILY ? 255 : 0;
    }
    gather(i0, j0, i1, j1);
  };

  const plant = (g: THREE.InstancedBufferGeometry, clump: boolean, reed = false) => {
  const buffer = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3);
  g.setAttribute('bed', buffer);
  const own = attribute<'vec3'>('bed', 'vec3'), ring = own.z, begins = ring.exp2().mul(NEAR);
  const spot = (planted as unknown as (o: object) => THREE.Node<'vec4'>)({ at: own.xy.add(attribute<'vec2'>('cell', 'vec2')), ring, step: float(NEAR / FINE) });
  const xz = spot.xy as V2, seed = spot.z as F, soil = texture(relief, gridUv(world, xz)).level(float(0)).r, { cell, samples: n } = world.header;
  // A pond fills the cell that begins at its sample; its water lies over the lake's.
  const pool = reed ? texture(relief).load(ivec2(xz.add(world.half).div(cell).floor().clamp(0, n - 1))).g : float(0), bank = soil.greaterThan(pool).select(1, 0), y = (reed ? soil.max(pool) : soil).add(world.header.lake);
  const root = vec3(xz.x, y, xz.y), d = root.distance(cameraPosition), t = d.div(begins).sub(1);
  // Far grass spreads more than it rises, or the horizon would look like reeds.
  const rough = xz.x.mul(0.19).add(xz.y.mul(0.11).sin().mul(1.7)).sin().mul(xz.y.mul(0.23).sin());
  const uneven = seed.mul(0.7).add(0.65), size = (reed ? d.pow(0.8).mul(0.030) : clump ? d.pow(0.9).mul(0.021) : d.pow(0.86).mul(0.036)).mul(WIDER).mul(uneven);
  const map = xz.add(world.half).div(world.header.size), there = texture(field, map).level(size.div(plot).log2().max(0));
  const tall = (reed ? mix(mix(0.95, 2.8, smoothstep(0.42, 0.68, there.b)), 1.75, bank).mul(rough.mul(0.16).add(1)) : clump ? d.pow(0.6).mul(0.034) : d.div(40).pow(0.52).mul(0.5)).mul(uneven);
  const paint = texture(picture, map).level(float(1)), ground = paint.rgb.mul(paint.rgb);
  // Clumps keep to the green of moss and shrubs, but for a few.
  const stands = reed ? smoothstep(mix(0.2, 0.35, bank), mix(0.34, 0.8, bank), there.b).mul(seed.mul(3.7).fract().lessThan(mix(0.72, 0.45, bank)).select(1, 0)) : clump ? smoothstep(0.45, 0.9, there.g).mul(max(smoothstep(1.0, 1.25, ground.g.div(ground.r.max(0.001))), smoothstep(0.93, 0.95, seed.mul(5.1).fract()).mul(0.6))) : smoothstep(0.55, 0.95, there.r);
  const share = t.greaterThanEqual(0).and(t.lessThan(1)).select(mix(float(1).sub(smoothstep(0.1, 1, t)), 1, clump ? spot.w.mul(ring.lessThan(LAST - 0.5).select(1, 0)) : spot.w), 0).mul(stands).mul(reed ? mix(smoothstep(22, 38, d), smoothstep(10, 19, d), bank) : clump ? smoothstep(4.5, 11, d) : smoothstep(NEAR, NEAR * 1.8, d));
  const p = positionGeometry, rise = p.y, wide = size.mul(share), high = tall.mul(reed ? share.greaterThan(0).select(1, 0) : share);
  const wave = time.mul(1.9).sub(xz.x.mul(0.21)).sub(xz.y.mul(0.09)).sin().mul(0.10).add(0.12).mul(rise).mul(rise).mul(clump ? 0.3 : 1);
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const off = vec3(p.x.mul(wide).add(wave.mul(blows.x).mul(high)), rise.mul(high), p.z.mul(wide).add(wave.mul(blows.y).mul(high))) as V3; m.positionNode = root.add(reed ? parted(off, root as V3, high as F, vec2(0) as V2) : pressed(off, root as V3));
  // Dark at the foot, light at the tips, and some tufts dry.
  // At the edge of a thin blade a pixel can lie past its tip.
  // Far away the light and dark of tufts would only flicker, so they come closer to each other.
  const calm = varying(smoothstep(30, 260, d)), tone = mix(mix(clump ? 0.40 : 0.42, 0.80, calm), mix(clump ? 1.45 : 1.62, 1.24, calm), varying(rise).clamp(0, 1)), dry = mix(vec3(1), vec3(1.25, 1.02, 0.95), smoothstep(0.7, 1, seed.mul(7.3).fract()));
  const colour = varying((reed ? mix(vec3(0.056, 0.074, 0.025), vec3(0.078, 0.070, 0.037), bank) : ground).mul(clump ? vec3(1) : dry).mul(seed.sub(0.5).mul(mix(0.45, 0.2, smoothstep(30, 260, d))).add(reed ? rough.mul(0.14).add(1) : 1))).max(0).mul(tone) as V3;
  m.fragmentNode = vec4(hazed(lit(wetted(colour), vec3(0, 1, 0) as V3, sunlight())), 1);
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
  let count = 0; const sent = { start: 0, count: 0 };
  return { mesh, put: (i: number, j: number, l: number) => {
    if (count === MOST) return;
    const list = buffer.array as Float32Array; list[count * 3] = i * PATCH; list[count * 3 + 1] = j * PATCH; list[count * 3 + 2] = l; count++;
  }, finish: () => { g.instanceCount = count; mesh.visible = count > 0; if (count) { sent.count = count * 3; buffer.updateRanges[0] = sent; buffer.needsUpdate = true; } count = 0; } };
  };
  const meadow = plant(patch(), false), floor = plant(clumps(), true), reeds = plant(patch(5), false, true), meshes = new THREE.Group(); meshes.add(meadow.mesh, floor.mesh, reeds.mesh);
  meadow.mesh.layers.set(UNMIRRORED); floor.mesh.layers.set(UNMIRRORED);

  const edge = world.half - 1, lies = (x: number, z: number) => world.ground(Math.min(Math.max(x, -edge), edge), Math.min(Math.max(z, -edge), edge));
  const view = new THREE.Matrix4(), frustum = new THREE.Frustum(), ball = new THREE.Sphere();
  const follow = (camera: THREE.PerspectiveCamera) => {
    if (stale.length) { stale.forEach(survey); merge(); field.needsUpdate = true; stale = []; }
    const eye = camera.position, over = eye.y - world.ground(eye.x, eye.z);
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
    for (let l = 0; l < RINGS; l++) {
      const from = NEAR * 2 ** l, to = from * 2, one = (NEAR / FINE) * 2 ** l * PATCH, wide = one * 2, reach = wide * 0.95, short = one * 0.95 + (wide - one) * 0.1;
      if (over > to + 40) continue;
      for (let j = Math.floor((eye.z - to) / wide); j <= (eye.z + to) / wide; j++) for (let i = Math.floor((eye.x - to) / wide); i <= (eye.x + to) / wide; i++) {
        const x = (i + 0.5) * wide, z = (j + 0.5) * wide; if (Math.abs(x) > world.half + reach || Math.abs(z) > world.half + reach) continue;
        const h = lies(x, z), away = Math.hypot(x - eye.x, h - eye.y, z - eye.z);
        // Tufts that several rings share stand further from their cell.
        if (away > to + reach * 1.15 || away < from - reach * 1.15) continue;
        ball.center.set(x, h, z); ball.radius = reach * 1.15; if (!frustum.intersectsSphere(ball)) continue;
        const any = near(x, z, reach * 1.3); if (!any) continue;
        for (let k = 0; k < 4; k++) {
          const a = i * 2 + (k & 1), b = j * 2 + (k >> 1), u = (a + 0.5) * one, v = (b + 0.5) * one, g = lies(u, v), off = Math.hypot(u - eye.x, g - eye.y, v - eye.z);
          if (off > to + short * 1.5 || off < from - short * 1.5) continue;
          ball.center.set(u, g, v); ball.radius = short * 1.5; if (!frustum.intersectsSphere(ball)) continue;
          const has = near(u, v, short * 1.5);
          if (has & 1) meadow.put(a, b, l);
          if (has & 2 && l >= FIRST && l <= LAST) floor.put(a, b, l);
          if (has & 4 && to > 10) reeds.put(a, b, l);
        }
      }
    }
    meadow.finish(); floor.finish(); reeds.finish();
  };
  return { mesh: meshes, field, follow, stir: (area: readonly [number, number, number, number]) => { stale.push(area); } };
}
