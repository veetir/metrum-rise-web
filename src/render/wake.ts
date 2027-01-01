// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The waves a boat leaves, after the game's water_wake.gd and water_wake_waves.glsl: deep water, where a wave's frequency squared is g
 * times its wave number, so that long waves outrun short ones and a V opens behind a hull by itself. That needs |k| of the height, a
 * filter 17 cells wide done as three separable ones. The grid lies fixed on the world and repeats; its window follows the boat. It costs
 * the same whatever is ridden, and nothing once the waves have run out.
 */
import { HANDHELD } from '../ui/handheld.ts';
import * as THREE from 'three/webgpu';
import { sampler, screenCoordinate, texture, wgslFn } from 'three/tsl';
import { shared } from './shared.ts';
import type { World } from '../world/world';
import { MIDDLE, SIGNS, TAPS } from '../world/wake_filter';
import type { V2 } from './light';

/** Cells to a side, a power of two, their size, how many the window moves at a time, and how long the waves last after the last push. */
const CELLS = HANDHELD ? 256 : 512, CELL_M = 0.5, MOVE = 32, LASTS_S = 60, STEP_S = 1 / 60, STEPS_MOST = 3;
const PRESS = [2.5, 26] as const;

const load = (map: string, at: string) => `textureLoad(${map}, (${at}) & vec2i(${CELLS - 1}), 0)`;
/** `sum` of a texture's cells about `c`, along x or y, each by its three weights. */
const filtered = (map: string, lane: string, along: (i: number) => string) => 'var sum = vec3f(0.0);' + TAPS.map((t, i) => {
  const cell = (sign: string) => `vec3f(${load(map, `c ${sign} ${along(i)}`)}.${lane})`;
  return `\n  sum += (${i ? `${cell('+')} + ${cell('-')}` : cell('+')}) * vec3f(${t.map(n => n.toFixed(6)).join(', ')});`;
}).join('');
const across = wgslFn(/* wgsl */`
fn wakeAcross(at: vec2f, state: texture_2d<f32>) -> vec4f {
  let c = vec2i(at);
  ${filtered('state', 'r', i => `vec2i(${i}, 0)`)}
  return vec4f(sum, 0.0);
}`);
const onward = wgslFn(/* wgsl */`
fn wakeOn(at: vec2f, state: texture_2d<f32>, across: texture_2d<f32>, relief: texture_2d<f32>, hull: vec4f, power: vec2f, track: vec4f, splash: vec4f, falls: vec4f, corner: vec4f, land: vec3f) -> vec4f {
  let c = vec2i(at); let first = vec2i(corner.xy); let size = ${CELLS};
  // The cell of the world that this texel holds. What the window has moved onto starts level.
  let cell = first + ((c - first) & vec2i(size - 1)); let past = cell - vec2i(corner.zw);
  if (any(past < vec2i(0)) || any(past >= vec2i(size))) { return vec4f(0.0); }
  let here = ${load('state', 'c')};
  let e = ${load('state', 'c + vec2i(1, 0)')}; let w = ${load('state', 'c - vec2i(1, 0)')}; let s = ${load('state', 'c + vec2i(0, 1)')}; let n = ${load('state', 'c - vec2i(0, 1)')};
  let round = e.g + w.g + s.g + n.g;
  let dt = ${STEP_S.toFixed(6)}; let world = (vec2f(cell) + 0.5) * ${CELL_M};
  ${filtered('across', 'rgb', i => `vec2i(0, ${i})`)}
  let pull = 9.81 * (dot(sum, vec3f(${SIGNS.map(n => n.toFixed(1)).join(', ')})) - ${-MIDDLE} * here.r);
  // The hull presses the water down and as much comes up round it, so none is lost.
  let off = world - hull.xy; let own = vec2f(dot(off, hull.zw), dot(off, vec2f(-hull.w, hull.z))) / vec2f(1.35, 0.72); let q = dot(own, own);
  let fell = (world - splash.xy) / splash.w; let r = dot(fell, fell);
  var rising = here.g - dt * (pull + power.x * exp(-q) * (1.0 - q)) - splash.z * exp(-r) * (1.0 - r) + dt * 0.0032 * (round - 4.0 * here.g) / ${(CELL_M ** 2).toFixed(4)};
  // The window's edge and the shallows take the waves in.
  let inside = vec2f(min(cell - first, first + size - 1 - cell)); let edge = 1.0 - smoothstep(0.0, 40.0, min(inside.x, inside.y));
  let spot = clamp(vec2i((world + land.x) / land.y + 0.5), vec2i(0), vec2i(i32(land.z) - 1)); let ground = textureLoad(relief, spot, 0); let deep = ground.g - ground.r;
  let held = exp(-dt * (0.010 + 3.0 * edge * edge + 2.5 * (1.0 - smoothstep(0.15, 0.9, deep))));
  rising *= held; let height = (here.r + dt * rising) * select(1.0, held, held < 0.99);
  // White water: what the jet beats in along its track, where the spray of either side comes down, a splash, and crests too steep to stand.
  let way = track.zw - track.xy; let from_track = distance(world, track.xy + way * clamp(dot(world - track.xy, way) / max(dot(way, way), 1e-6), 0.0, 1.0));
  let hash = fract(sin(dot(vec2f(cell), vec2f(12.9898, 78.233))) * 43758.5453); let aside = dot(off, vec2f(-hull.w, hull.z)); let behind = dot(off, hull.zw) - falls.w;
  let landing = select(falls.x, falls.y, aside > 0.0) * exp(-pow((abs(aside) - falls.z) / 0.42, 2.0) - behind * behind / 0.8) * (0.35 + 0.65 * hash);
  let breaking = smoothstep(0.30, 0.75, length(vec2f(e.r - w.r, s.r - n.r))) * (0.4 + 0.5 * hash);
  let born = max(max(power.y * exp(-from_track * from_track / 0.34), landing), max(breaking, clamp(splash.z * 0.7, 0.0, 1.0) * exp(-0.6 * r)));
  // Thick foam goes quickly, its last threads slowly, and it spreads a little.
  let spread = here.b + 0.012 * (e.b + w.b + s.b + n.b - 4.0 * here.b);
  let froth = max(spread * exp(-dt * (0.13 + 0.75 * spread * spread)), born);
  return vec4f(height, rising, select(min(froth, 1.0), 0.0, froth < 0.02), 0.0);
}`);
const shown = wgslFn(/* wgsl */`
fn wakeShown(at: vec2f, state: texture_2d<f32>) -> vec4f {
  let c = vec2i(at); let here = ${load('state', 'c')};
  return vec4f(${load('state', 'c + vec2i(1, 0)')}.r - ${load('state', 'c - vec2i(1, 0)')}.r, ${load('state', 'c + vec2i(0, 1)')}.r - ${load('state', 'c - vec2i(0, 1)')}.r, here.b, here.r);
}`);
/** Slope along x and z over one metre, air and height at a place, smooth between the cells. */
const read = wgslFn(/* wgsl */`
fn wakeAt(p: vec2f, corner: vec4f, on: f32, map: texture_2d<f32>, look: sampler) -> vec4f {
  let q = p / ${CELL_M}; let inside = min(q - corner.xy, corner.xy + ${CELLS}.0 - q); let least = min(inside.x, inside.y);
  if (on < 0.5 || least < 0.0) { return vec4f(0.0); }
  let at = q - 0.5; let i = floor(at); let f = at - i;
  let w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0; let w1 = 2.0 / 3.0 - 0.5 * f * f * (2.0 - f); let w3 = f * f * f / 6.0; let w2 = 1.0 - w0 - w1 - w3;
  let near = w0 + w1; let far = w2 + w3; let a = (i + 0.5 - 1.0 + w1 / near) / ${CELLS}.0; let b = (i + 0.5 + 1.0 + w3 / far) / ${CELLS}.0;
  let s = near.y * (near.x * textureSampleLevel(map, look, a, 0.0) + far.x * textureSampleLevel(map, look, vec2f(b.x, a.y), 0.0))
    + far.y * (near.x * textureSampleLevel(map, look, vec2f(a.x, b.y), 0.0) + far.x * textureSampleLevel(map, look, b, 0.0));
  return s * smoothstep(0.0, 24.0, least);
}`);

const call = (f: unknown) => f as (o: object) => THREE.Node<'vec4'>;

export class Wake {
  private readonly states: readonly [THREE.RenderTarget, THREE.RenderTarget]; private readonly wide: THREE.RenderTarget; private readonly drawn: THREE.RenderTarget;
  private readonly steps: readonly { across: THREE.QuadMesh; onward: THREE.QuadMesh; shown: THREE.QuadMesh }[];
  /** The boat to be seen in the water beside it; w 0 when there is none. */
  readonly boat = shared(new THREE.Vector4());
  /** From the world to that boat: x across, y up, z to its bow. */
  readonly aboard = shared(new THREE.Matrix4());
  /** Where the hull is and the way it points; how hard it presses and beats air in; where its jet went; what fell in. */
  private readonly hull = shared(new THREE.Vector4(0, 0, 1, 0)); private readonly power = shared(new THREE.Vector2());
  private readonly track = shared(new THREE.Vector4()); private readonly fell = shared(new THREE.Vector4(0, 0, 0, 1));
  /** How hard spray comes down on its left and right, how far out, and how far behind its middle. */
  private readonly falls = shared(new THREE.Vector4());
  /** The window's first cell now, and before. */
  private readonly corner = shared(new THREE.Vector4(0, 0, 1e6, 1e6)); private readonly on = shared(0);
  private now: 0 | 1 = 0; private left = 0; private owed = 0; private fresh = true;

  constructor(world: World, relief: THREE.Texture) {
    const grid = (type: THREE.TextureDataType, filter: THREE.MagnificationTextureFilter) => {
      const t = new THREE.RenderTarget(CELLS, CELLS, { depthBuffer: false, type, format: THREE.RGBAFormat, minFilter: filter, magFilter: filter, generateMipmaps: false });
      t.texture.wrapS = t.texture.wrapT = THREE.RepeatWrapping; return t;
    };
    this.states = [grid(THREE.FloatType, THREE.NearestFilter), grid(THREE.FloatType, THREE.NearestFilter)];
    this.wide = grid(THREE.HalfFloatType, THREE.NearestFilter); this.drawn = grid(THREE.HalfFloatType, THREE.LinearFilter);
    const quad = (out: unknown) => { const m = new THREE.NodeMaterial(); m.fragmentNode = out as THREE.Node; m.depthTest = m.depthWrite = false; return new THREE.QuadMesh(m); };
    const at = screenCoordinate.xy, { cell, samples } = world.header, land = shared(new THREE.Vector3(world.half, cell, samples));
    this.steps = this.states.map(({ texture: t }) => ({
      across: quad(call(across)({ at, state: texture(t) })), shown: quad(call(shown)({ at, state: texture(t) })),
      onward: quad(call(onward)({ at, state: texture(t), across: texture(this.wide.texture), relief: texture(relief), hull: this.hull, power: this.power, track: this.track, splash: this.fell, falls: this.falls, corner: this.corner, land })),
    }));
  }

  /** Slope along x and z, air and height of the waves at a place. */
  at(p: V2): THREE.Node<'vec4'> { const map = texture(this.drawn.texture); return call(read)({ p, corner: this.corner, on: this.on, map, look: sampler(map) }); }

  /** Goes on with the hull here, its jet at `stern`; `worked` is how hard the jet beats the water, and `wet` false in the air. */
  lay(x: number, z: number, ax: number, az: number, stern: { x: number; z: number }, speed: number, worked: number, wet: boolean): void {
    const t = this.track.value, share = Math.min(Math.max((speed - 0.5) / 3.5, 0), 1), jumped = this.fresh || Math.hypot(t.z - stern.x, t.w - stern.z) > 4;
    this.hull.value.set(x, z, ax, az); this.fresh = false;
    this.power.value.set(wet ? PRESS[0] + (PRESS[1] - PRESS[0]) * Math.min(Math.abs(speed) / 12, 1) : 0, wet ? Math.min(worked, 1) * share * share * (3 - 2 * share) : 0);
    if (jumped) t.x = stern.x, t.y = stern.z;
    t.z = stern.x; t.w = stern.z;
    if (wet) this.left = LASTS_S;
  }
  /** Spray of the left and the right side comes down `out` metres from the middle and `behind` it. */
  fall(left: number, right: number, out: number, behind: number): void { this.falls.value.set(Math.min(left, 1), Math.min(right, 1), out, behind - 0.4); }
  /** Something came down on the water, `strength` 0 to 1. */
  splash(x: number, z: number, strength: number): void { this.fell.value.set(x, z, 1.6 * strength, 0.8 + 0.5 * strength); this.left = LASTS_S; }
  /** Leaves the waves to run out. */
  leave(): void { this.power.value.set(0, 0); this.falls.value.set(0, 0, 1, 0); this.boat.value.w = 0; this.fresh = true; }

  /** Draw both halves of the wave grid before the first ride. */
  warm(renderer: THREE.WebGPURenderer): void {
    this.left = 1; this.step(renderer, 2 * STEP_S);
    this.left = 0; this.on.value = 0; this.corner.value.set(0, 0, 1e6, 1e6);
  }

  step(renderer: THREE.WebGPURenderer, seconds: number): void {
    if (this.left <= 0) return;
    this.left -= seconds; this.owed = Math.min(this.owed + seconds, STEPS_MOST * STEP_S);
    const c = this.corner.value, h = this.hull.value;
    if (this.left <= 0) { this.on.value = 0; c.set(0, 0, 1e6, 1e6); return; }
    if (this.owed < STEP_S - 1e-6) return;
    const to = (v: number) => Math.round(v / (CELL_M * MOVE)) * MOVE - CELLS / 2, x = to(h.x), z = to(h.y);
    if (!this.on.value) c.z = c.w = 1e6; c.x = x; c.y = z; this.on.value = 1;
    const clears = renderer.autoClear, was = renderer.getRenderTarget(); renderer.autoClear = false;
    const run = (q: THREE.QuadMesh, into: THREE.RenderTarget) => { renderer.setRenderTarget(into); q.render(renderer); };
    for (; this.owed >= STEP_S - 1e-6; this.owed -= STEP_S) {
      run(this.steps[this.now]!.across, this.wide); const next = (1 - this.now) as 0 | 1;
      run(this.steps[this.now]!.onward, this.states[next]); this.now = next;
      c.z = x; c.w = z; this.fell.value.z = 0; const t = this.track.value; t.x = t.z; t.y = t.w;
    }
    run(this.steps[this.now]!.shown, this.drawn);
    renderer.setRenderTarget(was); renderer.autoClear = clears;
  }
}
