// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Bare granite, drawn as a skin of its own over the ground: squares of 8 m, each a metre lattice close by and coarser farther off, that
 * stand as high as `world/bedrock.ts` says. The stone is the game's `bedrock.gdshader`.
 */
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cross, dFdx, dFdy, float, length, max, mix, normalize, positionWorld, smoothstep, texture, varying, vec3, vec4, wgsl, wgslFn } from 'three/tsl';
import type { World } from '../world/world.ts';
import { hazed, lit, sunlight, type F, type V2, type V3 } from './light';

const BLOCK = 8, MOST = 8192, WINDOW = 2048;
/** Metres from the eye to where the rock of a map wider than the window ends. */
const REACH = 800;
/** Metres between points, and how far away each lattice gives way to the next. */
const LEVELS = [[1, 60], [2, 150], [4, 1e9]] as const;

/** Both ways of a square's lattice, each corner knowing its place in it. */
function lattice(step: number): THREE.InstancedBufferGeometry {
  const n = BLOCK / step, place: number[] = [], index: number[] = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) place.push(i * step, j * step);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1; if ((i + j) & 1) index.push(a, c, b, b, c, d); else index.push(a, c, d, a, d, b); }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(place.flatMap((v, k) => (k & 1 ? [v] : [v, 0])), 3)); g.setIndex(index);
  return g;
}

const read = wgsl(/* wgsl */`
fn rockRise(at: vec2i, rise: texture_2d<f32>) -> f32 {
  let b = textureLoad(rise, at & vec2i(${WINDOW - 1}), 0).rg;
  return (b.r + b.g * 256.0) * 0.255 - 1.0;
}`);
const soil = wgsl(/* wgsl */`
fn rockSoil(at: vec2f, cell: f32, relief: texture_2d<f32>) -> f32 {
  let most = vec2i(textureDimensions(relief)) - 1; let f = at / cell; let i = clamp(vec2i(floor(f)), vec2i(0), most - 1); let u = f - vec2f(i);
  let b = textureLoad(relief, i + vec2i(1, 0), 0).r; let c = textureLoad(relief, i + vec2i(0, 1), 0).r;
  if (u.x + u.y < 1.0) { return textureLoad(relief, i, 0).r * (1.0 - u.x - u.y) + b * u.x + c * u.y; }
  return textureLoad(relief, i + 1, 0).r * (u.x + u.y - 1.0) + c * (1.0 - u.x) + b * (1.0 - u.y);
}`);
/** A point of the lattice: its place in metres over the lake, and in w how far it stands over the soil. The metres are a little uneven, but not on the edge of a square. */
const point = wgsl(/* wgsl */`
fn rockPoint(at: vec2f, half: f32, cell: f32, relief: texture_2d<f32>, rise: texture_2d<f32>) -> vec4f {
  let q = vec2i(round(at)); var h = (u32(q.x) * 1597334677u) ^ (u32(q.y) * 3812015801u); h = (h ^ (h >> 16u)) * 2246822519u; h = h ^ (h >> 13u);
  let off = (vec2f(f32(h & 1023u), f32((h >> 10u) & 1023u)) / 1023.0 - 0.5) * 0.48;
  let p = at + select(vec2f(0.0), off, (q & vec2i(7)) != vec2i(0)); let up = rockRise(q, rise);
  return vec4f(p.x - half, rockSoil(p, cell, relief) + up, p.y - half, up);
}`, [read, soil]);
/** The same with the lattice melting into the next coarser one before it ends. */
const stand = wgslFn(/* wgsl */`
fn rockStand(at: vec2f, own: vec2f, step: f32, ends: f32, eye: vec3f, half: f32, cell: f32, relief: texture_2d<f32>, rise: texture_2d<f32>) -> vec4f {
  let here = rockPoint(at, half, cell, relief, rise); let odd = fract(own / (2.0 * step)) * 2.0 * step;
  let m = smoothstep(0.7 * ends, 0.95 * ends, length(vec3f(at.x - half - eye.x, eye.y, at.y - half - eye.z)));
  if (m == 0.0) { return here; }
  return mix(here, rockPoint(at - odd, half, cell, relief, rise), m);
}`, [point]);
const lean = wgslFn(/* wgsl */`
fn rockLean(at: vec2f, step: f32, cell: f32, relief: texture_2d<f32>, rise: texture_2d<f32>) -> vec3f {
  let q = vec2i(round(at)); let s = i32(step); let x = vec2f(step, 0.0); let z = vec2f(0.0, step);
  let dx = rockSoil(at - x, cell, relief) + rockRise(q - vec2i(s, 0), rise) - rockSoil(at + x, cell, relief) - rockRise(q + vec2i(s, 0), rise);
  let dz = rockSoil(at - z, cell, relief) + rockRise(q - vec2i(0, s), rise) - rockSoil(at + z, cell, relief) - rockRise(q + vec2i(0, s), rise);
  return normalize(vec3f(dx, 2.0 * step, dz));
}`, [read, soil]);

const hash = wgsl(/* wgsl */`
fn rockHash(p: vec2f) -> f32 {
  let c = bitcast<vec2u>(vec2i(p)); var h = (c.x * 0x27d4eb2du) ^ (c.y * 0x165667b1u);
  h = h ^ (h >> 15u); h = h * 0x2c1b3c6du; h = h ^ (h >> 12u); return f32(h & 65535u) / 65535.0;
}`);
const grain = wgsl(/* wgsl */`
fn rockGrain(p: vec2f) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rockHash(i), rockHash(i + vec2f(1.0, 0.0)), f.x), mix(rockHash(i + vec2f(0.0, 1.0)), rockHash(i + 1.0), f.x), f.y);
}`, [hash]);
const corner = wgsl(/* wgsl */`
fn rockCorner(cell: vec2f, d: vec2f) -> f32 {
  let x = rockHash(cell) * 2.0 - 1.0; let slope = normalize(vec2f(x - floor(x + 0.5), abs(x) - 0.5));
  var w = max(0.5 - dot(d, d), 0.0); w = w * w; return w * w * dot(d, slope);
}`, [hash]);
const stain = wgsl(/* wgsl */`
fn rockStain(p: vec2f) -> f32 {
  let cell = floor(p + (p.x + p.y) * 0.3660254); let d = p - cell + (cell.x + cell.y) * 0.21132487;
  let side = select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), d.x > d.y);
  return 0.5 + 44.0 * (rockCorner(cell, d) + rockCorner(cell + side, d - side + 0.21132487) + rockCorner(cell + 1.0, d - 0.57735027));
}`, [corner]);
const joint = wgsl(/* wgsl */`
fn rockJoint(across: f32, along: f32, spacing: f32, bend: f32, which: f32) -> f32 {
  let t = (across + bend) / spacing; let n = floor(t + 0.5);
  let d = abs(t - n - 0.56 * (rockHash(vec2f(n, which)) - 0.5)) * spacing;
  return d + 1.4 * (1.0 - smoothstep(0.30, 0.56, rockGrain(vec2f(along * 0.10 + 7.3 * n, 3.1 * n + which))));
}`, [grain]);
/** Colour of the stone and what lies on it at a place from above, `p`, and from the side it faces, and in w the height of its flakes and cushions in metres. `up` is over the soil, `over` over the lake, `wide` the width of a pixel. */
export const granite = wgslFn(/* wgsl */`
fn granite(p: vec2f, side: vec2f, up: f32, over: f32, wide: f32, far: f32) -> vec4f {
  let stone = vec3f(0.118, 0.125, 0.137);
  let crown = smoothstep(1.48, 2.60, up);
  let g = vec2f(dot(p, vec2f(0.868, 0.497)), dot(p, vec2f(-0.497, 0.868))); let q = vec2f(dot(side, vec2f(0.6, 0.8)), dot(side, vec2f(-0.8, 0.6)));
  let weathering = rockStain(g * vec2f(0.052, 0.11)); let broad = rockStain(g * vec2f(0.13, 0.29) + weathering * 0.57);
  // What is smaller than a pixel is not worked out.
  var streak = 0.5; var flakes = 0.5; var fleck = 0.5; var grit = 0.5;
  if (wide < 0.49) { streak = mix(rockStain(g * vec2f(0.23, 1.32) + broad * 0.51), 0.5, smoothstep(0.16, 0.49, wide)); }
  if (wide < 0.38) { flakes = mix(rockStain(p * 1.74 + streak * 0.34), 0.5, smoothstep(0.11, 0.38, wide)); }
  if (wide < 0.14) { fleck = mix(rockStain(q * 4.8 + flakes * 0.36), 0.5, smoothstep(0.05, 0.14, wide)); }
  if (wide < 0.064) { grit = mix(rockStain(side * 11.7 + fleck * 0.31), 0.5, smoothstep(0.018, 0.064, wide)); }
  // The rock splits along two sets of joints. Water, needles and moss gather in them.
  var gap = 9.0;
  if (wide < 0.6) {
    let bend = 2.6 * (weathering - 0.5) + 1.1 * (broad - 0.5) + 0.22 * (flakes - 0.5);
    gap = min(rockJoint(g.y, g.x, 8.5, 1.8 * bend, 11.0), rockJoint(g.x + 0.34 * g.y, g.y, 13.0, 2.2 * bend, 57.0));
  }
  let cracked = max(0.022 + 0.030 * streak, 0.75 * wide);
  let crack = (1.0 - smoothstep(0.45, 1.25, gap / cracked)) * min(1.0, 0.055 / cracked);
  var crystals = 0.0; var spots = 0.0;
  if (wide < 0.04) {
    let chips = rockGrain(side * 47.0 + grit * 0.58); var dust = 0.5; if (wide < 0.015) { dust = rockGrain(q * 127.0 + chips * 0.42); }
    let some = 1.0 - smoothstep(0.009, 0.04, wide); let fine = 1.0 - smoothstep(0.003, 0.015, wide);
    crystals = (chips - 0.5) * some * 0.56 + (dust - 0.5) * fine * 1.40;
    spots = smoothstep(0.65, 0.76, 0.52 * grit + 0.33 * chips + 0.15 * mix(0.5, dust, fine)) * some;
  }
  let lichen = smoothstep(0.52, 0.74, 0.28 * broad + 0.29 * flakes + 0.24 * fleck + 0.19 * grit + 0.06 * crystals);
  // The margin breaks into tongues of several sizes.
  let margin = up + (weathering - 0.5) * 0.47 + (broad - 0.5) * 0.28 + (flakes - 0.5) * 0.24 + (fleck - 0.5) * 0.16 + (grit - 0.5) * 0.08;
  let seams = 1.0 - smoothstep(0.04, 0.53, margin);
  let tongue = 0.08 + 0.55 * smoothstep(0.46, 0.74, 0.6 * broad + 0.4 * streak) * (1.0 - 0.6 * crown);
  let cushions = 1.0 - smoothstep(0.55, 1.0, (gap + 0.34 * (flakes - 0.5) + 0.20 * (fleck - 0.5)) / tongue);
  let dry = smoothstep(-0.15, 0.66, over + 0.12 * (flakes - 0.5)); let sunk = 1.0 - exp(-max(-over, 0.0) * 1.15);
  let washed = 1.0 - smoothstep(0.12, 1.02, over + 0.17 * (broad - 0.5));
  // Broad grey and red-grey bodies, not one paint.
  var base = mix(stone, vec3f(0.158, 0.146, 0.139), 0.70 * smoothstep(0.42, 0.66, 0.7 * weathering + 0.3 * streak));
  base = base * (0.66 + 0.34 * broad + 0.30 * flakes + 0.34 * streak + 0.31 * (grit - 0.5) + 0.27 * (fleck - 0.5));
  base = mix(base, vec3f(0.057, 0.062, 0.051), lichen * 0.72);
  base = base * (1.0 - 0.36 * (1.0 - smoothstep(0.24, 0.49, weathering * 0.65 + 0.21 * flakes + 0.14 * broad)));
  let crust = smoothstep(0.57, 0.71, 0.55 * fleck + 0.30 * flakes + 0.15 * grit) * smoothstep(0.38, 0.62, broad);
  base = mix(base, vec3f(0.205, 0.205, 0.197), 0.4 * crust);
  let litter = mix(vec3f(0.058, 0.044, 0.026), vec3f(0.104, 0.082, 0.048), grit); let moss = mix(vec3f(0.052, 0.058, 0.021), vec3f(0.128, 0.122, 0.043), 0.6 * fleck + 0.4 * grit);
  let cover = mix(litter, moss, smoothstep(0.34, 0.62, 0.55 * broad + 0.30 * streak + 0.15 * flakes));
  let creep = 1.0 - smoothstep(0.08, 0.28, margin - 0.09 * lichen);
  let cloth = max(max(creep, seams * 0.78), 0.92 * cushions) * dry;
  base = mix(base, cover, cloth) * (1.0 - 0.62 * crack * (1.0 - 0.5 * cloth));
  base = mix(base, stone * 1.08, washed * 0.34);
  base = base * (1.0 - smoothstep(90.0, 340.0, far) * (0.20 - 0.12 * broad));
  base = mix(base, vec3f(0.215, 0.21, 0.205), spots * 0.5 * (1.0 - cloth));
  base = base * clamp(1.0 + crystals, 0.24, 2.1) * mix(0.64, 1.0, dry);
  return vec4f(mix(base, vec3f(0.034, 0.039, 0.023), sunk), 0.050 * flakes + 0.018 * fleck + 0.005 * grit + cloth * (0.030 + 0.045 * fleck + 0.012 * grit));
}`, [stain, joint, grain]);
/** The two coordinates of a place that its surface faces most, so that no speckle is drawn out. */
export const facing = (at: V3, normal: V3): V2 => { const w = normal.abs(); return w.y.greaterThan(max(w.x, w.z)).select(at.xz, w.x.greaterThan(w.z).select(at.zy, at.xy)) as V2; };
const tilted = wgslFn(/* wgsl */`
fn rockTilted(normal: vec3f, ax: vec3f, ay: vec3f, hx: f32, hy: f32, share: f32) -> vec3f {
  let det = dot(ax, cross(ay, normal));
  return normalize(abs(det) * normal - share * sign(det) * (hx * cross(ay, normal) + hy * cross(normal, ax)));
}`);

export function makeBedrock(world: World, picture: THREE.Texture, relief: THREE.Texture) {
  const { rock, half, header: { cell, lake } } = world, group = new THREE.Group();
  const field = new Uint16Array(WINDOW * WINDOW);
  const rises = new THREE.DataTexture(new Uint8Array(field.buffer), WINDOW, WINDOW, THREE.RGFormat);
  rises.minFilter = rises.magFilter = THREE.NearestFilter; rises.unpackAlignment = 1; rises.needsUpdate = true;
  const whole = world.header.size <= WINDOW, reach = whole ? Infinity : REACH;
  let version = -1, cx = 0, cz = 0;

  const levels = LEVELS.map(([step, ends]) => {
    const g = lattice(step), buffer = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 2), 2);
    g.setAttribute('square', buffer);
    const own = attribute<'vec3'>('position', 'vec3').xz, at = own.add(attribute<'vec2'>('square', 'vec2'));
    const eye = cameraPosition.sub(vec3(0, lake + 8, 0)), maps = { half, cell, relief: texture(relief), rise: texture(rises) };
    const place = (stand as unknown as (o: object) => THREE.Node<'vec4'>)({ at, own, step, ends, eye, ...maps });
    const up = varying(place.w) as F, smoothNormal = varying((lean as unknown as (o: object) => V3)({ at, step, cell, relief: maps.relief, rise: maps.rise })) as V3;
    const ax = dFdx(positionWorld), ay = dFdy(positionWorld), facet = normalize(cross(ax, ay)), face = facet.mul(facet.y.sign()) as V3;
    const p = positionWorld.xz as V2, wide = max(length(ax), length(ay)) as F, over = positionWorld.y.sub(lake) as F;
    const stone = (granite as unknown as (o: object) => THREE.Node<'vec4'>)({ p, side: facing(positionWorld.sub(vec3(0, lake, 0)) as V3, smoothNormal), up, over, wide, far: positionWorld.distance(cameraPosition) }).toVar();
    // Backs stay polished; crowns and what the waves wash keep more of their edges.
    const hard = max(smoothstep(1.48, 2.6, up).mul(0.58), smoothstep(3.2, 0.7, over.abs()).mul(0.43)).add(0.26);
    const normal = (tilted as unknown as (o: object) => V3)({ normal: normalize(mix(normalize(smoothNormal), face, hard)), ax, ay, hx: dFdx(stone.w), hy: dFdy(stone.w), share: smoothstep(0.12, 0.03, wide) });
    const paint = texture(picture, positionWorld.xz.add(half).div(world.header.size)).rgb;
    const albedo = mix(paint.mul(paint), stone.rgb, smoothstep(0.0, 0.10, up.add(stone.w.sub(0.03)))) as V3;
    const m = new THREE.MeshBasicNodeMaterial();
    const away = place.xz.distance(cameraPosition.xz);
    m.positionNode = place.xyz.add(vec3(0, whole ? float(lake) : float(lake).sub(smoothstep(REACH - 100, REACH, away).mul(4)), 0)); m.fragmentNode = vec4(hazed(lit(albedo, normal, sunlight())), 1);
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; group.add(mesh);
    return { mesh, g, buffer, ends, count: 0 };
  });

  // Copy stone into a wrapping metre grid with a margin on all four sides.
  const squares = new Int32Array((WINDOW / BLOCK) ** 2);
  let count = 0;
  const gather = (x: number, z: number) => {
    cx = x; cz = z; version = rock.version; count = 0; field.fill(550);
    const i0 = Math.floor((x + half - WINDOW / 2) / BLOCK), j0 = Math.floor((z + half - WINDOW / 2) / BLOCK);
    for (let j = Math.max(0, j0); j < Math.min(j0 + WINDOW / BLOCK - (whole ? 0 : 1), rock.blocks); j++)
      for (let i = Math.max(0, i0); i < Math.min(i0 + WINDOW / BLOCK - (whole ? 0 : 1), rock.blocks); i++) {
        const k = j * rock.blocks + i;
        if (!rock.shows[k]) continue;
        squares[count++] = k;
        const values = rock.rise.get(k)!;
        for (let t = 0; t <= BLOCK; t++) {
          const row = ((j * BLOCK + t) % WINDOW) * WINDOW;
          for (let s = 0; s <= BLOCK; s++) field[row + (i * BLOCK + s) % WINDOW] = values[t * (BLOCK + 1) + s]!;
        }
      }
    rises.needsUpdate = true;
  };
  const view = new THREE.Matrix4(), frustum = new THREE.Frustum(), ball = new THREE.Sphere(new THREE.Vector3(), 8.5);
  const follow = (camera: THREE.PerspectiveCamera) => {
    const { x, y, z } = camera.position;
    group.visible = whole || y < world.header.high + 550;
    if (!group.visible) return;
    if (version !== rock.version || (!whole && Math.max(Math.abs(x - cx), Math.abs(z - cz)) > WINDOW / 2 - REACH - 2 * BLOCK)) gather(whole ? 0 : x, whole ? 0 : z);
    const eye = camera.position, drop = eye.y - lake - 8;
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
    for (let l = 0; l < levels.length; l++) levels[l]!.count = 0;
    for (let s = 0; s < count; s++) {
      const k = squares[s]!, i = k % rock.blocks, j = (k - i) / rock.blocks, x = i * BLOCK - half, z = j * BLOCK - half;
      if (Math.abs(x + 4 - eye.x) > reach + 4 || Math.abs(z + 4 - eye.z) > reach + 4) continue;
      ball.center.set(x + 4, world.ground(x + 4, z + 4) + 1, z + 4); if (!frustum.intersectsSphere(ball)) continue;
      const dx = Math.max(x - eye.x, eye.x - x - BLOCK, 0), dz = Math.max(z - eye.z, eye.z - z - BLOCK, 0), away = Math.sqrt(dx * dx + drop * drop + dz * dz);
      let l = 0; while (away >= levels[l]!.ends) l++;
      const to = levels[l]!; if (to.count === MOST) continue;
      const list = to.buffer.array as Float32Array; list[to.count * 2] = i * BLOCK; list[to.count * 2 + 1] = j * BLOCK; to.count++;
    }
    for (let l = 0; l < levels.length; l++) { const to = levels[l]!; to.g.instanceCount = to.count; to.mesh.visible = to.count > 0; if (to.count) { to.buffer.clearUpdateRanges(); to.buffer.addUpdateRange(0, to.count * 2); to.buffer.needsUpdate = true; } }
  };
  return { group, follow };
}
