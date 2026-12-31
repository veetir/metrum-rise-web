// SPDX-License-Identifier: GPL-3.0-or-later
/** The player on foot: their body, the eye behind it and the figure that is seen, also on the way in and out of a door. */
import type * as THREE from 'three/webgpu';
import type { Figure } from '../render/figure';
import type { Shades } from '../render/shades';
import type { City, Near } from './city';
import type { Speaker } from './ears';
import { FootEye } from './foot_eye';
import { Seat, type Stood } from './seat';
import { smoothstep } from './sums';
import { JOG, stepSound, WALK, Walker } from './walker';

const STEPS = ['', '_water', '_gravel', '_forest', '_grass'].map(k => `world.footstep${k}`), DOORS = ['car', 'truck', 'van', 'sweeper', 'heli'].flatMap(k => [`world.drive.door_${k}_open`, `world.drive.door_${k}_close`]);

/** Radians that the eye swings out from the side of something tall. */
const ASIDE = 0.35;

export class OnFoot {
  readonly walker: Walker; readonly eye: FootEye; readonly seat = new Seat(); figure: Figure;
  /** What they get into or out of, and the sound of its door. */ private on: Stood | undefined; private door = 'car'; private ajar = false;
  private readonly figures: readonly Figure[]; private readonly speaker: Speaker; private readonly shades: Shades;
  constructor(city: City, figures: readonly Figure[], speaker: Speaker, shades: Shades) {
    this.figures = figures; this.figure = figures[0]!; this.speaker = speaker; this.shades = shades; this.eye = new FootEye(city);
    this.walker = new Walker(city, () => { const { x, y, z } = this.walker; speaker.play(stepSound(city, x, y, z)); });
  }
  prepare(): void { this.speaker.prepare([...STEPS, ...DOORS]); }
  become(who: number): void { const { figure } = this; this.figure = this.figures[who]!; this.walker.strides = this.figure.strides; if (figure.object.visible) { figure.object.visible = false; this.figure.object.visible = true; } }

  stand(x: number, y: number, z: number, heading: number): void { this.walker.stand(x, y, z, heading); this.eye.begin(heading, this.walker.y); this.figure.object.visible = true; this.figure.fade(0); }
  hide(): void { this.figure.object.visible = false; this.shut(); }
  /** The door is shut at once, with nobody in it. */
  shut(): void { this.seat.clear(); this.figure.fade(0); this.ajar = false; }
  /** Where they get in or out, and what its door sounds like. */
  use(on: Stood, door: string): void { this.on = on; this.door = door; }

  /** One frame: the stick right and ahead as the eye looks, or to the door that they make for. */
  step(seconds: number, right: number, ahead: number, jog: boolean, cars: readonly Near[]): void {
    const { walker, eye, seat } = this, l = Math.max(Math.hypot(right, ahead), 1), s = Math.sin(eye.yaw), c = Math.cos(eye.yaw); let wx = (-s * ahead + c * right) / l, wz = (-c * ahead - s * right) / l;
    // Who takes the stick again does not want to get in.
    if (seat.phase === 'coming') { if (wx || wz) seat.cancel(); else { wx = seat.wayX; wz = seat.wayZ; } }
    if (!seat.holds) walker.advance(seconds, wx, wz, jog ? JOG : WALK, cars);
    this.eyeAt(seconds, wx !== 0 || wz !== 0);
  }
  private eyeAt(seconds: number, goes: boolean): void {
    const { walker, eye, seat, on } = this;
    // By something tall it stays outside, on the door's side.
    if (seat.busy && on && this.door !== 'car') eye.settle(on.heading + Math.sign(seat.door.start[0]) * ASIDE, seconds);
    if (!seat.holds || !on) { eye.follow(seconds, walker.x, walker.y, walker.z, walker.heading, goes); return; }
    const [x, z] = seat.beside(); eye.follow(seconds, x, on.y, z, on.heading, false);
  }
  /** Moves the door and who gets in or out; tells when they have just got in, or out. */
  tend(seconds: number): 'in' | 'out' | undefined {
    const { seat, walker } = this; if (!seat.busy && seat.open <= 0) return undefined;
    const entering = seat.phase === 'entering', done = seat.advance(seconds, walker.x, walker.y, walker.z, walker.heading), ajar = seat.open > 0;
    if (ajar !== this.ajar) { this.ajar = ajar; this.speaker.play(`world.drive.door_${this.door}_${ajar ? 'open' : 'close'}`); }
    if (!done) return undefined;
    this.figure.fade(0); return entering ? 'in' : 'out';
  }

  draw(seconds: number): void {
    const { walker: w, seat, figure, on } = this, { object } = figure; if (!object.visible) return;
    if (seat.holds && on) {
      const { at } = seat, c = Math.cos(on.heading), s = Math.sin(on.heading); object.position.set(on.x + at.x * c + at.z * s, on.y + at.y, on.z - at.x * s + at.z * c); object.rotation.set(0, on.heading + at.turn + Math.PI, 0);
      if (seat.door.clip) figure.act(seat.door.clip, seat.share); else { figure.walk(w, seconds); figure.fade(seat.share); }
    } else { object.position.set(w.x, w.y, w.z); object.rotation.set(0, w.heading + Math.PI, 0); figure.walk(w, seconds); }
    object.updateMatrixWorld(true); if (w.afloat > 0.5) return;
    // A clip moves the figure from beside the door to where it is placed.
    const p = object.position, out = seat.holds && seat.door.clip ? 1 - smoothstep(0.1, 0.6, seat.share) : 0; this.shades.add(p.x + (w.x - p.x) * out, p.y, p.z + (w.z - p.z) * out, object.rotation.y, 0.5, 1.78, 0.34, 0, seat.holds && !seat.door.clip ? 1 - seat.share : 1, -1, 1, 0.16);
  }
}
/** A place's camera, from another one's at `share` 0 to its own at 1. */
export function ease(camera: THREE.PerspectiveCamera, from: readonly number[], share: number): void {
  const { position: p, rotation: r } = camera, mix = (a: number, b: number) => a + (b - a) * share, turn = r.y - from[3]!;
  p.set(mix(from[0]!, p.x), mix(from[1]!, p.y), mix(from[2]!, p.z)); r.set(mix(from[4]!, r.x), from[3]! + Math.atan2(Math.sin(turn), Math.cos(turn)) * share, 0, 'YXZ'); camera.fov = mix(from[5]!, camera.fov);
}
