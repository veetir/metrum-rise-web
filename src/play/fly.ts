// SPDX-License-Identifier: GPL-3.0-or-later
/** Flying over the map: keys move, dragging looks, the wheel goes in and out. */
import * as THREE from 'three/webgpu';
import type { World } from '../world/world';

export const held = new Set<string>();
addEventListener('keydown', e => { if (!e.metaKey && !e.ctrlKey) held.add(e.code); });
addEventListener('keyup', e => held.delete(e.code));
addEventListener('blur', () => held.clear());
const axis = (up: string[], down: string[]) => Number(up.some(k => held.has(k))) - Number(down.some(k => held.has(k)));

export class Fly {
  yaw = 0; pitch = 0; active = true;
  private readonly going = new THREE.Vector3();
  private zoom = 0;
  private readonly camera: THREE.PerspectiveCamera; private readonly world: World;
  constructor(camera: THREE.PerspectiveCamera, world: World, canvas: HTMLElement) {
    this.camera = camera; this.world = world;
    canvas.addEventListener('pointerdown', e => { if (!document.pointerLockElement) canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => {
      if (!e.buttons || !this.active) return;
      this.yaw -= e.movementX * 0.0032;
      this.pitch = Math.min(Math.max(this.pitch - e.movementY * 0.0032, -1.5), 1.3);
    });
    canvas.addEventListener('wheel', e => { e.preventDefault(); if (this.active) this.zoom -= e.deltaY * 0.004; }, { passive: false });
  }

  /** The game's saved view: a point looked at, a bearing, and how far off the eye stands. */
  view([x, y, z, yaw, pitch, far]: readonly [number, number, number, number, number, number]): void {
    this.yaw = yaw; this.pitch = pitch;
    this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
    this.camera.position.set(0, 0, far).applyEuler(this.camera.rotation).add(new THREE.Vector3(x, y, z));
  }

  step(seconds: number): void {
    const { camera } = this, over = Math.max(camera.position.y - this.world.ground(camera.position.x, camera.position.z), 2);
    this.yaw += axis(['KeyQ', 'ArrowLeft'], ['KeyE', 'ArrowRight']) * 1.3 * seconds;
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    const pace = (14 + over * 0.9) * (held.has('ShiftLeft') || held.has('ShiftRight') ? 3 : 1);
    const wanted = new THREE.Vector3(axis(['KeyD'], ['KeyA']), 0, axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp'])).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw).multiplyScalar(pace);
    wanted.y = axis(['KeyR'], ['KeyF']) * pace * 0.6;
    this.going.lerp(wanted, 1 - Math.exp(-9 * seconds));
    camera.position.addScaledVector(this.going, seconds);
    const in_ = this.zoom * (1 - Math.exp(-10 * seconds)); this.zoom -= in_;
    camera.position.addScaledVector(new THREE.Vector3(0, 0, -1).applyEuler(camera.rotation), in_ * over * 0.25);
    const edge = this.world.half + 200, p = camera.position;
    p.x = Math.min(Math.max(p.x, -edge), edge); p.z = Math.min(Math.max(p.z, -edge), edge);
    p.y = Math.min(Math.max(p.y, Math.max(this.world.top(p.x, p.z), this.world.level(p.x, p.z)) + 1.7), this.world.header.high + this.world.half * 1.5);
  }
}
