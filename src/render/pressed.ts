// SPDX-License-Identifier: GPL-3.0-or-later
/** Plants that the player's vehicle, jet ski or feet lie on or went over, after the game's driven_press.gdshaderinc. For a plant further away it is one test. */
import * as THREE from 'three/webgpu';
import { texture, wgslFn } from 'three/tsl';
import { CELL, CELLS, LIES, RISES, SEEN, SIDE, type Pressed } from '../drive/pressed.ts';
import type { F, V2, V3 } from './light';
import { shared } from './shared.ts';

const map = new THREE.DataArrayTexture(new Float32Array(CELLS * CELLS * SIDE * SIDE * 2), CELLS, CELLS, SIDE * SIDE); map.format = THREE.RGFormat; map.type = THREE.FloatType; map.needsUpdate = true;
/** The middle on the ground and the way it points; half its width and length, the map's clock, and the height nothing stands above under a hull; its own height. */
const place = shared(new THREE.Vector4()), reach = shared(new THREE.Vector4()), high = shared(0), tiles = texture(map);

/** How far a stem lies when it is run over, and how far one beside the hull gives way, radians and metres; a pad goes under by this. */
const REED = 1.4, ASIDE = 0.85, ASIDE_M = 1.1, SINKS = 0.28;
const cell = wgslFn(/* wgsl */`
fn pressedCell(c: vec2i, tiles: texture_2d_array<f32>) -> vec2f { let slot = (c >> vec2u(5u)) & vec2i(${SIDE - 1}); return textureLoad(tiles, c & vec2i(${CELLS - 1}), slot.y * ${SIDE} + slot.x, 0).rg; }`);
const lie = wgslFn(/* wgsl */`
fn pressedLie(off: vec3f, root: vec3f, place: vec4f, reach: vec4f, high: f32, tiles: texture_2d_array<f32>) -> vec3f {
  let at = root.xz + off.xz; let way = at - place.xy; let tall = off.y;
  if (reach.y <= 0.0 || tall <= 0.0 || dot(way, way) > ${SEEN ** 2}.0) { return off; }
  // The track where it stands, or two sides of a blade would go different ways.
  let track = pressedCell(vec2i(floor(root.xz / ${CELL})), tiles); let lies = fract(track.y) * (1.0 - smoothstep(${LIES}.0, ${LIES + RISES}.0, reach.z - track.x));
  let turn = floor(track.y) * 6.283185 / 64.0; let give = min(tall, 1.0) * 0.45;
  var p = vec3f(off.x, tall * (1.0 - 0.9 * lies), off.z) + vec3f(cos(turn), 0.0, sin(turn)) * give * lies;
  if (abs(root.y - high) > 2.5) { return p; }
  // Beside it plants lean away, and bend down a hand's width before its side.
  let across = vec2f(-place.w, place.z); let side = dot(way, across); let past = abs(vec2f(side, dot(way, place.zw))) - reach.xy; let gap = max(past.x, past.y);
  let under = 1.0 - smoothstep(0.0, 0.3, gap); let beside = (1.0 - smoothstep(0.1, 0.8, gap)) * (1.0 - under); let aside = across * sign(side) * give * beside;
  p += vec3f(aside.x, -0.2 * tall * beside, aside.y);
  p.y = mix(p.y, min(p.y, 0.11 * min(tall, 1.0)), under);
  return p;
}`, [cell as never]);
/** The way and how hard a plant of the water is pushed, 0 to 1, a stem swinging back the other way round; in z how far the hull is over it. */
const push = wgslFn(/* wgsl */`
fn pressedPush(at: vec2f, grain: f32, floats: bool, place: vec4f, reach: vec4f, tiles: texture_2d_array<f32>) -> vec3f {
  let way = at - place.xy; if (reach.y <= 0.0 || dot(way, way) > ${SEEN ** 2}.0) { return vec3f(0.0); }
  let p = at / ${CELL} - 0.5; let c = vec2i(floor(p)); let f = fract(p); var sum = vec2f(0.0);
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1); let track = pressedCell(c + o, tiles); let age = max(reach.z - track.x, 0.0); if (age > 34.0) { continue; }
    let bent = mix(0.1, 0.35, grain); let left = select((1.0 - bent) * exp(-age * 0.9) * cos(age * 2.3) + bent * (1.0 - smoothstep(12.0, 32.0, age)), 1.0 - smoothstep(0.5, 2.6 + grain, age), floats);
    let turn = floor(track.y) * 6.283185 / 64.0; sum += vec2f(cos(turn), sin(turn)) * fract(track.y) * left * mix(1.0 - f.x, f.x, f32(o.x)) * mix(1.0 - f.y, f.y, f32(o.y));
  }
  // They give way outward beside the hull, before the bow ahead of it, and behind the stern they already rise.
  let across = vec2f(-place.w, place.z); let own = vec2f(dot(way, across), dot(way, place.zw)); let past = abs(own) - reach.xy; let gap = max(past.x, past.y); let under = 1.0 - smoothstep(-0.05, 0.3, gap);
  let out = own / (reach.xy * reach.xy); let aside = (across * out.x + place.zw * out.y) / max(length(out), 0.001);
  let beside = (1.0 - smoothstep(0.0, ${ASIDE_M}, gap)) * (1.0 - under) * smoothstep(-1.15, -0.7, own.y / reach.y);
  return vec3f(mix(mix(sum, aside * ${ASIDE / REED}, beside), place.zw, under), under);
}
fn pressedGrain(at: vec2f) -> f32 { return fract(sin(dot(floor(at * 4.0), vec2f(12.9898, 78.233))) * 43758.5453); }`, [cell as never]);
const reed = wgslFn(/* wgsl */`
fn pressedReed(off: vec3f, root: vec3f, tall: f32, rocks: vec2f, place: vec4f, reach: vec4f, tiles: texture_2d_array<f32>) -> vec3f {
  if (off.y <= 0.0) { return off; }
  let at = root.xz + off.xz; let felt = pressedPush(at, pressedGrain(root.xz), false, place, reach, tiles); let way = felt.xy * ${REED} + rocks; let lean = length(way); if (lean < 0.0001) { return off; }
  let bend = min(lean, 1.5) * min(off.y / max(tall, 0.01), 1.0); let aside = way / lean * sin(bend) * off.y; let up = cos(bend) * off.y;
  // Nothing stands up through the hull.
  return vec3f(off.x + aside.x, mix(up, min(up, max(reach.w - root.y, 0.1)), felt.z), off.z + aside.y);
}`, [push as never]);
const pad = wgslFn(/* wgsl */`
fn pressedPad(at: vec3f, middle: vec2f, place: vec4f, reach: vec4f, tiles: texture_2d_array<f32>) -> vec3f {
  let felt = pressedPush(at.xz, pressedGrain(middle), true, place, reach, tiles);
  return at + vec3f(felt.x * 0.3, -${SINKS} * smoothstep(0.25, 1.0, min(length(felt.xy), 1.0)) - max(at.y - reach.w, 0.0) * felt.z, felt.y * 0.3);
}`, [push as never]);

type Call = (o: object) => V3;
/** A point of a plant of the ground, `off` its root. */
export const pressed = (off: V3, root: V3): V3 => (lie as unknown as Call)({ off, root, place, reach, high, tiles });
/** The same for a stem in the water, of a plant so tall, that waves lean by `rocks`. */
export const parted = (off: V3, root: V3, tall: F | number, rocks: V2): V3 => (reed as unknown as Call)({ off, root, tall, rocks, place, reach, tiles });
/** A point of a floating pad: under the hull, and back up behind it. */
export const dipped = (at: V3, middle: V2): V3 => (pad as unknown as Call)({ at, middle, place, reach, tiles });

export function showPressed(p: Pressed): void {
  place.value.set(p.x, p.z, p.ax, p.az); reach.value.set(p.wide, p.long, p.now, p.keel); high.value = p.y;
  if (map.image.data !== p.rows) { map.image.data = p.rows; map.needsUpdate = true; }
  if (p.changed.size) { for (const layer of p.changed) map.addLayerUpdate(layer); p.changed.clear(); map.needsUpdate = true; }
}
