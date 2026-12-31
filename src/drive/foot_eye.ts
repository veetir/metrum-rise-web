// SPDX-License-Identifier: GPL-3.0-or-later
/** The eye behind the player on foot, as numbers: the player turns it, and it comes round behind who walks on. */
import { height, STEP_UP, type City } from './city.ts';
import { clamp, eased, lerp, lerpTurn, smoothstep, turned, wrap } from './sums.ts';

const HEAD = 1.45, NEAR = 1.8, CLOSEST = 0.6, FAR = 12, PITCH = -0.22, LOWEST = -1.25, HIGHEST = 0.95, VIEW = 62, CLEAR = 0.35, RISE_RATE = 10, STICK = [2.9, 1.8] as const, EASE = 3.2, STOP = 25, REST = 1.2, FOLLOW = 0.9, OUT_RATE = 4, SETTLE = 0.5, RIDE_REST = 0.8, RIDE_FOLLOW = 3;
/** Where the look goes further up than the eye swings down, and how much wider the view is then, degrees. */
const TILTS_FROM = -0.1, WIDER = 24;

export class FootEye {
  /** Of the eye, and what it looks along. */ x = 0; y = 0; z = 0; yaw = 0; pitch = PITCH; fov = VIEW;
  distance = 4; private wanted = PITCH; private rest = 0; private level = 0; private room = 4; private spinX = 0; private spinY = 0;
  private readonly city: City;
  constructor(city: City) { this.city = city; }

  begin(yaw: number, y: number): void { this.yaw = yaw; this.wanted = PITCH; this.rest = this.spinX = this.spinY = 0; this.level = y; this.room = this.distance; }
  zoom(notches: number): void { this.distance = clamp(this.distance / 1.15 ** notches, NEAR, FAR); }
  turn(yaw: number, pitch: number): void { this.yaw = wrap(this.yaw + yaw); this.wanted = clamp(this.wanted + pitch, LOWEST, HIGHEST); if (yaw || pitch) this.rest = 0; }
  /** Comes round to a look, unless the player has just turned it. */
  settle(yaw: number, seconds: number): void { if (this.rest > SETTLE) this.yaw = lerpTurn(this.yaw, yaw, eased(EASE, seconds)); }
  /** The stick, right and down: it goes on turning while that is held, finer near the middle. */
  lean(x: number, y: number, seconds: number): void {
    const l = Math.min(Math.hypot(x, y), 1), toX = -x * l * STICK[0], toY = -y * l * STICK[1], t = eased(Math.hypot(toX, toY) > Math.hypot(this.spinX, this.spinY) ? EASE : STOP, seconds);
    this.spinX = lerp(this.spinX, toX, t); this.spinY = lerp(this.spinY, toY, t);
    if (Math.hypot(this.spinX, this.spinY) * seconds > 1e-6) this.turn(this.spinX * seconds, this.spinY * seconds);
  }

  /** Behind someone who rides and has just turned by some radians, `out` times as far off as on foot; it comes round behind them unless the player looks about. */
  carry(seconds: number, x: number, y: number, z: number, heading: number, by: number, out: number): void {
    this.yaw = wrap(this.rest > RIDE_REST ? lerpTurn(this.yaw, heading, eased(RIDE_FOLLOW, seconds)) : this.yaw + by); const { distance } = this; this.distance *= out; this.follow(seconds, x, y, z, heading, false); this.distance = distance;
  }

  /** Behind someone at a place; `goes` while they are on their way. */
  follow(seconds: number, x: number, y: number, z: number, heading: number, goes: boolean): void {
    const { city, distance } = this; this.rest += seconds;
    if (this.rest > REST && goes) this.yaw = wrap(this.yaw + Math.sin(turned(this.yaw, heading)) * FOLLOW * seconds);
    this.level = seconds > 0 ? lerp(this.level, y, eased(RISE_RATE, seconds)) : y;
    const pivot = this.level + HEAD, bx = Math.sin(this.yaw), bz = Math.cos(this.yaw), flat = distance * Math.cos(this.wanted); let need = -Infinity;
    for (let share = 0.5; share <= 1; share += 0.5) need = Math.max(need, (this.ground(x + bx * flat * share, z + bz * flat * share, pivot) + CLEAR - pivot) / share);
    const orbit = Math.min(this.wanted, -Math.asin(clamp(need / distance, -0.95, 0.95))), c = Math.cos(orbit), s = -Math.sin(orbit);
    let room = distance * city.clear(x, pivot, z, x + bx * c * distance, pivot + s * distance, z + bz * c * distance);
    // Not into a tunnel's rock.
    for (let i = 1; i <= 8; i++) if (city.height(x + bx * c * distance * i / 8, z + bz * c * distance * i / 8, y + STEP_UP) === -Infinity) { room = Math.min(room, distance * (i - 1) / 8); break; }
    if (room < distance) room = Math.max(room - 0.25, CLOSEST);
    this.room = room < this.room || seconds <= 0 ? room : lerp(this.room, room, eased(OUT_RATE, seconds));
    // Where the ground holds the eye up, the look still goes up as asked.
    const pitch = this.pitch = orbit + Math.max(this.wanted - Math.max(orbit, TILTS_FROM), 0); this.fov = VIEW + WIDER * smoothstep(0, 0.8, pitch);
    this.x = x + bx * c * this.room; this.y = pivot + s * this.room; this.z = z + bz * c * this.room;
  }
  private ground(x: number, z: number, from: number): number { return Math.max(height(this.city, x, z, from), this.city.water(x, z)); }
}
