// SPDX-License-Identifier: GPL-3.0-or-later
/** All standing water in one mesh: rings about the eye for the lake, lifted by the same waves the hull
 *  feels, and the cells of the ponds above it. One mirror, at the lake's level, serves them all. */
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cos, dot, exp, float, Fn, fwidth, log2, max, min, mix, normalize, positionLocal, positionWorld, pow, reflect, reflector, screenSize, smoothstep, sin, sqrt, step, texture, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import type { World } from '../world/world';
import { Waters } from '../world/waters.ts';
import { WAVES } from '../world/waves';
import { foamAt } from './foam';
import { gridUv } from './ground';
import { noiseTexture } from './noise';
import { HANDHELD } from '../ui/handheld.ts';
import { SMALL, UNMIRRORED } from './scatter';
import { rippled } from './downwash';
import type { Wake } from './wake';
import { lit, daylight, gale, hazed, raining, rings, sunColour, sunlight, underClouds, time, toSun, type F, type V2, type V3 } from './light';

const RINGS = 180, SPOKES = 180, NEAREST_M = 0.8, FARTHEST_M = 3600;

/** `level` is x: metres over the lake, y: 1 for a pond, which stays where it is. */
function surface(world: World): THREE.BufferGeometry {
  const position: number[] = [0, 0, 0], level: number[] = [0, 0], index: number[] = [];
  for (let r = 0; r < RINGS; r++) {
    const radius = r === RINGS - 1 ? world.header.size * 1.6 + 400 : NEAREST_M * (FARTHEST_M / NEAREST_M) ** (r / (RINGS - 2));
    for (let s = 0; s < SPOKES; s++) {
      const a = (s / SPOKES) * Math.PI * 2;
      position.push(Math.cos(a) * radius, 0, Math.sin(a) * radius); level.push(0, 0);
      const b = 1 + r * SPOKES + s, c = 1 + r * SPOKES + ((s + 1) % SPOKES);
      if (r === 0) index.push(0, c, b); else index.push(b - SPOKES, c - SPOKES, b, c - SPOKES, c, b);
    }
  }
  // A cell with one wet corner is drawn whole; the bank hides what lies under it.
  const { samples: n, cell, lake } = world.header;
  const levelAt = (at: number) => Math.max(world.water[at]!, world.water[at + 1]!, world.water[at + n]!, world.water[at + n + 1]!);
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const y = levelAt(j * n + i);
    if (y < lake + 0.01) continue;
    const x = i * cell - world.half, z = j * cell - world.half, first = position.length / 3;
    while (i + 1 < n - 1 && levelAt(j * n + i + 1) === y) i++;
    const end = (i + 1) * cell - world.half;
    position.push(x, 0, z, x, 0, z + cell, end, 0, z, end, 0, z + cell);
    for (let k = 0; k < 4; k++) level.push(y - lake, 1);
    index.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setAttribute('level', new THREE.Float32BufferAttribute(level, 2)); g.setIndex(index);
  return g;
}

/** Tiling slopes of small wind waves, made at start. */
function ripples(): THREE.DataTexture {
  const side = 256, data = new Uint16Array(side * side * 4), half = THREE.DataUtils.toHalfFloat;
  let seed = 5; const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const waves = Array.from({ length: 34 }, () => {
    const long = 2 + Math.floor(random() ** 1.6 * 24), angle = 0.5 + (random() - 0.5) * 2.4;
    const x = Math.round(Math.cos(angle) * long), y = Math.round(Math.sin(angle) * long), k = Math.hypot(x, y) || 1;
    return { x, y, phase: random() * 6.283, slope: 0.5 / Math.sqrt(k) };
  });
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
    let sx = 0, sy = 0;
    for (const w of waves) {
      const c = Math.cos((w.x * i + w.y * j) / side * Math.PI * 2 + w.phase) * w.slope, k = Math.hypot(w.x, w.y) || 1;
      sx += c * w.x / k; sy += c * w.y / k;
    }
    data.set([half(sx * 0.35), half(sy * 0.35), 0, half(1)], (j * side + i) * 4);
  }
  const t = new THREE.DataTexture(data, side, side, THREE.RGBAFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

/** Metres over the ground from where `blur` below smears the mirror over more than twice the height of a hedge: 0.14 of the eye's height. */
const SMALL_M = 40;

export interface Lake { mesh: THREE.Object3D; /** What a phone does not mirror: too small to be told there. */ unseen: THREE.Object3D[]; /** The ground of these samples has changed. */ dug(rect: readonly [number, number, number, number]): void; follow(camera: THREE.PerspectiveCamera): void }

const LAYERS = [
  // tile m, strength, drift x, z in tiles a second, turn, and the pixel in metres over which its shape is lost
  [23, 0.045, -0.024, -0.010, 0.0, 0.7, 4], [8.3, 0.075, -0.065, -0.030, 0.62, 0.2, 1.3], [2.9, 0.075, -0.15, -0.10, -0.48, 0.05, 0.4],
] as const;
/** Mean square slope of one layer. */
const TILE_VARIANCE = 0.053;
/** How far apart the rings of the mesh lie, by their distance from the eye. */
const RING_STEP = (FARTHEST_M / NEAREST_M) ** (1 / (RINGS - 1)) - 1;

/** Height of the lake's long waves at a place. The mesh holds a wave while its rings lie close to each other; farther off only its slope is left. */
export function riding(at: V2): F {
  const reach = at.distance(cameraPosition.xz); let up = float(0) as F;
  for (const w of WAVES) {
    const long = 2 * Math.PI / Math.hypot(w.x, w.z) / RING_STEP;
    up = up.add(sin(at.x.mul(w.x).add(at.y.mul(w.z)).sub(time.mul(w.speed))).mul(w.height).mul(smoothstep(long / 4, long / 9, reach))) as F;
  }
  return up;
}

/** `beds` says how thick lilies stand, in its last channel. */
export function makeLake(world: World, relief: THREE.Texture, wake: Wake, beds: THREE.Texture, camera: THREE.Camera): Lake {
  const centre = uniform(new THREE.Vector2()), small = ripples(), still = world.header.lake;
  // A phone's is smaller and has no copies smaller still: each of those is a pass of its own, in every frame.
  const part = HANDHELD ? 0.25 : 0.5, mirror = reflector({ resolutionScale: part, bounces: false, generateMipmaps: !HANDHELD }), unseen: THREE.Object3D[] = [];
  if (HANDHELD) { const { reflector: glass } = mirror, draw = glass.updateBefore; glass.updateBefore = function (frame) { const out = unseen.filter(o => o.visible); for (const o of out) o.visible = false; try { return draw.call(this, frame); } finally { for (const o of out) o.visible = true; } }; }
  const { layers } = mirror.reflector.getVirtualCamera(camera); camera.layers.enable(UNMIRRORED); camera.layers.enable(SMALL); layers.set(0);
  mirror.target.rotateX(-Math.PI / 2); mirror.target.position.y = still;
  const own = attribute<'vec2'>('level', 'vec2'), pond = varying(own.y, 'vPond') as unknown as F;
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  m.positionNode = Fn(() => {
    const at = positionLocal.xz.add(centre.mul(float(1).sub(own.y))).toVar();
    const open = float(1).sub(own.y), reach = positionLocal.xz.length();
    let up = riding(at as unknown as V2);
    up = up.add(wake.at(at as unknown as V2).w.mul(smoothstep(45, 25, reach))) as F;
    return vec3(at.x, own.x.add(still).add(up.mul(open)), at.y);
  })();

  const at = positionWorld.xz as V2, off = positionWorld.sub(cameraPosition), view = normalize(off).negate() as V3;
  const pixel = fwidth(at).length().toVar() as unknown as F;
  const height = (p: V2) => texture(relief, gridUv(world, p)).r as unknown as F;
  const bed = height(at), depth = max(positionWorld.y.sub(still).sub(bed), 0).toVar() as unknown as F;
  // Gusts: fresh patches between calm lanes. A pond lies in the lee of its trees.
  const gust = texture(noiseTexture(), at.div(420).sub(vec2(0.0035, 0.0016).mul(time))).r.mul(0.6).add(texture(noiseTexture(), at.div(130).sub(vec2(0.009, 0.005).mul(time))).a.mul(0.4));
  const fresh = mix(mix(0.35, 1.15, smoothstep(0.32, 0.68, gust)), 0.3, pond);
  // Waves lie down over a shoal.
  const shoal = mix(0.12, 1, smoothstep(0.02, 0.9, depth)), wind = fresh.mul(gale.min(3)).mul(shoal).toVar();
  let tilt = vec2(0) as V2, lost = float(0) as F;
  const open = shoal.mul(float(1).sub(pond));
  for (const w of WAVES) {
    const k = Math.hypot(w.x, w.z), keep = smoothstep(Math.PI / k, 0.8 / k, pixel), steep = w.height * k;
    tilt = tilt.add(vec2(w.x, w.z).mul(cos(at.x.mul(w.x).add(at.y.mul(w.z)).sub(time.mul(w.speed))).mul(w.height).mul(keep).mul(open))) as V2;
    lost = lost.add(open.mul(open).mul(steep * steep / 2).mul(float(1).sub(keep.mul(keep)))) as F;
  }
  for (const [tile, strong, dx, dz, turn, from, to] of LAYERS) {
    const c = Math.cos(turn), s = Math.sin(turn), keep = smoothstep(to, from, pixel);
    const read = texture(small, vec2(at.x.mul(c).add(at.y.mul(s)), at.y.mul(c).sub(at.x.mul(s))).div(tile).add(vec2(dx, dz).mul(time))).rg;
    tilt = tilt.add(vec2(read.x.mul(c).sub(read.y.mul(s)), read.x.mul(s).add(read.y.mul(c))).mul(wind.mul(keep).mul(strong))) as V2;
    lost = lost.add(wind.mul(wind).mul(strong * strong * TILE_VARIANCE).mul(float(1).sub(keep.mul(keep)))) as F;
  }
  // Low waves run up the bank, one behind the other, and die in the last of the water.
  const rise = vec2(height(at.add(vec2(3, 0)) as V2).sub(height(at.sub(vec2(3, 0)) as V2)), height(at.add(vec2(0, 3)) as V2).sub(height(at.sub(vec2(0, 3)) as V2))).div(6);
  const wander = texture(noiseTexture(), at.div(38)).r.mul(9), surf = smoothstep(0, 0.06, depth).mul(smoothstep(0.55, 0.12, depth)).mul(smoothstep(0.6, 0.15, pixel)).mul(mix(1, 0.3, pond));
  const swash = sin(sqrt(depth).mul(26).add(time.mul(1.7)).add(wander)).mul(surf).toVar();
  tilt = tilt.add(normalize(rise.add(0.0001)).mul(swash).mul(0.06)) as V2;
  // A boat's waves, and the air its jet has beaten in.
  const left = wake.at(at).toVar() as unknown as THREE.Node<'vec4'>, crossing = left.xy.mul(shoal).mul(smoothstep(4, 1, pixel)).toVar() as unknown as V2, air = smoothstep(0.25, 1, left.z).toVar() as unknown as F;
  tilt = tilt.add(crossing) as V2; lost = lost.add(air.mul(0.03).add(crossing.length().min(0.5).mul(0.012)).pow(2)) as F;
  const beaten = rippled(positionWorld as V3, pixel).toVar() as unknown as V3; tilt = tilt.add(beaten.xy) as V2; lost = lost.add(beaten.z.mul(beaten.z).mul(4)) as F;
  // Rain rings it; past where they can be told apart it dulls it.
  const ring = rings(at).mul(smoothstep(0.06, 0.02, pixel)).toVar() as unknown as V3; tilt = tilt.add(ring.xy.mul(0.9)) as V2; lost = lost.add(raining.mul(0.0012)) as F;
  const slack = sqrt(lost).toVar() as unknown as F, bent = tilt.toVar() as unknown as V2;

  const normal = normalize(vec3(bent.x.negate(), 1, bent.y.negate())) as V3;
  // Waves too small for a pixel turn towards a low eye, so a ruffled lake mirrors less than a calm one.
  const facing = max(dot(normal, view), 0.02), rough = pow(float(1).sub(facing), exp(slack.mul(-2.69)).mul(5)).div(pow(slack, 1.5).mul(22.7).add(1));
  const strong = rough.mul(0.98).add(0.02).clamp(0, 1).toVar() as unknown as F;
  const back = reflect(view.negate(), normal), low = max(back.y, 0.015);
  const ray = normalize(vec3(back.x, low, back.z)).toVar() as unknown as V3;
  // Where the mirror's picture shows what stands `reach` off along the ray: the treetops low down, else the sky.
  // A boat close by stands where the ray passes it.
  const beside = wake.boat.xz.sub(at), flatly = max(dot(ray.xz, ray.xz), 0.01), passes = dot(beside, ray.xz).div(flatly), misses = beside.sub(ray.xz.mul(passes)).length();
  const boat = wake.boat.w.mul(step(0, passes)).mul(smoothstep(2.3, 1.5, misses)).mul(smoothstep(2.2, 1.5, ray.y.mul(passes))).toVar() as unknown as F;
  const reach = float(1).div(mix(float(1).div(float(24).div(low).clamp(24, 3000)), float(1).div(max(passes, 0.2)), boat));
  const seenAt = (dir: V3): V2 => {
    const p = positionWorld.add(dir.mul(reach)), c = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(p.x, float(2 * still).sub(p.y), p.z, 1)) as unknown as THREE.Node<'vec4'>;
    return vec2(float(0.5).sub(c.x.div(c.w).mul(0.5)), float(0.5).sub(c.y.div(c.w).mul(0.5))) as V2;
  };
  // Waves that are not drawn one by one smear the picture, mostly up and down.
  const uv0 = seenAt(ray).toVar() as unknown as V2, smear = slack.mul(1.1).add(0.003);
  const along = seenAt(normalize(ray.add(vec3(0, smear, 0))) as V3).sub(uv0).clamp(-0.12, 0.12).toVar() as unknown as V2;
  const blur = log2(max(along.length().mul(0.55).max(smear.mul(view.y).mul(0.7)).max(view.y.mul(0.15).mul(float(1).sub(boat.mul(0.7)))).mul(screenSize.y).mul(part), 1)).clamp(0, 5.5) as F;
  const tap = (k: number) => (mirror as unknown as THREE.TextureNode).sample(uv0.add(along.mul(k)) as V2).level(blur).rgb as V3;
  const picture = tap(-0.9).add(tap(-0.3)).add(tap(0.3)).add(tap(0.9)).mul(0.25).toVar() as unknown as V3;
  // By day the game takes much of the blue out of what a lake mirrors, leaning a little to green; bright clouds are held back.
  const grey = dot(picture, vec3(0.2126, 0.7152, 0.0722)), plain = vec3(0.92, 1.02, 0.99).mul(grey);
  const mirrored = mix(picture, plain, smoothstep(0.05, 0.4, toSun.y).mul(0.65)).mul(0.92).div(grey.mul(1.3).add(1));

  const spread = slack.mul(slack).mul(2).add(0.0006);
  const glint = sunColour.mul(exp(dot(ray, toSun).sub(1).div(spread)).mul(0.012).div(spread).min(14)).mul(sunlight()).mul(strong).mul(smoothstep(0, 0.02, toSun.y));
  // A cloud's shade alone: dark water shows no edge where a tree's shadow falls on it.
  const sun = underClouds.toVar() as unknown as F;
  // Brown water: the bed shows through the first metre or two of the lake, and the edge of a forest pond.
  const path = depth.mul(float(2).sub(view.y.mul(0.8)));
  const body = mix(vec3(0.046, 0.036, 0.016), vec3(0.005, 0.012, 0.024), smoothstep(0.2, 3, depth)).mul(mix(1, 0.45, pond)).mul(sun.mul(0.5).add(0.5)).mul(daylight);
  const aired = mix(body, vec3(0.075, 0.105, 0.100).mul(sun.mul(0.5).add(0.5)).mul(daylight), air.mul(0.6)) as V3;
  // The side of a boat's wave that leans to the sun, or away from the eye, shows bright low sky; the other is darker for it.
  const flat = off.xz.div(max(off.xz.length(), 0.01)).add(toSun.xz.div(max(toSun.xz.length(), 0.01)).mul(0.8)), lean = dot(crossing, flat).negate().toVar() as unknown as F;
  const relit = aired.mul(float(1).sub(smoothstep(0, 0.18, lean.negate()).mul(0.35))).add(vec3(0.040, 0.053, 0.070).mul(daylight).mul(float(1).sub(strong)).mul(smoothstep(0, 0.2, lean.add(crossing.length().mul(0.3)))));
  // Lily pads past where they stand one by one: matt leaves with water between them.
  const leaves = texture(beds, at.add(world.half).div(world.header.size)).level(pixel.div(2).log2().max(0.8)).a, speck = texture(noiseTexture(), at.div(11)).b.mul(0.6).add(texture(noiseTexture(), at.div(37)).r.mul(0.4));
  // Too small to tell apart, they are an even veil.
  const loose = mix(smoothstep(0.50, 0.58, speck.add(leaves.sub(0.5).mul(0.22))), 0.42, smoothstep(0.12, 0.7, pixel));
  const pad = smoothstep(0.1, 0.9, leaves).mul(loose).mul(smoothstep(20, 38, off.length())).mul(0.8).toVar() as unknown as F;
  // The film at the very edge wets the bank dark, and the low waves shade the bed they pass over.
  const film = smoothstep(0, 0.03, depth).mul(smoothstep(0.22, 0.04, depth)).mul(0.38);
  const cover = float(1).sub(exp(path.mul(mix(-0.85, -3.2, pond)))).add(film).add(swash.mul(0.10)).add(air.mul(0.5)).clamp(0, 1), inside = max(step(max(at.x.abs(), at.y.abs()), world.half), pond);
  const alpha = min(cover.add(strong).sub(cover.mul(strong)), 1);
  // White water lies on top of all of it.
  const foam = foamAt(at, left.z as F, time as F, pixel).toVar(), whitened = max(max(foam.x.mul(0.93), beaten.z.mul(3.3)), ring.z.mul(0.35)), froth = lit(vec3(mix(0.46, 0.84, foam.y)), normal, sun);
  const clear = mix(mix(relit.mul(cover), mirrored, strong).add(glint).div(max(alpha, 0.001)), lit(vec3(0.069, 0.095, 0.031), vec3(0, 1, 0) as V3, sun), pad);
  m.colorNode = hazed(mix(clear, froth, whitened) as V3);
  // The last centimetres thin out to a wet film.
  // Above the floor of a boat there is no water, however the waves stand.
  const aboard = wake.aboard.mul(vec4(positionWorld, 1)).xyz.toVar(), tapered = aboard.z.sub(0.3).max(0).div(1.35);
  const dry = wake.boat.w.mul(step(aboard.x.abs(), float(0.54).mul(float(1).sub(tapered.mul(tapered))).add(smoothstep(0.05, 0.25, aboard.y).mul(0.04)))).mul(step(-1.5, aboard.z)).mul(step(aboard.z, 1.6)).mul(step(0.09, aboard.y)).mul(step(aboard.y, 0.9));
  m.opacityNode = float(1).sub(dry).mul(max(max(alpha, pad), whitened)).mul(smoothstep(0, 0.05, depth)).mul(inside);

  const lake = new THREE.Mesh(surface(world), m), group = new THREE.Group();
  lake.frustumCulled = false; lake.renderOrder = 2;
  group.add(lake, mirror.target);
  // The mirror draws the land a second time, so both rest while no water can be seen.
  const waters = new Waters(world), frustum = new THREE.Frustum(), both = new THREE.Matrix4(), box = new THREE.Box3();
  const sees = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => { box.min.set(x0, y0, z0); box.max.set(x1, y1, z1); return frustum.intersectsBox(box); };
  return { mesh: group, unseen, dug: rect => waters.look(rect), follow: eye => {
    centre.value.set(eye.position.x, eye.position.z); frustum.setFromProjectionMatrix(both.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse), eye.coordinateSystem);
    group.visible = waters.some(sees);
    if (eye.position.y - world.ground(eye.position.x, eye.position.z) < SMALL_M) layers.enable(SMALL); else layers.disable(SMALL);
  } };
}
