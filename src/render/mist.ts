// SPDX-License-Identifier: GPL-3.0-or-later
/** Morning mist over the water. It is no picture laid over the others: each surface, and the sky, takes on what lies between it and the eye (`hazed` in light.ts). Adapted from the game's own (godot/scripts/shaders/weather_mist.glsl). */
import * as THREE from 'three/webgpu';
import { cameraPosition, float, sampler, texture, wgslFn } from 'three/tsl';
import { THICK, THINS_M, type MistMap } from '../world/mist.ts';
import { shared } from './shared.ts';
import type { F, V3 } from './light';

/** Which way it drifts, how thick it is now, and the glow it takes from a low sun. */
const drift = shared(new THREE.Vector2()), thick = shared(0), lake = shared(0), ceiling = shared(0), side = shared(257), half = shared(4096);
const picture = new THREE.DataTexture(new Uint16Array(2), 1, 1, THREE.RGFormat, THREE.HalfFloatType);
picture.minFilter = THREE.LinearMipmapLinearFilter; picture.magFilter = THREE.LinearFilter; picture.generateMipmaps = true;

/** Lays the map out for drawing; again after the land has changed. */
export function layMist(map: MistMap, level: number, reach: number): void {
  const { data } = map, all = picture.image.data!.length === data.length ? picture.image.data as Uint16Array : new Uint16Array(data.length);
  for (let i = 0; i < all.length; i++) all[i] = THREE.DataUtils.toHalfFloat(data[i]!);
  if (all !== picture.image.data) { picture.dispose(); picture.image = { data: all, width: map.side, height: map.side }; }
  picture.needsUpdate = true; side.value = map.side; half.value = reach; lake.value = level; ceiling.value = map.top + 5 * THINS_M;
}
export function setMist(much: number, blown: readonly [number, number]): void { thick.value = THICK * much; drift.value.set(blown[0] % 2048, blown[1] % 2048); }

const veil = wgslFn(/* wgsl */`
fn mistVeil(eyeAt: vec3f, place: vec3f, thick: f32, lake: f32, top: f32, drift: vec2f, half: f32, side: f32, map: texture_2d<f32>, mapS: sampler, banks: texture_2d<f32>, banksS: sampler, most: f32) -> f32 {
  if (thick <= 0.0) { return 0.0; }
  let a = eyeAt.y - lake; let b = place.y - lake; if (min(a, b) >= top) { return 0.0; }
  // The part of the way under the mist's ceiling.
  let way = place - eyeAt; var t0 = 0.0; var t1 = 1.0; let cut = (top - a) / select(way.y, 0.00001, abs(way.y) < 0.00001);
  if (a > top) { t0 = cut; } else if (b > top) { t1 = cut; }
  let long = length(way) * (t1 - t0); let parts = clamp(ceil(long / 90.0), 1.0, most); let part = long / parts;
  let mip = log2(max(part / 32.0, 1.0)); var sum = 0.0;
  for (var i = 0.0; i < parts; i += 1.0) {
    let s0 = mix(t0, t1, i / parts); let s1 = mix(t0, t1, (i + 1.0) / parts); let mid = eyeAt.xz + way.xz * (s0 + s1) * 0.5;
    let lies = textureSampleLevel(map, mapS, ((mid + half) / 32.0 + 0.5) / side, mip).rg; if (lies.r <= 0.001) { continue; }
    // Its thickness thins by e each 14 m over the water: the mean over the rise of this part, none of it under the water.
    let level = lies.g / lies.r; let y0 = a + way.y * s0 - level; let y1 = a + way.y * s1 - level; let low = min(y0, y1); let high = max(y0, y1); if (high <= 0.0) { continue; }
    let from0 = max(low, 0.0); let rise = high - from0; var mean = exp(-0.5 * (from0 + high) / ${THINS_M}.0);
    if (rise > 0.05) { mean = ${THINS_M}.0 * (exp(-from0 / ${THINS_M}.0) - exp(-high / ${THINS_M}.0)) / rise; }
    let above = select(1.0, rise / max(high - low, 0.001), low < 0.0);
    let bank = mix(0.35, 1.0, smoothstep(0.45, 0.85, textureSampleLevel(banks, banksS, (mid - drift) / 2048.0, 1.0).r));
    sum += lies.r * bank * above * mean * part;
  }
  return 1.0 - exp(-thick * sum);
}`) as unknown as (o: object) => F;
/** How much of what is at `place` the mist hides, found in `most` steps. `banks`: the clouds' own noise. */
export const misted = (place: V3, banks: THREE.Texture, most: number): F => { const map = texture(picture), noise = texture(banks); return veil({ eyeAt: cameraPosition, place, thick, lake, top: ceiling, drift, half, side, map, mapS: sampler(map), banks: noise, banksS: sampler(noise), most: float(most) }); };
