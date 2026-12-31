// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The smoke over the chimneys, as the game draws it (chimney_smoke.gdshader): a strip of puffs each, placed on the plume's path from the wind's clock, so
 * nothing is moved from here and a paused city holds it still. Which chimneys smoke, how much and how dark, the simulation says. All puffs are one batch.
 */
import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, cameraWorldMatrix, clamp, cos, cross, distance, dot, float, floor, fract, max, min, mix, normalize, positionGeometry, pow, round, sin, smoothstep, sqrt, step, texture, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { beat, blows, gale, hazed, skyLight, sunColour, toSun, underClouds, type F, type V2, type V3 } from './light';
import { noiseTexture } from './noise';
import { Chimneys, GREAT, HOME, PLUME, STRIDE, THIN } from '../sim/smoke.ts';

type V4 = THREE.Node<'vec4'>;
const PERIOD_S = 16384;
/** A plume's, thin smoke's and the great plume's: height gained, way downwind, width at the end, and the opening these are for, metres. */
const SIZES = [[54, 130, 26, 1.9], [6, 4.5, 2.6, 0.36], [115, 330, 60, 2.37]] as const;
/** A puff's life in seconds, how thick it is, how early it thins out. */
const BODIES = [[44, 1.3, 0.8], [7, 0.7, 1.2], [130, 2, 0.75]] as const;

export class Smoke {
  readonly mesh: THREE.Mesh; private readonly geometry = new THREE.InstancedBufferGeometry(); private buffer!: THREE.InstancedInterleavedBuffer; private readonly homes = uniform(0); readonly chimneys = new Chimneys();

  constructor() {
    const g = this.geometry; g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.room(64); g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, this.material()); this.mesh.frustumCulled = false; this.mesh.renderOrder = 7; this.mesh.visible = false;
  }
  private room(puffs: number): void {
    this.buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(puffs * STRIDE), STRIDE);
    for (const [name, size, at] of [['flue', 4, 0], ['fume', 4, 4], ['number', 1, 8]] as const) this.geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, size, at));
  }

  /** Once a frame. */
  step(eye: THREE.Vector3, day: number, hour: number): void {
    const { chimneys, geometry } = this, changed = chimneys.look(eye.x, eye.z, day, hour); this.homes.value = chimneys.share; if (!changed) return;
    if (chimneys.puffs > this.buffer.count) this.room(chimneys.puffs * 2);
    this.buffer.clearUpdateRanges(); this.buffer.addUpdateRange(0, chimneys.fill(this.buffer.array as Float32Array)); this.buffer.needsUpdate = true; geometry.instanceCount = chimneys.puffs; this.mesh.visible = chimneys.puffs > 0;
  }

  private material(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }); m.forceSinglePass = true;
    const flue = attribute<'vec4'>('flue', 'vec4'), fume = attribute<'vec4'>('fume', 'vec4'), number = attribute<'float'>('number', 'float'), top = flue.xyz, width = flue.w, seed = fume.z, kind = fume.w;
    const great = step(GREAT - 0.5, kind), thin = step(HOME - 0.5, kind).sub(great), pick = <T extends V3 | V4>(all: readonly T[]): T => mix(mix(all[0] as V3, all[1] as V3, thin), all[2] as V3, great) as unknown as T;
    const size = pick(SIZES.map(s => vec4(...s) as V4)), body = pick(BODIES.map(b => vec3(...b) as V3)), puffs = mix(PLUME.puffs, THIN.puffs, thin), fades = mix(vec2(PLUME.fades[0], PLUME.fades[1]), vec2(THIN.fades[0], THIN.fades[1]), thin);
    const strong = fume.x.mul(float(1).sub(smoothstep(fades.x, fades.y, distance(top, cameraPosition)))).mul(mix(1, this.homes, step(abs(kind.sub(HOME)), 0.5)));
    const scale = clamp(sqrt(width.div(size.w)), 0.5, 1.3), end = size.z.mul(scale);
    // A whole number of lives in one round of the wind's clock.
    const turn = beat.div(PERIOD_S).mul(round(float(PERIOD_S).div(body.x))).add(number.div(puffs)).add(seed), u = fract(turn), own = fract(sin(floor(turn).add(number.mul(0.618)).add(seed.mul(57)).mul(91.3458)).mul(47453.5453));
    const half = float(1).div(puffs), at = positionGeometry.y.mul(2).sub(1), side = positionGeometry.x, tip = max(u.add(at.mul(half)), 0), wander = own.sub(0.5).mul(0.5).mul(end);
    const wind = min(gale, 2), way = blows.div(max(blows.length(), 0.001)), rise = size.x.mul(scale).div(wind.mul(0.3).add(0.7)), drift = size.y.mul(scale).mul(wind);
    // The plume's middle at an age: it leaves upright and bends downwind.
    const path = (age: F): V3 => { const t = max(age, 0), along = drift.mul(pow(t, 1.7)), off = wander.mul(t); return top.add(vec3(way.x.mul(along).sub(way.y.mul(off)), rise.mul(t).mul(float(1.15).sub(t.mul(0.15))).add(off.mul(0.5)), way.y.mul(along).add(way.x.mul(off)))) as V3; };
    const breadth = (age: F): F => mix(width.mul(1.15), end, pow(clamp(age, 0, 1), 0.85)) as F;
    const middle = path(u as F), behind = path(max(u.sub(half), 0) as F), ahead = path(u.add(half) as F), tangent = normalize(ahead.sub(behind)), view = normalize(cameraPosition.sub(middle)), flat = cross(tangent, view), bare = float(1).sub(min(flat.length(), 1));
    const across = normalize(flat.add(cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz.mul(0.02))), wide = breadth(u as F), rim = breadth(tip as F), up = normalize(cross(view, across));
    // Seen along its own way a piece would fold to a line: it keeps its breadth on the screen.
    const place = mix(behind, ahead, positionGeometry.y).add(up.mul(at).mul(0.5).mul(wide).mul(bare).mul(smoothstep(0, half, u))).add(across.mul(side).mul(0.5).mul(rim));
    m.positionNode = mix(cameraPosition, place, step(0.0001, strong));
    const seen = varying(vec3(side, tip.sub(u).div(half), 1).mul(rim)) as unknown as V3, puff = varying(vec4(wide, ahead.sub(behind).length().mul(0.5).add(wide.mul(0.5).mul(bare)), own, u)) as unknown as V4;
    const sun = varying(vec3(dot(toSun, across), dot(toSun, up), dot(toSun, view))) as unknown as V3, rays = varying(sunColour.mul(0.62).mul(underClouds).mul(smoothstep(-0.02, 0.06, toSun.y))) as unknown as V3, about = varying(skyLight) as unknown as V3;
    const how = varying(vec4(fume.y, body.y.mul(strong), body.z, half)) as unknown as V4, close = varying(smoothstep(0.5, 3, distance(place, cameraPosition))) as unknown as F, veil = varying(hazed(vec3(0) as V3)) as unknown as V3, clear = varying(hazed(vec3(1) as V3).sub(hazed(vec3(0) as V3))) as unknown as V3;

    const q = seen.xy.div(seen.z), noise = (p: V2) => texture(noiseTexture(), p.div(4)).r.sub(0.5).div(1.7).add(0.5);
    // Metres over the puff's own width, so its eddies grow with it; each has its own.
    const p = vec2(q.x.mul(0.5).mul(seen.z), q.y.mul(puff.y)).div(puff.x).mul(2.3).add(vec2(puff.z.mul(211), puff.z.mul(97))) as V2, n = noise(p), age = clamp(puff.w.add(q.y.mul(how.w)), 0, 1), torn = smoothstep(0.02, 0.3, age).mul(0.9);
    const core = float(1).sub(q.x.mul(q.x)), cover = smoothstep(0.05, 1, core.add(n.sub(0.5).mul(2).mul(torn)).sub(torn.mul(0.35).mul(float(1).sub(core)))).mul(smoothstep(0, 0.25, core));
    // Neighbours' windows add up to one: the strip has no gaps and no beads. Laid over each other, two pieces cover what one would.
    const window = cos(clamp(q.y, -1, 1).mul(Math.PI / 2)), whole = clamp(how.y.mul(cover).mul(pow(float(1).sub(age), how.z)).mul(float(1).sub(smoothstep(0.8, 1, age))).mul(close), 0, 0.97);
    m.opacityNode = float(1).sub(pow(float(1).sub(whole), window.mul(window)));
    // The sky lights it from all round, the sun on the side turned to it and through its thin parts.
    const relief = noise(p.add(sun.xy.mul(0.35)) as V2).sub(n), lit = clamp(dot(vec2(q.x, 0.35), sun.xy).mul(0.45).add(0.55).add(sun.z.mul(0.15)).sub(relief.mul(1.6)), 0.05, 1.3), glow = pow(max(sun.z.negate(), 0), 6).mul(0.8).add(1);
    // Dark smoke greys as it thins, or its end would only deepen the sky's blue.
    const albedo = max(mix(vec3(0.94, 0.95, 0.96), vec3(0.075, 0.07, 0.068), pow(how.x, 0.6)), vec3(smoothstep(0.25, 0.9, age).mul(0.5)));
    m.colorNode = albedo.mul(about.mul(core.mul(0.14).add(0.86).sub(relief.mul(0.35))).add(rays.mul(lit).mul(glow))).mul(clear).add(veil); return m;
  }
}
