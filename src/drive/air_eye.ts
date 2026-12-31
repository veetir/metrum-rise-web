// SPDX-License-Identifier: GPL-3.0-or-later
/** The eye behind the helicopter: looking down over the machine when slow, and over it at what is ahead when fast. */
import { height, type City } from './city.ts';
import { AHEAD, type Helicopter } from './helicopter.ts';
import { Look } from './look.ts';
import { clamp, eased, lerp, lerpTurn } from './sums.ts';

const START = 17, NEAR = 10, FAR = 60, PITCH = -0.2, FAST_PITCH = -0.1, HIGHEST = 0.1, AIM = 2.6, FAST_AIM = 3.9, VIEW = 60, WIDE = 16, WIDE_RATE = 2, TURN_FOLLOW = 3.2, RISE_RATE = 7, CLEAR = 1, OUT_RATE = 3;

export class AirEye extends Look {
  distance = START; private bearing = 0; private level = 0; private room = START; private readonly city: City;
  constructor(city: City) { super(); this.city = city; }
  begin(h: Helicopter): void { this.straight(); this.bearing = h.heading; this.level = h.y; this.room = this.distance; this.follow(0, h); }
  zoom(notches: number): void { this.distance = clamp(this.distance / 1.15 ** notches, NEAR, FAR); }
  /** Its distance as a share of the usual one, for the ears. */
  get reach(): number { return this.distance / START; }

  follow(seconds: number, h: Helicopter): void {
    const { city, distance } = this, still = seconds <= 0, fast = clamp(h.speed / AHEAD, 0, 1); this.bearing = still ? h.heading : lerpTurn(this.bearing, h.heading, eased(TURN_FOLLOW, seconds));
    // Moved with the machine, so only a change of climb is smoothed.
    this.level = still ? h.y : lerp(this.level + h.vy * seconds, h.y, eased(RISE_RATE, seconds));
    const yaw = this.bearing + this.aside + (this.back ? Math.PI : 0), pivot = this.level + lerp(AIM, FAST_AIM, fast), bx = Math.sin(yaw), bz = Math.cos(yaw); let pitch = clamp(lerp(PITCH, FAST_PITCH, fast) + this.up, -1.4, HIGHEST), need = -Infinity;
    const flat = distance * Math.cos(pitch); for (let share = 0.5; share <= 1; share += 0.5) need = Math.max(need, (height(city, h.x + bx * flat * share, h.z + bz * flat * share, pivot) + CLEAR - pivot) / share);
    pitch = Math.min(pitch, -Math.asin(clamp(need / distance, -0.95, 0.95))); const c = Math.cos(pitch), s = -Math.sin(pitch), far = distance * city.clear(h.x, pivot, h.z, h.x + bx * c * distance, pivot + s * distance, h.z + bz * c * distance), room = far < distance ? Math.max(far - 0.4, 4) : distance;
    this.room = room < this.room || still ? room : lerp(this.room, room, eased(OUT_RATE, seconds)); const wide = VIEW + WIDE * fast * fast; this.fov = still ? wide : lerp(this.fov, wide, eased(WIDE_RATE, seconds));
    this.x = h.x + bx * c * this.room; this.y = pivot + s * this.room; this.z = h.z + bz * c * this.room; this.yaw = yaw; this.pitch = pitch;
  }
}
