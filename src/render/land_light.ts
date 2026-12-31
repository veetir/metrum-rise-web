// SPDX-License-Identifier: GPL-3.0-or-later
/** Marks the building whose card is open by light, as the game does: it and the land it holds keep theirs, and all around them gets darker. By night the land is lit up as well. */
import * as THREE from 'three/webgpu';
import { bool, clamp, distance, dot, float, Fn, If, int, Loop, max, min, mix, screenUV, select, smoothstep, texture, uniform, uniformArray, vec4 } from 'three/tsl';
import { smooth } from '../world/weather.ts';

type Spot = readonly [number, number];
/** What the light is multiplied by, by day and by night; seconds it takes; metres between the land and its surroundings. */
const AROUND_DAY = 0.45, AROUND_NIGHT = 0.4, LAND_NIGHT = 2.4, FADE_S = 0.15, SOFT_M = 0.7;
/** The edges the picture takes. */
export const MOST = 96;

/** The edges of some outlines, x and z of both ends, and what holds them all. One drawn by hand may have more corners than there is room for: then it skips some. */
export function edgesOf(land: readonly (readonly Spot[])[]): { edges: [number, number, number, number][]; box: [number, number, number, number] } {
  const step = Math.max(Math.ceil(land.reduce((n, p) => n + p.length, 0) / (MOST - land.length)), 1), edges: [number, number, number, number][] = [], box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of land) for (let i = 0; i < p.length; i += step) {
    const [x, z] = p[i]!, [u, v] = p[i + step < p.length ? i + step : 0]!; edges.push([x, z, u, v]);
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], z); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], z);
  }
  return { edges, box };
}

type Color = THREE.Node<'vec4'>;
export class LandLight {
  on = false;
  private readonly edges = Array.from({ length: MOST }, () => new THREE.Vector4()); private readonly count = uniform(0, 'int'); private readonly box = uniform(new THREE.Vector4());
  private readonly land = uniform(1); private readonly around = uniform(1); private shown = 0;
  /** From the screen to metres from the eye, and the eye. */ private readonly back = uniform(new THREE.Matrix4()); private readonly eye = uniform(new THREE.Vector3());
  private readonly depth = new THREE.DepthTexture(1, 1);

  /** The finished picture is lit on its way to the screen: that takes no pass of its own, and next to nothing while no card is open. */
  constructor(renderer: THREE.WebGPURenderer) {
    (renderer as unknown as { _getFrameBufferTarget(): THREE.RenderTarget })._getFrameBufferTarget().depthTexture = this.depth;
    const output = THREE.RenderOutputNode.prototype as unknown as { setup(builder: unknown): unknown }, { setup } = output, lit = new WeakSet<object>(), light = (c: Color) => this.light(c);
    output.setup = function (this: { colorNode: Color; premultipliedAlpha: boolean }, builder) {
      // Leaves smooth their cut edges by alpha. The finished frame is not to be divided by it, or its tone darkens each such edge: plain to see before mist.
      this.premultipliedAlpha = false; if (!lit.has(this)) { lit.add(this); this.colorNode = light(this.colorNode); } return setup.call(this, builder);
    };
  }
  private light(picture: Color): Color {
    const { count, box, land, around, back, eye } = this, edges = uniformArray<'vec4'>(this.edges, 'vec4');
    return Fn(() => {
      const c = picture.toVar();
      If(count.greaterThan(0), () => {
        // A place comes from the depth of the picture, so what stands on the land belongs to it at any height.
        const seen = back.mul(vec4(screenUV.x.mul(2).sub(1), float(1).sub(screenUV.y.mul(2)), texture(this.depth, screenUV).r, 1)), at = seen.xz.div(seen.w).add(eye.xz).toVar();
        const nearest = float(SOFT_M).toVar(), inside = bool(false).toVar();
        If(at.x.greaterThan(box.x.sub(SOFT_M)).and(at.y.greaterThan(box.y.sub(SOFT_M))).and(at.x.lessThan(box.z.add(SOFT_M))).and(at.y.lessThan(box.w.add(SOFT_M))), () => {
          Loop({ start: int(0), end: count, type: 'int' }, ({ i }) => {
            const e = edges.element(i).toVar(), way = e.zw.sub(e.xy).toVar(), t = clamp(dot(at.sub(e.xy), way).div(max(dot(way, way), 1e-4)), 0, 1);
            nearest.assign(min(nearest, distance(at, e.xy.add(way.mul(t)))));
            If(e.y.greaterThan(at.y).xor(e.w.greaterThan(at.y)), () => { If(at.x.lessThan(e.x.add(way.x.mul(at.y.sub(e.y)).div(way.y))), () => { inside.assign(inside.not()); }); });
          });
        });
        c.rgb.mulAssign(mix(land, around, select(inside, float(0), smoothstep(0, SOFT_M, nearest))));
      });
      return c;
    })() as unknown as Color;
  }
  show(land: readonly (readonly Spot[])[]): void {
    const { edges, box } = edgesOf(land); if (!edges.length) { this.hide(); return; }
    edges.forEach((e, i) => this.edges[i]!.set(...e)); this.count.value = edges.length; this.box.value.set(...box); this.on = true;
  }
  hide(): void { this.on = false; this.count.value = 0; this.shown = 0; }
  /** Before each frame, once its camera stands. `sun`: its height, degrees. */
  step(seconds: number, sun: number, camera: THREE.PerspectiveCamera): void {
    if (!this.on) return;
    this.eye.value.setFromMatrixPosition(camera.matrixWorld); this.back.value.copy(camera.matrixWorld).setPosition(0, 0, 0).multiply(camera.projectionMatrixInverse);
    this.shown = Math.min(this.shown + seconds / FADE_S, 1); const night = 1 - smooth(-5, 5, sun);
    this.around.value = 1 + (AROUND_DAY + (AROUND_NIGHT - AROUND_DAY) * night - 1) * this.shown; this.land.value = 1 + (LAND_NIGHT - 1) * night * this.shown;
  }
}
