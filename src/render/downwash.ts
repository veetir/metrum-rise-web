// SPDX-License-Identifier: GPL-3.0-or-later
/** The wind under a flying helicopter: the air its rotor throws down runs outward along the ground, strongest about a rotor's radius from its middle. Plants, water and dry sand all read it here. */
import * as THREE from 'three/webgpu';
import { cos, dot, float, Fn, fract, If, length, max, min, sin, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { shared } from './shared.ts';
import type { F, V2, V3 } from './light';
import { noiseTexture } from './noise';

/** The rotor's hub, and how hard it blows, 0 to 1: 0 when none flies near the ground. */
export const rotor = shared(new THREE.Vector4()), rotorClock = shared(0);
const RADIUS = 5.2, REACH = 27, TILE = 6;

/** The outward wind at a place: its way, and its strength as the length. It runs out in uneven puffs. */
const wash = (at: V3): V2 => {
  const from = at.xz.sub(rotor.xz), away = length(from), below = rotor.y.sub(at.y), radii = away.div(RADIUS);
  // Above the disc the air it draws in only stirs the crowns beside it.
  const near = float(1).sub(smoothstep(6, 36, below)).mul(smoothstep(-9, 1.5, below)), ring = smoothstep(0, 0.8, radii).mul(min(float(2).div(max(radii, 0.01)), 1)).mul(float(1).sub(smoothstep(0.55 * REACH, REACH, away)));
  const puff = sin(away.mul(1.25).sub(rotorClock.mul(8)).add(sin(from.x.mul(0.53).sub(from.y.mul(0.37)).add(rotorClock.mul(1.9))).mul(0.7))).mul(0.38).add(0.62);
  return from.div(max(away, 0.01)).mul(rotor.w.mul(near).mul(ring).mul(puff)) as V2;
};
/** Quick shaking across the wind, -1 to 1, that neighbours take one after another. */
const flutter = (at: V3): F => sin(dot(at, vec3(2.1, 1.3, 1.7)).sub(rotorClock.mul(17))).mul(sin(dot(at, vec3(-0.9, 0.4, 1.1)).add(rotorClock.mul(11))).mul(0.4).add(0.6)) as F;
const beside = (w: V2) => vec2(w.y.negate(), w.x);
/** Asks for the wind only where a rotor turns: elsewhere it is one test. */
const blown = (none: V3, some: () => V3): V3 => Fn(() => { const out = none.toVar(); If(rotor.w.greaterThan(0), () => { out.assign(some()); }); return out; })() as unknown as V3;

/** Lays a blade or stem over: `off` is a point of it from its root, `out` along the ground and `up`. */
export const laidOver = (off: V3, root: V3): V3 => blown(off, () => {
  const w = wash(root).toVar() as unknown as V2, force = length(w), way = w.mul(1.15).add(beside(w).mul(0.22).mul(flutter(root))).toVar(), tip = max(length(way), 0.001), angle = min(tip, 1.42).toVar(), high = max(off.y, 0), flat = off.xz.mul(float(1).sub(force.mul(0.5))).add(way.div(tip).mul(high.mul(sin(angle))));
  return vec3(flat.x, min(off.y, 0).add(high.mul(cos(angle))), flat.y) as V3;
});
/** Pushes a point of a shrub, a hedge or a tree by its share of give: branch tips far, wood by the trunk not at all. */
export const pushed = (at: V3, give: F): V3 => blown(at, () => {
  const w = wash(at).toVar() as unknown as V2, much = max(give, 0).mul(1.8).div(max(give, 0).add(0.45)), aside = w.add(beside(w).mul(0.6).mul(flutter(at)));
  return at.add(vec3(aside.x, length(w).mul(-0.3), aside.y).mul(much)) as V3;
});
/** A pad floating at a place drifts out, rides the ripples and lifts at its edges. */
export const adrift = (at: V3): V3 => blown(at, () => {
  const w = wash(at).toVar() as unknown as V2, force = length(w), swell = sin(length(at.xz.sub(rotor.xz)).mul(2.5).sub(rotorClock.mul(9))).mul(0.5).add(0.5), edge = max(sin(dot(at.xz, vec2(9.7, 7.3)).sub(rotorClock.mul(13))), 0), aside = w.mul(0.34).add(beside(w).mul(0.1).mul(flutter(at)));
  return at.add(vec3(aside.x, force.mul(swell.mul(0.05).add(edge.mul(edge).mul(0.09))), aside.y)) as V3;
});
/** What it does to water: the slope of the ripples it drives outward, and the froth on their broken crests. `pixel`: metres. */
export const rippled = (at: V3, pixel: F): V3 => blown(vec3(0) as V3, () => {
  const w = wash(at).toVar() as unknown as V2, force = length(w).toVar(), way = w.div(max(force, 0.001)).toVar(), keep = float(1).sub(smoothstep(0.1, 0.35, pixel)), first = fract(rotorClock.mul(0.7)), second = fract(first.add(0.5));
  // One picture carried outward from two starts that take turns, so that nothing stretches.
  const map = (start: F, dx: number, dy: number) => texture(noiseTexture(), at.xz.sub(way.mul(3.6).mul(start)).div(TILE).add(vec2(dx, dy))).level(float(0)).rg.sub(0.5).mul(4).mul(float(1).sub(start.mul(2).sub(1).abs()));
  const read = map(first as F, 0, 0).add(map(second as F, 0.37, 0.71)).toVar(), along = way.mul(dot(read, way)), slope = along.mul(1.25).add(read.sub(along).mul(0.55)).toVar(), away = length(at.xz.sub(rotor.xz)).add(dot(slope, way).mul(0.8)), crest = sin(away.mul(2.5).sub(rotorClock.mul(9))).toVar();
  const froth = force.mul(smoothstep(-0.4, 1, crest).mul(slope.x.add(slope.y).mul(0.35).add(0.5).clamp(0, 1)).mul(0.085).add(0.02)), out = slope.add(way.mul(crest.mul(0.8).add(sin(away.mul(5.3).sub(rotorClock.mul(14))).mul(0.5)))).mul(force.mul(keep).mul(0.17));
  return vec3(out.x, out.y, froth) as V3;
});
