// SPDX-License-Identifier: GPL-3.0-or-later
/** The builder's camera: it looks at a place on the ground and turns round it. */
import * as THREE from 'three/webgpu';
import type { World } from '../world/world';
import { held } from './fly.ts';

const down = (...keys: string[]) => Number(keys.some(k => held.has(k)));

export class Overlook {
  readonly pivot = new THREE.Vector3(); yaw = 0; pitch = -0.8; far = 150;
  private goal = 150; private readonly toward = new THREE.Vector3(); private readonly held = new THREE.Vector3(); private pulled = false; /** Under way to `toward` by itself. */ private led = false;
  private readonly caster = new THREE.Raycaster();
  private readonly camera: THREE.PerspectiveCamera; private readonly world: World;
  constructor(camera: THREE.PerspectiveCamera, world: World) { this.camera = camera; this.world = world; }

  /** Takes over from wherever the camera is. */
  begin(yaw: number, pitch: number): void {
    this.yaw = yaw; this.pitch = Math.min(Math.max(pitch, -1.5), -0.25);
    const seen = this.pick(0, 0);
    if (seen && seen.distanceTo(this.camera.position) < 500) { this.pivot.copy(seen); this.pitch = Math.min(pitch, -0.1); }
    else { const { x, z } = this.camera.position; this.pivot.set(x - Math.sin(yaw) * 120, 0, z - Math.cos(yaw) * 120); this.pivot.y = this.world.ground(this.pivot.x, this.pivot.z); }
    this.far = this.goal = Math.min(Math.max(this.camera.position.distanceTo(this.pivot), 25), 600);
  }

  /** Changes whenever the view does. */
  get seen(): string { const { x, y, z } = this.camera.position; return `${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)},${this.yaw.toFixed(3)}`; }

  /** From the eye through a point of the screen: where it starts, and its direction. */
  ray(x: number, y: number): [[number, number, number], [number, number, number]] {
    this.camera.updateMatrixWorld(); this.caster.setFromCamera(new THREE.Vector2(x, y), this.camera);
    const { origin: o, direction: d } = this.caster.ray; return [[o.x, o.y, o.z], [d.x, d.y, d.z]];
  }

  /** The ground under a point of the screen, -1 to 1 both ways. */
  pick(x: number, y: number): THREE.Vector3 | undefined {
    const [[ox, oy, oz], [dx, dy, dz]] = this.ray(x, y), o = { x: ox, y: oy, z: oz }, d = { x: dx, y: dy, z: dz }, over = (t: number) => o.y + d.y * t - Math.max(this.world.ground(o.x + d.x * t, o.z + d.z * t), this.world.level(o.x + d.x * t, o.z + d.z * t));
    let t = 0;
    for (let i = 0; i < 400 && t < this.camera.far; i++) {
      const h = over(t);
      if (h < 0.02) {
        let a = Math.max(t - 60, 0), b = t;
        if (over(a) < 0) a = 0;
        for (let k = 0; k < 24; k++) { const m = (a + b) / 2; if (over(m) > 0) a = m; else b = m; }
        return new THREE.Vector3(o.x + d.x * b, o.y + d.y * b, o.z + d.z * b);
      }
      t += Math.min(Math.max(h * 0.6, 0.05), 60);
    }
    return undefined;
  }

  /** How high the ground, or what is built on it, is there. */
  high(x: number, z: number): number { return Math.max(this.world.ground(x, z), this.world.level(x, z)); }
  /** Where a place on the ground is on the screen, -1 to 1 both ways; nothing when it is behind the eye. */
  project(x: number, z: number): [number, number] | undefined {
    this.camera.updateMatrixWorld(); const p = new THREE.Vector3(x, this.high(x, z), z).applyMatrix4(this.camera.matrixWorldInverse); if (p.z > -0.1) return undefined;
    p.applyMatrix4(this.camera.projectionMatrix); return [p.x, p.y];
  }

  /** Goes to a place and shows what is within so many metres of it. */
  goTo(x: number, z: number, around: number): void {
    this.pivot.set(x, Math.max(this.world.ground(x, z), this.world.level(x, z)), z); this.pulled = this.led = false;
    this.far = this.goal = around / Math.tan(this.camera.fov * Math.PI / 360) * 1.3; this.pitch = Math.min(this.pitch, -0.6);
  }

  turn(dx: number, dy: number): void { this.yaw -= dx * 0.005; this.pitch = Math.min(Math.max(this.pitch - dy * 0.005, -1.54), -0.06); }

  /** Moves the map with a finger that went so many pixels. */
  slide(dx: number, dy: number): void {
    const m = 2 * this.far * Math.tan(this.camera.fov * Math.PI / 360) / innerHeight, side = -dx * m, ahead = dy * m / Math.max(Math.sin(-this.pitch), 0.35), s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    this.pivot.x += c * side - s * ahead; this.pivot.z += -s * side - c * ahead; this.pulled = this.led = false;
  }
  /** Goes so many times farther off at once. */
  pinch(by: number): void { this.far = this.goal = Math.min(Math.max(this.far * by, 12), this.world.half * 1.5); this.pulled = this.led = false; }

  /** Two fingers take hold of the ground between them, -1 to 1 both ways; `twist` turns and draws nearer about that place. */
  grasp(x: number, y: number): void { const at = this.pick(x, y); this.held.copy(at && at.distanceTo(this.pivot) < this.far * 4 ? at : this.pivot); }
  twist(angle: number, by: number): void {
    const was = this.far, { pivot: p, held: h } = this; this.pinch(by); this.yaw += angle;
    const k = this.far / was, c = Math.cos(angle), s = Math.sin(angle), x = (p.x - h.x) * k, z = (p.z - h.z) * k; p.x = h.x + c * x + s * z; p.z = h.z - s * x + c * z;
  }

  /** In or out, holding what is under the pointer in place. */
  zoom(by: number, x: number, y: number): void {
    const under = by < 0 ? this.pick(x, y) : undefined;
    this.goal = Math.min(Math.max(this.goal * Math.exp(by), 12), this.world.half * 1.5);
    this.led = false; this.pulled = Boolean(under); if (under) this.toward.copy(under);
  }

  /** Glides until it looks at a place from so far off, unless the player moves it. */
  near(to: THREE.Vector3, far: number): void { this.goal = Math.max(far, 12); this.toward.copy(to); this.pulled = false; this.led = true; }

  /** Whether keys move the place it looks at. */
  get steered(): boolean { return down('KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight') > 0; }

  step(seconds: number): void {
    const ahead = down('KeyW', 'ArrowUp') - down('KeyS', 'ArrowDown'), side = down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft'), v = (this.far * 0.9 + 12) * seconds, { pivot } = this;
    pivot.x += (-Math.sin(this.yaw) * ahead + Math.cos(this.yaw) * side) * v; pivot.z += (-Math.cos(this.yaw) * ahead - Math.sin(this.yaw) * side) * v;
    const before = this.far; this.far += (this.goal - this.far) * (1 - Math.exp(-14 * seconds));
    if (ahead || side || this.pulled) this.led = false;
    if (this.led) { const k = 1 - Math.exp(-14 * seconds), dx = this.toward.x - pivot.x, dz = this.toward.z - pivot.z; pivot.x += dx * k; pivot.z += dz * k; if (Math.hypot(dx, dz) < 0.02) this.led = false; }
    if (this.pulled) { const k = 1 - this.far / before; pivot.x += (this.toward.x - pivot.x) * k; pivot.z += (this.toward.z - pivot.z) * k; }
    if (Math.abs(this.goal - this.far) < 0.01 * this.far) this.pulled = false;
    const { half } = this.world; pivot.x = Math.min(Math.max(pivot.x, -half), half); pivot.z = Math.min(Math.max(pivot.z, -half), half);
    pivot.y += (Math.max(this.world.ground(pivot.x, pivot.z), this.world.level(pivot.x, pivot.z)) - pivot.y) * (1 - Math.exp(-8 * seconds));
    this.put();
  }

  put(): void {
    const { camera: c, pivot: p } = this;
    c.rotation.set(this.pitch, this.yaw, 0, 'YXZ'); c.position.set(0, 0, this.far).applyEuler(c.rotation).add(p);
    c.position.y = Math.max(c.position.y, this.world.top(c.position.x, c.position.z) + 1.5);
  }
}
