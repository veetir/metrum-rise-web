// SPDX-License-Identifier: GPL-3.0-or-later
/** The eye behind the car, as numbers: it follows the way the car moves, so a sliding car is seen from its side, and speed widens the view. */
import type { DrivenCar } from './car.ts';
import { height, type City } from './city.ts';
import { Look } from './look.ts';
import { clamp, eased, lerp, lerpTurn } from './sums.ts';

const TURN_RATE = 4.5, RISE_RATE = 6, AIM = 0.9, LENGTHS = 2.1, PITCH = -0.2, HIGHEST = -0.1, CLEAR = 0.7, NEAR = 3.5, FAR = 40;
/** How fast it goes back out after a wall, and what it keeps from one, metres. */
const OUT_RATE = 3, OFF_WALL = 0.4;
/** Degrees at rest, those that speed adds, and the speed that adds them all. */
const VIEW = 60, WIDE = 30, WIDE_AT = 45, WIDE_RATE = 2.5, SURGE = 0.14, SURGE_RATE = 6;

export class Eye extends Look {
  distance = 9; private bearing = 0; private level = 0; private surge = 0; private room = Infinity;
  private readonly city: City;
  constructor(city: City) { super(); this.city = city; }

  /** At once behind the car. */
  begin(car: DrivenCar): void { this.straight(); this.surge = 0; this.room = Infinity; this.distance = clamp(car.size.long * LENGTHS, NEAR, FAR); this.follow(0, car); }
  /** Another car behind which it keeps its share of the distance. */
  refit(before: number, now: number): void { this.distance = clamp(this.distance * clamp(now * LENGTHS, NEAR, FAR) / clamp(before * LENGTHS, NEAR, FAR), NEAR, FAR); }
  zoom(notches: number): void { this.distance = clamp(this.distance / 1.15 ** notches, NEAR, FAR); }
  follow(seconds: number, car: DrivenCar): void {
    const at = (rate: number) => (seconds > 0 ? eased(rate, seconds) : 1);
    this.bearing = lerpTurn(this.bearing, car.travel + car.slip * 0.3, at(TURN_RATE));
    this.level = lerp(this.level + car.speed * Math.sin(car.pitch) * seconds, car.y, at(RISE_RATE));
    this.surge = lerp(this.surge, car.lock, seconds > 0 ? eased(SURGE_RATE, seconds) : 0);
    const yaw = this.bearing + this.aside + (this.back ? Math.PI : 0), far = this.distance * (1 - SURGE * this.surge), pivot = this.level + car.size.high * AIM; let pitch = clamp(PITCH + this.up, -1.4, HIGHEST);
    // Pitched up over ground that would cover the eye.
    const reach = far * Math.cos(pitch), need = height(this.city, car.x + Math.sin(yaw) * reach, car.z + Math.cos(yaw) * reach, pivot) + CLEAR - pivot;
    pitch = Math.min(pitch, -Math.asin(clamp(need / far, 0, 0.95)));
    this.fov = lerp(this.fov, VIEW + WIDE * Math.min((car.speed / WIDE_AT) ** 2, 1), at(WIDE_RATE));
    // A wall between it and the car brings it in at once; it goes back out slowly.
    const u = Math.sin(yaw) * Math.cos(pitch), v = -Math.sin(pitch), w = Math.cos(yaw) * Math.cos(pitch), share = this.city.clear(car.x, pivot, car.z, car.x + u * far, pivot + v * far, car.z + w * far);
    this.room = share < 1 ? Math.min(Math.max(far * share - OFF_WALL, 0.5), lerp(Math.min(this.room, far), far, at(OUT_RATE))) : lerp(Math.min(this.room, far), far, at(OUT_RATE));
    this.x = car.x + u * this.room; this.y = pivot + v * this.room; this.z = car.z + w * this.room; this.yaw = yaw; this.pitch = pitch;
  }
}
