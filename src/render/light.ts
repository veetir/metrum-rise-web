// SPDX-License-Identifier: GPL-3.0-or-later
/** Sun, sky and haze: every surface is lit through here. */
import * as THREE from 'three/webgpu';
import { reached } from './shadows';
import { acos, cameraPosition, clamp, distance, dot, exp, float, floor, Fn, If, fract, max, min, mix, normalize, positionWorld, pow, reflect, smoothstep, sqrt, texture, varying, vec2, vec3, wgslFn } from 'three/tsl';
import { street, sunset } from './lamps';
import { misted } from './mist.ts';
import { shared } from './shared.ts';
import type { Node } from 'three/webgpu';
import { heaps, HEAPS_M, HEAPS_PX, HEAPS_TOP } from './heaps.ts';
import { noiseTexture } from './noise';
import { lightAt, type Air, type Light, type Rgb } from '../world/day.ts';
import { smooth, type Weather } from '../world/weather.ts';

export type V2 = Node<'vec2'>; export type V3 = Node<'vec3'>; export type F = Node<'float'>;

/** The one state of the light; `setHour` moves it and everything drawn follows. */
export const time = shared(0);
const toSun = shared(new THREE.Vector3(0, 1, 0));
const vector = () => shared(new THREE.Vector3());
const sunColour = vector(), skyFill = vector(), groundFill = vector(), gain = vector(), twilight = vector(), disc = vector(), hazeTone = vector(), mistTone = vector(), mistGlow = vector(), toMoon = vector();
const slice = shared(0), haze = shared(0), dull = shared(0), discSize = shared(0.005), haloSize = shared(0.1), halo = shared(0.2), moonlight = shared(0);
/** How far the stars are out, 0 to 1, and how far the sky has turned them about the pole. */
export const starlight = shared(0), skyTurn = shared(0);
/** The day's share of the light water and paint keep. */
export const daylight = shared(1);
export const cloudShade = vector(), cloudLit = vector();
export { sunColour };

const AIR_W = 32, AIR_H = 24, AIR_SLICES = 153;
const air = new THREE.DataTexture(new Uint16Array(AIR_W * AIR_H * AIR_SLICES * 4), AIR_W, AIR_H * AIR_SLICES, THREE.RGBAFormat, THREE.HalfFloatType);
air.minFilter = air.magFilter = THREE.LinearFilter;
const CLOUD_TILE = 512, CLOUD_CUBE = 64;
/** Where clouds stand (a tile of 8192 m) and what carves them. */
export const cloudMap = new THREE.DataTexture(new Uint8Array(CLOUD_TILE ** 2 * 4), CLOUD_TILE, CLOUD_TILE);
cloudMap.wrapS = cloudMap.wrapT = THREE.RepeatWrapping; cloudMap.minFilter = THREE.LinearMipmapLinearFilter; cloudMap.magFilter = THREE.LinearFilter; cloudMap.generateMipmaps = true;
export const cloudCube = new THREE.Data3DTexture(new Uint8Array(CLOUD_CUBE ** 3 * 4), CLOUD_CUBE, CLOUD_CUBE, CLOUD_CUBE);
cloudCube.wrapS = cloudCube.wrapT = cloudCube.wrapR = THREE.RepeatWrapping; cloudCube.minFilter = cloudCube.magFilter = THREE.LinearFilter;
/** Heights of the cloud tops over their base. */
export const heapMap = new THREE.DataTexture(new Uint16Array(HEAPS_PX ** 2), HEAPS_PX, HEAPS_PX, THREE.RedFormat, THREE.HalfFloatType);
heapMap.wrapS = heapMap.wrapT = THREE.RepeatWrapping; heapMap.minFilter = THREE.LinearMipmapLinearFilter; heapMap.magFilter = THREE.LinearFilter; heapMap.generateMipmaps = true;
/** Metres over the ground of the flat undersides. */
export const CLOUD_BASE = 1250;
/** Metres added to a place before looking up the clouds, and the ice above them. */
export const wind = shared(new THREE.Vector2()), high = shared(new THREE.Vector2());
/** Metres the clouds are cut lower by, less than none where they close to a roof; how closed that is; and the share of the high ice. */
export const lowered = shared(126), roof = shared(0), ice = shared(0.2);
/** The most of the sun that any place gets, and what the air of rain takes from sight in a metre. */
const through = shared(1), murk = shared(0); export const roofTone = vector();
/** How hard it rains, how wet the ground is, how full its hollows are, and the wind's clock. */
export const raining = shared(0), wet = shared(0), pools = shared(0), beat = shared(0), /** How plain a rainbow is. */ bow = shared(0);
/** Without it nothing throws a shadow. */
export const sunny = (): boolean => through.value > 0;
/** Where the grass leans, as far as a fair day's wind has it: 1 long. */
export const blows = shared(new THREE.Vector2(1, 0.4)), gale = shared(1);
/** The clouds and the wind of this moment. */
export function setAir(w: Weather): void {
  wind.value.set(...w.clouds); high.value.set(...w.high); ice.value = w.ice; gale.value = w.gale; raining.value = w.rain; wet.value = w.wet; pools.value = w.pools; beat.value = w.clock;
  // It stands about the point opposite the sun, so a high sun has it under the ground.
  const up = light ? light.height : 0; bow.value = w.bow * smooth(0, 3, up) * (1 - smooth(38, 42, up));
  const c = w.coverage, lean = 1.07 * Math.min(w.gale, 2) / Math.max(w.gale, 0.001); blows.value.set(w.wind[0] * lean, w.wind[1] * lean);
  lowered.value = c < 0.47 ? 126 + (0.47 - c) * 1350 : 126 - 1026 * ((c - 0.47) / 0.53) ** 1.5; roof.value = w.deck;
}

let tables: Air;
export async function loadAir(): Promise<void> {
  const get = async (name: string) => { const r = await fetch(`/sky/${name}`); if (!r.ok) throw new Error(`Could not load sky/${name}`); return r; };
  const [json, view, clouds] = await Promise.all([get('air.json').then(r => r.json() as Promise<Air>), get('air.bin').then(r => r.arrayBuffer()), get('clouds.bin').then(r => r.arrayBuffer())]);
  tables = json;
  (air.image.data as Uint16Array).set(new Uint16Array(view)); air.needsUpdate = true;
  heapMap.image.data = Uint16Array.from(heaps(), v => THREE.DataUtils.toHalfFloat(v)); heapMap.needsUpdate = true;
  const bytes = new Uint8Array(clouds), flat = CLOUD_TILE ** 2 * 4;
  (cloudMap.image.data as Uint8Array).set(bytes.subarray(0, flat)); cloudMap.needsUpdate = true;
  (cloudCube.image.data as Uint8Array).set(bytes.subarray(flat)); cloudCube.needsUpdate = true;
}

// The mid-morning light the surfaces were matched to the game in; other hours are shares of it.
const MATCHED = 10.483, SUN: Rgb = [1.36, 1.26, 1.09], SKY_FILL: Rgb = [0.31, 0.37, 0.43], GROUND_FILL: Rgb = [0.17, 0.18, 0.12], HAZE: Rgb = [0.66, 0.80, 0.95];
export let light: Light; const tint = new THREE.Vector3();
/** Sets the hour of the day, 0 to 24, in a weather. */
export function setHour(hour: number, w: Weather, renderer: THREE.WebGPURenderer): void {
  light = overcast(lightAt(hour, tables), w); const then = lightAt(MATCHED, tables), l = light;
  const share = (v: { value: THREE.Vector3 }, own: Rgb, a: Rgb, b: Rgb) => v.value.set(own[0] * a[0] / b[0], own[1] * a[1] / b[1], own[2] * a[2] / b[2]);
  sunset(l.height);
  toSun.value.set(...l.sun); share(sunColour, SUN, l.key, then.key); share(skyFill, SKY_FILL, l.fill, then.fill);
  const sum = (c: Rgb) => c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1, up = (d: Light) => sum(d.key) * Math.max(d.sun[1], 0) + sum(d.fill), bright = up(l) / up(then);
  groundFill.value.set(...GROUND_FILL).multiplyScalar(bright); daylight.value = bright;
  gain.value.set(...l.gain); twilight.value.set(...l.twilight); slice.value = l.slice; haze.value = l.haze; dull.value = l.dull;
  const rim = (d: Light, c: 0 | 1 | 2) => { const i = Math.floor(d.slice), v = (tables.horizon[i]![c] + (tables.horizon[i + 1]![c] - tables.horizon[i]![c]) * (d.slice - i)) * d.gain[c]; return v / (1 + 0.4 * v); };
  // A closed roof has one tone; it screens the air behind it (`_apply_deck_light` in scene_lighting.gd). What gets through it is the game's too (`_brightest_sun_through`).
  const at = Math.floor(l.slice), low = ([0, 1, 2] as const).map(c => (tables.horizon[at]![c] + (tables.horizon[at + 1]![c] - tables.horizon[at]![c]) * (l.slice - at)) * l.gain[c] + l.twilight[c]) as Rgb, { deck, rain } = w, bare = sum(low) * nightly(l);
  roofTone.value.set((0.58 - 0.35 * rain) * bare, (0.62 - 0.34 * rain) * bare, (0.67 - 0.35 * rain) * bare);
  const closed = 0.46 * deck + (0.73 - 0.46 * deck) * deck * 0.65; through.value = Math.max(Math.exp(-3 * w.depth * closed / Math.max(l.sun[1], 0.08)) - 0.02, 0) / 0.98; murk.value = 0.0011 * rain;
  hazeTone.value.set(HAZE[0] / rim(then, 0), HAZE[1] / rim(then, 1), HAZE[2] / rim(then, 2));
  if (deck > 0) {
    // Its light has no blue left, and the far land goes into the very tone the sky ends in.
    const fill = sum(skyFill.value.toArray()), { x, y, z } = roofTone.value;
    skyFill.value.lerp(tint.set(0.97 * fill, fill, 1.06 * fill), 0.75 * deck); groundFill.value.lerp(tint.set(0.165, 0.165, 0.15).multiplyScalar(bright), deck);
    hazeTone.value.lerp(tint.set(1 + 0.4 * x, 1 + 0.4 * y, 1 + 0.4 * z), deck);
  }
  // Mist has the one tone of the whole low sky, and glows towards a low sun.
  mistTone.value.set(low[0] / (1 + 0.4 * low[0]), low[1] / (1 + 0.4 * low[1]), low[2] / (1 + 0.4 * low[2])).multiply(hazeTone.value);
  mistGlow.value.copy(sunColour.value).multiplyScalar(0.6 * smooth(-1, 0, l.height) * (1 - smooth(0, 25, l.height)));
  disc.value.set(...l.disc); discSize.value = (l.discDeg * Math.PI) / 360; haloSize.value = (l.haloDeg * Math.PI) / 180; halo.value = l.halo;
  cloudShade.value.set(...l.cloudShade); cloudLit.value.set(...l.cloudLit); toMoon.value.set(...l.moon); moonlight.value = l.moonlight;
  starlight.value = Math.min(Math.max((-2 - l.height) / 2.6, 0), 1); skyTurn.value = (hour / 12) * Math.PI;
  renderer.toneMappingExposure = l.exposure / then.exposure;
}

/** A summer night's glow is in the sky itself: less of it comes through a roof than of the day. */
const nightly = (l: Light) => 0.55 + 0.45 * smooth(-6, 3, l.height);
/** The light under clouds: a roof takes the colour and the sun from them, and a thick or raining one darkens (weather_cloud_march.glsl). */
function overcast(l: Light, { deck, storm, rain }: Weather): Light {
  const grey = l.cloudShade[0] * 0.2126 + l.cloudShade[1] * 0.7152 + l.cloudShade[2] * 0.0722, dim = (1 - 0.76 * storm) * (1 - 0.35 * rain) * (1 - 0.18 * deck * smooth(0, 14, l.height)) * (1 + deck * (nightly(l) - 1));
  const each = (f: (c: 0 | 1 | 2) => number): Rgb => [f(0), f(1), f(2)], cloudShade = each(c => (l.cloudShade[c] + (grey - l.cloudShade[c]) * deck * 0.6) * dim);
  // The roof spreads what the sun gives it: more light from above than a blue sky has.
  const spread = 1 + deck * (0.45 - 0.35 * rain);
  return { ...l, cloudShade, cloudLit: each(c => cloudShade[c] + (l.cloudLit[c] - l.cloudShade[c]) * (1 - deck)), fill: each(c => l.fill[c] * spread), haze: l.haze * (1 - deck) };
}

/** Share of the sun that gets past the clouds; the same map the drawn clouds stand by. */
export const underClouds = varying(Fn(() => {
  const clear = float(1).toVar();
  If(toSun.y.greaterThan(.03).and(through.greaterThan(0)), () => {
    const p = positionWorld.xz.add(toSun.xz.div(max(toSun.y, 0.12)).mul(CLOUD_BASE + 250)).add(wind);
    const region = texture(cloudMap, p.div(65536).add(vec2(0.31, 0.67))).level(float(3)).r, less = lowered.sub(region.sub(0.5).mul(294).mul(float(1).sub(roof)));
    const thick = smoothstep(60, 480, texture(heapMap, p.div(HEAPS_M)).level(float(2)).r.mul(HEAPS_TOP).sub(less));
    clear.subAssign(thick.mul(0.72).mul(smoothstep(0.03, 0.2, toSun.y)));
  });
  return clear.mul(through);
})(), 'vClouds') as unknown as F;

/** Share of the sun that reaches `at`, 0 to 1; `far` and `near` as for shadows. */
export const sunlight = (at: V3 = positionWorld, far = 0, near = 0): F => Fn(() => {
  // At night and under a closed roof the shadow maps are at rest and the sun contributes nothing.
  const share = float(0).toVar();
  If(toSun.y.greaterThan(0).and(through.greaterThan(0)), () => { share.assign(reached(at, far, near).mul(underClouds)); });
  return share;
})() as F;

/** The one real lamp, the player's headlights: where it is with its strength, and the way it points. Its falloff is that of the game's lamps, which reach 60 m in a cone of 35 degrees. */
export const lamp = shared(new THREE.Vector4()), lampWay = vector();
export const lamplit = Fn(([normal]: [V3]) => {
  const light = vec3(0).toVar();
  If(lamp.w.greaterThan(0), () => {
    const to = lamp.xyz.sub(positionWorld) as V3, d2 = max(to.dot(to), 1), way = to.div(sqrt(d2)), rim = float(1).sub(way.dot(lampWay).negate()).div(1 - 0.81915), window = max(float(1).sub(d2.div(3600).pow(2)), 0);
    const cone = max(float(1).sub(rim.max(0).pow(3)), 0), falls = lamp.w.mul(cone).mul(cone).mul(window).mul(window).div(d2);
    // Light through leaves and grass shows on their far side too; bright spots are held back, as an eye does it.
    light.assign(vec3(1.07, 0.93, 0.68).mul(falls.div(falls.add(1))).mul(clamp(normal.dot(way).add(0.1), 0, 1)));
  });
  return light;
}) as unknown as (normal: V3) => V3;

/** How wet the rain has made what faces so far `up`: walls only run with it (weather_rain.gdshaderinc). */
export const damp = (up: F, porous: number | F = 1): F => wet.mul(mix(0.35, 1, smoothstep(0.2, 0.8, up))).mul(porous) as F;
/** Water fills the pores of soil and grass, and they darken. */
export const wetted = (albedo: V3, up: F = float(1), porous: number | F = 1): V3 => albedo.mul(float(1).sub(damp(up, porous).mul(0.45))) as V3;
/** Leaves darken less. */
export const drenched = (leaf: V3): V3 => leaf.mul(float(1).sub(wet.mul(0.28))) as V3;
/** Rings that drops make on water, as a slope, and the white of those striking just now; all in the wind's time. */
const ringing = wgslFn(/* wgsl */`
fn rings(at: vec2f, rain: f32, clock: f32) -> vec3f {
  if (rain <= 0.0) { return vec3f(0.0); }
  var slope = vec2f(0.0); var splash = 0.0;
  for (var layer = 0; layer < 2; layer++) {
    let p = at / 0.30 + f32(layer) * vec2f(0.5, 13.5); let cell = floor(p); let now = clock * 1.25 + dropHash(cell) * 64.0; let age = fract(now);
    let seed = cell + floor(now - 512.0 * floor(now / 512.0)) * vec2f(7.0, 3.0);
    if (dropHash(seed + 3.1) > 0.7 * rain) { continue; }
    let away = p - cell - 0.3 - 0.4 * vec2f(dropHash(seed + 11.7), dropHash(seed + 29.3)); let reach = length(away); let off = (reach - age * 0.25) / 0.022;
    slope += away / max(reach, 0.001) * off * exp(-off * off) * (1.0 - age) * (1.0 - age);
    splash = max(splash, (1.0 - smoothstep(0.0, 0.12, age)) * (1.0 - smoothstep(0.02, 0.05, reach)));
  }
  return vec3f(slope, splash);
}
fn dropHash(at: vec2f) -> f32 { let p = at - 512.0 * floor(at / 512.0); var q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`) as unknown as (o: object) => V3;
export const rings = (at: V2): V3 => ringing({ at, rain: raining, clock: beat });

/** What of the sky and the ground lights a thing in the air from all round. */
export const skyLight = mix(groundFill, skyFill, 0.7) as V3;
/** Sun and sky on a surface. */
export function ambient(albedo: V3, normal: V3, sun: F, shade: F = float(1)): V3 {
  const fill = mix(groundFill, skyFill, normal.y.mul(0.5).add(0.5)).mul(shade);
  // The eye loses colour as the light goes.
  const seen = mix(albedo, vec3(dot(albedo, vec3(0.2126, 0.7152, 0.0722))), dull);
  return seen.mul(sunColour.mul(max(dot(normal, toSun), 0)).mul(sun).add(fill).add(lamplit(normal))) as V3;
}

export function lit(albedo: V3, normal: V3, sun: F, shade: F = float(1)): V3 {
  return ambient(albedo, normal, sun, shade).add(albedo.mul(street(normal))) as V3;
}

/** A surface that also mirrors: a smooth one the sky, and dull ground under the horizon; a rough one only the light about it. `pale`: how much less blue it shows the sky, for round shapes that also mirror clouds. */
export function glossy(colour: V3, normal: V3, view: V3, rough: F, metal: F, sun: F, shade: F, pale = 0): V3 {
  const back = reflect(view.negate(), normal) as V3, gloss = float(1).sub(rough).pow(2);
  const clearly = mix(ambient(vec3(0.10, 0.12, 0.07) as V3, vec3(0, 1, 0) as V3, float(0.7) as F), sky(vec3(back.x, max(back.y, 0), back.z) as V3), smoothstep(-0.05, 0.08, back.y));
  const mirrored = mix(ambient(vec3(1) as V3, back, float(0) as F), clearly, smoothstep(0.3, 0.8, gloss));
  const above = pale ? mix(mirrored, vec3(dot(mirrored, vec3(0.3, 0.5, 0.2))), pale) : mirrored, share = mirrors(colour, normal, view, rough, metal), blaze = sunColour.mul(pow(max(dot(back, toSun), 0), mix(12, 320, gloss))).mul(gloss.mul(0.9)).mul(sun);
  return lit(colour, normal, sun, shade).mul(float(1).sub(metal)).mul(vec3(1).sub(share)).add(above.mul(share).mul(shade)).add(blaze) as V3;
}
/** The share of the light such a surface mirrors. */
export function mirrors(colour: V3, normal: V3, view: V3, rough: F, metal: F): V3 {
  const base = mix(vec3(0.04), colour, metal), gloss = float(1).sub(rough).pow(2);
  return base.add(max(vec3(gloss), base).sub(base).mul(pow(float(1).sub(max(dot(normal, view), 0)), 5))) as V3;
}

/** The sky along `dir` without its clouds, or the tone of a closed roof of them, before tone mapping: the baked air, twilight, and the haze about a low sun. */
export function sky(dir: V3): V3 {
  const flat = dir.xz.div(max(dir.xz.length(), 0.00001)), way = normalize(toSun.xz) as V2, high = sqrt(max(dir.y, 0));
  const size = vec2(AIR_W, AIR_H * AIR_SLICES), x = acos(clamp(dot(flat, way), -1, 1)).div(Math.PI).mul(AIR_W - 1).add(0.5), y = high.mul(AIR_H - 1).add(0.5);
  const read = (s: F) => texture(air, vec2(x, y.add(s.mul(AIR_H))).div(size)).level(float(0)).rgb;
  const raw = mix(read(floor(slice) as F), read(floor(slice).add(1) as F), fract(slice)).mul(gain);
  const base = max(mix(vec3(dot(raw, vec3(0.2126, 0.7152, 0.0722))), raw, 1.25), raw.mul(0.2)).add(twilight.mul(float(1).sub(high.mul(0.55))));
  const ahead = max(dot(dir, toSun), 0), sunset = float(1).sub(smoothstep(0.035, 0.125, toSun.y)), toward = pow(ahead, 4);
  const belt = haze.mul(float(1).sub(smoothstep(0, mix(0.24, mix(0.13, 0.34, toward), sunset), dir.y))).mul(mix(1, mix(0.4, 1, toward), sunset));
  const core = smoothstep(0.982, 1, ahead), reach = ahead.mul(ahead).mul(float(1).sub(smoothstep(0.02, 0.22, dir.y)));
  const scatter = mix(mix(vec3(0.25, 0.038, 0.13), vec3(0.34, 0.17, 0.17), sunset), mix(vec3(1.35, 0.085, 0.009), vec3(1.35, 0.23, 0.035), sunset), reach).add(vec3(3.2, 0.83, 0.08).mul(core).mul(core));
  const taken = mix(vec3(0.72, 0.83, 1.0), mix(vec3(1.05, 1.15, 1.15), vec3(0.95, 1.40, 1.55), toward), sunset);
  const clear = base.mul(max(vec3(0.025), float(1).sub(taken.mul(belt)))).add(scatter.mul(belt));
  return mix(clear, roofTone, roof).mul(min(dir.y, 0).mul(0.65).add(1)) as V3;
}

/** The sun and the moon with the glow about them, to go over the sky. */
export function discs(dir: V3): V3 {
  const seen = smoothstep(-0.03, -0.005, dir.y);
  const angle = acos(clamp(dot(dir, toSun), -1, 1)), ring = pow(clamp(float(1).sub(angle.div(haloSize)), 0, 1), 8);
  const sun = disc.mul(float(1).sub(smoothstep(discSize.mul(0.82), discSize.mul(1.18), angle)).mul(1.25).add(ring.mul(halo)));
  const off = acos(clamp(dot(dir, toMoon), -1, 1)), size = 0.0062, side = dir.sub(toMoon.mul(dot(dir, toMoon))).div(size);
  const facing = side.sub(toMoon.mul(sqrt(max(float(1).sub(dot(side, side)), 0)))), phase = mix(0.015, 1, smoothstep(-0.08, 0.08, dot(facing, toSun)));
  // Its grey seas, and the yellow it takes low in the sky.
  const face = vec2(dot(side, normalize(vec3(toMoon.z, 0, toMoon.x.negate()))), side.y).mul(0.055).add(vec2(0.37, 0.18)), seas = mix(0.62, 1, smoothstep(0.38, 0.56, texture(noiseTexture(), face).level(float(0)).r));
  const moon = mix(vec3(1, 0.80, 0.55), vec3(0.92, 0.94, 1), smoothstep(0.02, 0.4, toMoon.y)).mul(moonlight).mul(float(1).sub(smoothstep(size * 0.85, size * 1.1, off)).mul(phase).mul(seas).mul(1.25).add(pow(clamp(float(1).sub(off.div(0.056)), 0, 1), 8).mul(0.05)));
  return sun.add(moon).mul(seen) as V3;
}
/** The bright disc alone, for what mirrors the sun. */
export const sunDisc = (dir: V3): V3 => sunColour.mul(smoothstep(0.99988, 0.99994, dot(dir, toSun))).mul(14) as V3;

/** Haze between the eye and `at`: it takes the colour of the sky low down behind it. */
export function hazed(colour: V3, at: V3 = positionWorld): V3 {
  const far = distance(at, cameraPosition).div(max(1, cameraPosition.y.div(900)));
  const amount = float(1).sub(exp(far.mul(murk.add(0.00004)).negate().sub(pow(max(far.sub(1500), 0).mul(0.0007), 2))));
  const dir = at.sub(cameraPosition), low = sky(normalize(vec3(dir.x, dir.xz.length().mul(0.03).add(0.001), dir.z)) as V3);
  return inMist(mix(colour, low.div(low.mul(0.4).add(1)).mul(hazeTone), amount) as V3);
}
/** How much the morning's mist hides changes slowly: each corner of a mesh finds it, not each pixel. */
const veiled = varying(misted(positionWorld as V3, cloudMap, 3), 'vMist') as unknown as F;
/** Behind the morning's mist. `at`: for the sky, which has too few corners. */
export const inMist = (colour: V3, at?: V3): V3 => Fn(() => {
  const seen = colour.toVar(), share = at ? misted(at, cloudMap, 6).toVar() : veiled;
  If(share.greaterThan(0), () => { seen.assign(mix(seen, mistTone.add(mistGlow.mul(pow(max(dot(normalize((at ?? positionWorld).sub(cameraPosition)), toSun), 0), 8))), share)); });
  return seen;
})() as unknown as V3;
export { toSun };
