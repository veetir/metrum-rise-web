// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The shadow of the player's own vehicle. The shape itself is drawn small as the sun sees it, every frame, and a
 * patch on the ground looks up there what the sun does not reach. The patch lies on the plane the wheels stand on.
 */
import * as THREE from 'three/webgpu';
import { abs, float, length, max, min, modelWorldMatrix, positionLocal, smoothstep, texture, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { toSun, type F, type V3 } from './light';
import { darkened, GONE, LOWEST, patch } from './shades';
import { covers, ROOM } from './windows.ts';
import { HANDHELD } from '../ui/handheld.ts';

/** Dots across the picture of the shape. A phone's own screen shows no more of them, and smooths them only as it looks them up. */
const PX = HANDHELD ? 512 : 1024;
/** Metres the edge is softened over, and the rounding of the dark beneath. */
const SOFT = 0.022, ROUND = 0.4;
/** Metres above the wheels that the shadow still falls on. The vehicle itself is drawn after it. */
const OVER = 0.3;
/** The picture is taken from this far off. */
const OFF = 40;

export class OwnShade {
  readonly mesh: THREE.Mesh;
  private readonly target = new THREE.RenderTarget(PX, PX, { format: THREE.RedFormat, depthBuffer: false, samples: HANDHELD ? 0 : 4, generateMipmaps: !HANDHELD, minFilter: HANDHELD ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  private readonly scene = new THREE.Scene(); private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2 * OFF); private readonly from: { body: THREE.Mesh; cast: THREE.Mesh }[] = []; private kind = -1;
  private readonly seen = uniform(new THREE.Matrix4()); private readonly reach = uniform(new THREE.Vector4()); private readonly size = uniform(new THREE.Vector3(1, 1, 1)); private readonly wide = uniform(1); private readonly eye = uniform(new THREE.Vector3());
  private readonly way = new THREE.Vector3(); private readonly middle = new THREE.Vector3(); private readonly back = new THREE.Matrix4(); private high = 1;

  constructor() {
    const { reach, eye, size, seen } = this, m = patch(), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    // It hangs over kerbs and pavements, moved along the eye's own rays, and is looked up where those meet the ground.
    const flat = vec3(positionLocal.x.mul(reach.z).add(reach.x), 0, positionLocal.z.mul(reach.w).add(reach.y)) as V3, near = flat.add(eye.sub(flat).mul(min(float(OVER).div(max(eye.y, 0.01)), 0.5))) as V3;
    m.positionNode = near;
    const ray = varying(near).sub(eye) as V3, at = eye.add(ray.mul(eye.y.negate().div(min(ray.y, -0.0001)))) as V3, there = seen.mul(vec4(at, 1)) as unknown as THREE.Node<'vec4'>, st = vec2(there.x.mul(0.5).add(0.5), there.y.mul(-0.5).add(0.5)), soft = float(SOFT).div(this.wide.mul(2));
    const tap = (x: number, y: number) => texture(this.target.texture, st.add(vec2(x, y).mul(soft))).r as F, dark = tap(-0.9, -0.4).add(tap(0.4, -0.9)).add(tap(0.9, 0.4)).add(tap(-0.4, 0.9)).mul(0.25) as F;
    const q = abs(at.xz).sub(vec2(size.x, size.y).mul(0.5).sub(ROUND)), out = length(max(q, 0)).add(min(max(q.x, q.y), 0)).sub(ROUND), under = smoothstep(0.15, -0.45, out).mul(0.6).mul(size.z) as F;
    m.colorNode = darkened(modelWorldMatrix.mul(vec4(at, 1)).xyz as V3, dark, under, float(1) as F);
    this.mesh = new THREE.Mesh(g, m); this.mesh.renderOrder = 1; this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.visible = false;
  }
  /** A vehicle that may be driven; its shape is taken from `body` as that is drawn. */
  add(kind: number, body: THREE.Mesh): void {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false }); m.positionNode = (body.material as THREE.MeshBasicNodeMaterial).positionNode; m.colorNode = vec4(1);
    const cast = new THREE.Mesh(body.geometry, m); cast.frustumCulled = false; cast.matrixAutoUpdate = false; cast.visible = false; this.scene.add(cast); this.from[kind] = { body, cast };
  }
  /** Makes all of it ready, so that nothing is waited for on getting in. */
  async ready(renderer: THREE.WebGPURenderer): Promise<void> {
    for (const { body, cast } of this.from.filter(Boolean)) { cast.geometry = body.geometry; cast.visible = true; }
    renderer.setRenderTarget(this.target); const done = renderer.compileAsync(this.scene, this.camera); renderer.setRenderTarget(null); await done;
    for (const { cast } of this.from.filter(Boolean)) cast.visible = false;
  }
  hide(): void { this.mesh.visible = false; }
  /** The vehicle as it is drawn, and the ground it stands on. `upright` is 0 once it lies on its side. */
  follow(kind: number, whole: THREE.Matrix4, ground: THREE.Matrix4, { wide, high, long }: { wide: number; high: number; long: number }, upright: number): void {
    const lies = Math.max(wide, high); this.kind = kind; this.mesh.visible = true; this.mesh.matrix.copy(ground); this.mesh.matrixWorldNeedsUpdate = true;
    this.size.value.set(wide, long, upright); this.high = upright < 1 ? lies : high; this.wide.value = Math.hypot(upright < 1 ? lies * 2 : wide, high, long) / 2 + ROOM;
    const { cast } = this.from[kind]!; cast.matrix.copy(whole); cast.matrixWorldNeedsUpdate = true;
  }
  /** Draws the shape as the sun sees it now, for a view from `eye`. */
  draw(renderer: THREE.WebGPURenderer, eye: THREE.Vector3): void {
    if (!this.mesh.visible) return;
    const { camera, way, middle, mesh, back, wide: { value: half } } = this, sun = toSun.value, ground = mesh.matrix;
    back.copy(ground).invert(); this.eye.value.copy(eye).applyMatrix4(back);
    way.set(sun.x, Math.max(sun.y, LOWEST), sun.z).normalize(); middle.set(0, this.high / 2, 0).applyMatrix4(ground);
    camera.left = camera.bottom = -half; camera.right = camera.top = half; camera.position.copy(way).multiplyScalar(OFF).add(middle); camera.lookAt(middle); camera.updateMatrixWorld(); camera.coordinateSystem = renderer.coordinateSystem; camera.updateProjectionMatrix();
    // From the ground in the vehicle's own directions, where numbers are small enough to be exact.
    this.seen.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(ground);
    way.transformDirection(back); way.y = Math.max(way.y, 0.05); const { x, z, w, l } = covers(this.size.value.x, this.high, this.size.value.y, way); this.reach.value.set(x, z, w, l);
    if (sun.y < GONE) return;
    const { body, cast } = this.from[this.kind]!; cast.geometry = body.geometry; cast.visible = true;
    renderer.setRenderTarget(this.target); renderer.render(this.scene, camera); renderer.setRenderTarget(null); cast.visible = false;
  }
}
