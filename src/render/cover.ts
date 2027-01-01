// SPDX-License-Identifier: GPL-3.0-or-later
import { HANDHELD } from '../ui/handheld.ts';
import * as THREE from 'three/webgpu';
import { file as bytes } from '../files.ts';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { picture as fetched } from './pictures';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, cameraPosition, cos, dFdx, dFdy, dot, float, length, max, mix, normalize, positionGeometry, positionWorld, sin, smoothstep, texture, uv, varying, vec3 } from 'three/tsl';
import type { Rect } from '../world/terrain.ts';
import type { World } from '../world/world.ts';
import { facing, granite } from './bedrock';
import { gridUv } from './ground';
import { makeGrass } from './grass';
import { adrift, laidOver } from './downwash';
import { dipped, parted, pressed } from './pressed';
import { blows, hazed, lit, sunlight, time, wetted, type F, type V2, type V3 } from './light';
import { Batch, UNMIRRORED, capacity, scatter } from './scatter';
import { makeSwell } from './swell';
import { riding } from './water';
import type { Wake } from './wake';
import { LILY, REED, SEDGE, WaterPlants } from '../world/water_plants.ts';

type Surface = 'plant' | 'reed' | 'mat' | 'stone' | 'granite' | 'pad';

function material(world: World, relief: THREE.Texture, wake: Wake, surface: Surface, map?: THREE.Texture, tall = 1) {
  const flat = surface === 'mat', stone = surface === 'stone' || surface === 'granite';
  const root = attribute<'vec4'>('root', 'vec4'), growth = attribute<'vec4'>('growth', 'vec4');
  const c = cos(root.w), s = sin(root.w);
  const rotate = (p: V3) => vec3(p.x.mul(c).sub(p.z.mul(s)), p.y, p.x.mul(s).add(p.z.mul(c)));
  const p = rotate(positionGeometry as V3), d = root.xyz.distance(cameraPosition).div(growth.w);
  // Towards the end of its reach a plant loses leaf by leaf, stems get thinner and stones smaller. None sinks: that would look like growing as one comes closer.
  const leafy = surface === 'plant' && !!map, stems = surface === 'reed' || (surface === 'plant' && !map);
  const share = float(1).sub(smoothstep(stone ? 0.75 : 0.52, 1, d)), here = d.lessThan(1).select(1, 0);
  const across = p.xz.mul(growth.y).mul(leafy ? here : share), h = p.y.mul(growth.x).mul(leafy || stems ? here : share);
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  if (flat) {
    // A mat of moss follows the hill under it, including its uphill edge.
    const level = (xz: V2) => texture(relief, gridUv(world, xz)).level(float(0)).r;
    const rise = level(root.xz.add(across) as V2).sub(level(root.xz as V2));
    m.positionNode = root.xyz.add(vec3(across.x, h.add(rise), across.y));
  } else if (surface === 'pad') {
    // Pads ride the lake's waves; a pond has none.
    const spot = root.xz.add(across) as V2;
    m.positionNode = adrift(dipped(vec3(spot.x, root.y.add(h).add(riding(spot).add(wake.at(spot).w).mul(root.y.sub(world.header.lake).abs().lessThan(0.05).select(1, 0))), spot.y) as V3, root.xz as V2));
  } else if (stone) {
    m.positionNode = root.xyz.add(vec3(across.x, h, across.y));
  } else {
    const wave = sin(root.x.mul(0.94).add(root.z.mul(0.43)).sub(time.mul(2.5)));
    const bent = across.add(blows.mul(wave.mul(h.max(0)).mul(0.047))) as V2, off = vec3(bent.x, h, bent.y) as V3, at = root.xyz as V3;
    // A boat's waves rock the stems of the water, and its hull lays them over to either side.
    m.positionNode = at.add(laidOver(surface === 'reed' ? parted(off, at, growth.x.mul(tall) as F, wake.at(root.xz as V2).xy.mul(-0.9).clamp(-0.6, 0.6) as V2) : pressed(off, at), at));
  }
  const normal = varying(rotate(attribute<'vec3'>('normal', 'vec3') as V3)) as V3;
  const n = normalize(normal.add(vec3(0, stone ? 0 : flat ? 0.45 : 0.62, 0))) as V3;
  const base = varying(attribute<'vec4'>('color', 'vec4'));
  const contact = surface === 'pad' ? float(1) : stone ? smoothstep(0.105, 0.62, p.y).mul(0.79).add(0.21) :
    smoothstep(-0.02, flat ? 0.054 : 0.32, p.y).mul(0.53).add(0.49);
  const tint = varying(growth.z.mul(contact));
  let albedo = base.rgb as V3;
  if (surface === 'granite') {
    // The same stone as the bedrock, laid on a boulder from the side it faces most.
    const q = varying(positionGeometry.mul(vec3(growth.y, growth.x, growth.y)).add(vec3(root.x, 0, root.z))), side = facing(q as V3, normal), wide = max(length(dFdx(q)), length(dFdy(q)));
    albedo = (granite as unknown as (o: object) => THREE.Node<'vec4'>)({ p: side, side, up: 1.4, over: 5, wide, far: positionWorld.distance(cameraPosition) }).rgb as V3;
  } else if (surface !== 'plant' && map) {
    albedo = texture(map, uv()).rgb.mul(flat ? base.rgb.max(vec3(0.06, 0.074, 0.019)) : base.rgb) as V3;
  } else if (map) {
    const leaf = texture(map, uv());
    albedo = mix(vec3(0.067, 0.042, 0.018), leaf.rgb.mul(base.rgb), base.a) as V3;
    const bit = varying(positionGeometry.mul(14).add(root.xyz.mul(7))).floor(), left = varying(share), stays = bit.dot(vec3(12.9898, 78.233, 37.719)).sin().mul(43758.5453).fract().lessThan(left.mul(1.02)).select(1, 0);
    m.opacityNode = mix(1, leaf.a, base.a).mul(stays);
    m.alphaTest = 0.35; m.alphaToCoverage = !HANDHELD;
  }
  const grey = vec3(dot(albedo, vec3(0.2126, 0.7152, 0.0722)));
  const colour = stone ? mix(grey, albedo, 0.59) : mix(grey, albedo, 0.79).mul(vec3(1.07, 0.98, 0.98));
  m.colorNode = hazed(lit(wetted(colour.mul(tint) as V3, n.y as F, 0.8), n, sunlight()));
  return m;
}

export type Cover = Awaited<ReturnType<typeof makeCover>>;
type Samples = readonly [number, number, number, number];
export async function makeCover(world: World, picture: THREE.Texture, relief: THREE.Texture, wake: Wake) {
  const { layers, batches } = makeGrass(world, picture);
  const models = new GLTFLoader();
  const beds = new WaterPlants(world), stems = capacity(1.15, 40), herbs = capacity(0.83, 26), shrubs = capacity(2.6, 110);
  const pictures = new Map<string, Promise<THREE.Texture>>();
  function pictureFor(name: string) {
    let result = pictures.get(name);
    if (!result) {
      result = fetched('/floor/' + name + '.webp').then(map => {
        map.flipY = false; map.colorSpace = THREE.SRGBColorSpace;
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        return map;
      });
      pictures.set(name, result);
    }
    return result;
  }
  async function load(name: string, count: number, surface: Surface = 'plant', atlas?: string) {
    const [file, map] = await Promise.all([bytes('/floor/' + name + '.glb').then(b => models.parseAsync(b, '')),
      atlas ? pictureFor(atlas) : undefined]);
    const parts: THREE.BufferGeometry[] = [];
    file.scene.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      const g = o.geometry as THREE.BufferGeometry;
      // Bark and leaves share a draw. The pack leaves the alpha lane free.
      if (surface === 'plant' && map && o.material.name.endsWith('_bark')) {
        const color = g.getAttribute('color');
        for (let i = 0; i < color.count; i++) color.setW(i, 0);
      }
      parts.push(g);
    });
    const g = parts.length === 1 ? parts[0]! : mergeGeometries(parts); g.computeBoundingBox();
    const batch = new Batch(g, material(world, relief, wake, surface, map, g.boundingBox!.max.y), count);
    batches.push(batch);
    return batch;
  }
  const [berry, fern, moss, lichen, sedge, reed, sweet, willow, juniper, mossy, stone, boulder, tall, tall2, fringe, pads, blooms, pads2] = await Promise.all([
    load('bilberry_0', herbs, 'plant', 'bilberry'), load('fern_0', herbs, 'plant', 'fern'),
    load('moss_0', herbs, 'mat', 'ground'), load('lichen_0', herbs, 'mat', 'ground'),
    load('shore_sedge_0', herbs), load('shore_reed_0', herbs), load('shore_meadowsweet_0_lod1', herbs),
    load('willow_0', shrubs, 'plant', 'willow'), load('juniper_0', shrubs, 'plant', 'juniper'),
    load('rock_moss_2', capacity(4.3, 120), 'stone', 'ground'),
    load('rock_5', capacity(1.43, 29), 'granite'), load('rock_2', capacity(4.3, 120), 'granite'),
    load('reed_0_lod1', stems, 'reed'), load('reed_1_lod1', stems, 'reed'), load('fensedge_0_lod1', stems, 'reed'),
    load('lily_0_lod1', stems, 'pad'), load('lily_1_lod1', stems, 'pad'), load('lily_2_lod1', stems, 'pad'),
  ]);
  layers.push({ step: 0.83, reach: 26, plant(x, y, z, biome, seed, d2) {
    const pick = (seed >>> 20) / 4096, turn = (seed & 65535) * 0.00009587;
    const size = 0.68 + (seed >>> 8 & 1023) * 0.00062, tone = 0.78 + (seed & 255) * 0.00155;
    const stand = Math.sin(x * 0.82 + z * 0.33) * Math.sin(z * 0.56 - x * 0.28);
    const lake = world.level(x, z);
    if (biome === 7 || (y - lake < 0.9 && biome !== 14)) {
      if (y - lake < 0.59 && pick < 0.61 + stand * 0.4) {
        if (d2 < 21 * 21) reed.put(x, y - 0.035, z, turn, size * 0.85, size * 0.8, tone * 1.18, 20);
      } else if (pick < 0.82) sedge.put(x, y - 0.04, z, turn, size, size, tone, 23);
      else if (pick < 0.9) sweet.put(x, y - 0.03, z, turn, size, size, tone, 24);
    } else if (biome === 2 || biome === 9) {
      if (pick < 0.37 + stand * 0.32) lichen.put(x, y - 0.02, z, turn, size * 0.66, size, tone * 0.43, 20);
      else if (pick > 0.76) berry.put(x, y, z, turn, size * 0.8, size, tone, 23);
    } else if (biome >= 4 && biome <= 6) {
      if (pick < 0.58) sedge.put(x, y - 0.04, z, turn, size, size, tone, 25);
      else moss.put(x, y, z, turn, size * 1.5, size, tone, 20);
    } else if (biome === 0 || biome === 1 || biome === 3) {
      if (pick < (biome === 1 ? 0.19 : 0.53) + stand * 0.34) berry.put(x, y, z, turn, size, size, tone, 23);
      else if (pick > (biome === 1 ? 0.44 : 0.87) + stand * 0.21) fern.put(x, y, z, turn, size * 1.18, size * 1.21, tone, 26);
      else moss.put(x, y - 0.026, z, turn, size * 1.03, size * 1.21, tone * 1.22, 21);
    }
  } }, { step: 2.6, reach: 110, wide: true, plant(x, y, z, biome, seed) {
    const pick = (seed >>> 20) / 4096, turn = (seed & 65535) * 0.00009587;
    const size = 0.66 + (seed >>> 8 & 1023) * 0.00077;
    if (biome === 7 || biome === 1 || biome === 6) {
      if (pick < (biome === 7 ? 0.49 : 0.18)) willow.put(x, y - 0.065, z, turn, size * 1.32, size * 1.36, 0.8, 100);
    } else if (biome === 0 || biome === 2 || biome === 3 || biome === 9) {
      if (pick < (biome === 0 ? 0.064 : 0.11)) juniper.put(x, y - 0.07, z, turn, size * 0.61, size * 1.23, 0.9, 110);
    }
  } });
  layers.push({ step: 1.43, reach: 29, plant(x, y, z, biome, seed) {
    const shore = biome === 7 || y - world.level(x, z) < 0.85;
    const density = shore ? 0.46 : biome === 14 ? 0.08 : biome <= 3 ? 0.075 : 0;
    if ((seed >>> 20) / 4096 >= density) return;
    const scale = 0.085 + ((seed >>> 10 & 1023) / 1024) ** 2 * (shore ? 0.37 : 0.71);
    stone.put(x, y - 0.075 * scale, z, (seed & 1023) * 0.006136, scale, scale, 0.9 + (seed & 255) * 0.002, 29);
  } }, { step: 4.3, reach: 120, wide: true, plant(x, y, z, biome, seed) {
    const density = biome === 7 ? 0.15 : biome <= 3 || biome === 9 ? 0.084 : 0;
    if ((seed >>> 20) / 4096 >= density) return;
    const scale = 0.5 + (seed >>> 10 & 1023) * 0.00092;
    const rock = biome <= 3 || (seed & 1) ? mossy : boulder;
    rock.put(x, y - 0.105 * scale, z, (seed & 1023) * 0.006136, scale * (0.48 + (seed & 255) * 0.0016), scale, 0.8, 120);
  } });
  layers.push({ step: 1.15, reach: 40, beds, plant(x, y, z, kind, seed) {
    const turn = (seed & 65535) * 0.00009587, size = 0.8 + (seed >>> 8 & 1023) * 0.00036, tone = 0.86 + (seed & 255) * 0.0012;
    if (kind === REED) (seed & 1 ? tall : tall2).put(x, y - 0.12, z, turn, size * 0.82, size, tone, 40);
    else if (kind === SEDGE) fringe.put(x, y - 0.08, z, turn, size * 0.9, size, tone, 40);
    else if (kind === LILY) ((seed >>> 3) % 5 === 0 ? blooms : seed & 1 ? pads : pads2).put(x, y + 0.03, z, turn, 1, size, tone, 40);
  } });
  const near = scatter(world, layers, batches), far = makeSwell(world, picture, relief, near.roots, beds);
  const mirrored = new Set([tall, tall2, fringe, stone, boulder, mossy, willow]);
  for (const b of batches) if (!mirrored.has(b)) b.mesh.layers.set(UNMIRRORED);
  let moved = 0, changed: Rect | undefined, rocks = world.rock.version;
  const metres = ([i0, j0, i1, j1]: Samples) => { const { cell } = world.header, m = (v: number) => v * cell - world.half; return [m(i0 - 1), m(j0 - 1), m(i1 + 1), m(j1 + 1)] as const; };
  /** Where the ground was moved by water, its plants are surveyed again once the hand rests. */
  const wet = (r: Samples) => { const is = dug(r); if (is) { moved = performance.now(); changed = changed ? [Math.min(r[0], changed[0]), Math.min(r[1], changed[1]), Math.max(r[2], changed[2]), Math.max(r[3], changed[3])] : [...r]; } return is; };
  near.group.add(far.mesh);
  /** Whether there is water by these samples, or there was. */
  const dug = ([i0, j0, i1, j1]: Samples) => {
    const { samples: n, lake: level } = world.header;
    for (let j = Math.max(j0 - 1, 0); j <= Math.min(j1 + 1, n - 1); j++) for (let i = Math.max(i0 - 1, 0); i <= Math.min(i1 + 1, n - 1); i++) { const k = j * n + i; if (Math.min(world.height[k]!, world.made[k]!) < Math.max(level, world.water[k]!)) return true; }
    return false;
  };
  return { ...near, beds: far.field, follow: (camera: THREE.PerspectiveCamera) => {
    // Water plants are surveyed again once the ground has been left alone for a moment.
    if (changed && performance.now() - moved > 300) { const area = beds.grow(changed); changed = undefined; if (area) { far.stir(area); near.stir(area); } }
    near.follow(camera); far.follow(camera);
  },
    /** The ground between samples i0, j0 and i1, j1 lies higher or lower. */
    shaped: (rect: Samples) => {
      near.stir(metres(rect));
      // On dry land the same things grow, however it lies, but for where rock comes through.
      if (wet(rect) || world.rock.version !== rocks) { rocks = world.rock.version; far.stir(metres(rect)); }
    },
    /** Something else may grow between these samples. */
    stir: (rect: Samples) => { near.stir(metres(rect)); wet(rect); far.stir(metres(rect)); } };
}
