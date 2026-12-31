// SPDX-License-Identifier: GPL-3.0-or-later
/** The sun's shadows: a map of four layers, each drawn again only when the sun, the land or the view has moved. */
import { HANDHELD } from '../ui/handheld.ts';
import * as THREE from 'three/webgpu';
import { abs, float, interleavedGradientNoise, max, screenCoordinate, select, smoothstep, texture, vec2, vec4 } from 'three/tsl';
import { drawAll } from './first.ts';
import { shared } from './shared.ts';
import { sunny, type F, type V3 } from './light';
import { DEEP, halves, LAYERS, PX, rests, slid, throws, windowAt, type P3 } from './windows.ts';

/** Up to this half width a layer shows the models themselves, past it their pictures and simplest shapes. */
const MODELS_M = HANDHELD ? 60 : 200;
// A phone cannot smooth between 32-bit depths, and three.js then leaves the map without a sampler.
const depth = new THREE.DepthTexture(PX, PX, HANDHELD ? THREE.UnsignedIntType : THREE.FloatType, undefined, undefined, undefined, THREE.LinearFilter, THREE.LinearFilter, undefined, undefined, LAYERS);
depth.compareFunction = THREE.LessEqualCompare; Object.assign(depth, { isArrayTexture: true });
const target = new THREE.RenderTarget(PX, PX, { depth: LAYERS, depthTexture: depth, format: THREE.RedFormat });
const matrices = Array.from({ length: LAYERS }, () => shared(new THREE.Matrix4())), modelled = shared(0);

/** Share of the straight sun at a place. What throws shadows itself leaves out what is within some metres sunward: `far` where pictures throw them, `near` where models do. */
export function reached(at: V3, far: number, near: number): F {
  const seen = matrices.map(m => (m.mul(vec4(at, 1)) as unknown as THREE.Node<'vec4'>).xyz as V3), edge = float(0.985).sub(interleavedGradientNoise(screenCoordinate.xy).mul(0.12));
  let p = seen[LAYERS - 1]!, layer = float(LAYERS - 1) as F;
  for (let i = LAYERS - 2; i >= 0; i--) { const q = seen[i]!, inside = max(abs(q.x), abs(q.y)).lessThan(edge); p = select(inside, q, p) as V3; layer = select(inside, float(i), layer) as F; }
  const st = vec2(p.x.mul(0.5).add(0.5), p.y.mul(-0.5).add(0.5)), z = p.z.sub(select(layer.lessThan(modelled), float(near), float(far)).div(2 * DEEP));
  const tap = (x: number, y: number) => texture(depth, st.add(vec2(x / PX, y / PX))).depth(layer.toInt()).compare(z) as unknown as F;
  const shade = tap(-0.9, -0.45).add(tap(0.45, -0.9)).add(tap(0.9, 0.45)).add(tap(-0.45, 0.9)).mul(0.25);
  return float(1).sub(shade.oneMinus().mul(smoothstep(1, 0.88, max(abs(p.x), abs(p.y))))) as F;
}

export type Throws = ReturnType<typeof throws>;
/** What throws shadows. `simple` is always whole; the meshes of `full` and `light` are filled by `cast` with what a window needs. */
export interface Casters { simple: THREE.Object3D; full: THREE.Object3D; light: THREE.Object3D; cast(into: Throws, light: boolean): void }

export class Shadows {
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2 * DEEP); private readonly look = new THREE.Vector3();
  private readonly simple = new THREE.Scene(); private readonly full = new THREE.Scene(); private readonly light = new THREE.Scene();
  private half: readonly number[] | undefined; private readonly drawn: P3[] = []; private readonly stale = new Array<boolean>(LAYERS).fill(true);
  private readonly from: readonly Casters[]; private readonly ground: (x: number, z: number) => number;
  constructor(from: readonly Casters[], ground: (x: number, z: number) => number) {
    this.from = from; this.ground = ground;
    for (const c of from) { this.simple.add(c.simple); this.full.add(c.full); this.light.add(c.light); }
  }
  /** A high first view never draws the two near layers. */
  async warm(renderer: THREE.WebGPURenderer, drawn: () => Promise<unknown>): Promise<void> {
    renderer.setRenderTarget(target, 0);
    try {
      for (const scene of [this.full, this.light, this.simple]) await drawAll(scene, () => renderer.render(scene, this.camera), drawn);
    } finally { renderer.setRenderTarget(null); this.stir(); }
  }
  /** What throws shadows, or the sun, has changed. */
  stir(): void { this.stale.fill(true); }
  /** Draws a layer that needs it, the sharpest first, or all of them. */
  step(renderer: THREE.WebGPURenderer, eye: THREE.Camera, sun: THREE.Vector3, all: boolean): void {
    if (sun.y <= 0 || !sunny()) return;
    const { x, y, z } = eye.position; eye.getWorldDirection(this.look);
    const { at, far } = rests([x, y, z], this.look.toArray(), this.ground), half = halves(far, this.half);
    if (half !== this.half) { this.half = half; this.stale.fill(true, 0, LAYERS - 1); }
    for (let i = 0; i < LAYERS; i++) {
      if (!this.stale[i] && !slid(at, this.drawn[i]!, half[i]!)) continue;
      this.stale[i] = false; this.drawn[i] = at; this.draw(renderer, i, at, half[i]!, sun);
      if (!all) return;
    }
  }
  private draw(renderer: THREE.WebGPURenderer, layer: number, at: P3, half: number, sun: THREE.Vector3): void {
    const way = sun.toArray(), w = windowAt(at, half, way), models = half <= MODELS_M, { camera } = this;
    camera.left = w.x - w.wide; camera.right = w.x + w.wide; camera.top = w.y + w.tall; camera.bottom = w.y - w.tall;
    const along = at[0] * sun.x + at[1] * sun.y + at[2] * sun.z;
    camera.position.copy(sun).multiplyScalar(DEEP + along); camera.lookAt(sun.x * along, sun.y * along, sun.z * along); camera.updateMatrixWorld(); camera.coordinateSystem = renderer.coordinateSystem; camera.updateProjectionMatrix();
    matrices[layer]!.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (layer === 0 || models) modelled.value = this.half!.filter(h => h <= MODELS_M).length;
    if (models) { const into = throws(w, way); for (const c of this.from) c.cast(into, layer > 0 || HANDHELD); }
    renderer.setRenderTarget(target, layer); renderer.render(!models ? this.simple : layer || HANDHELD ? this.light : this.full, camera); renderer.setRenderTarget(null);
  }
}
