// SPDX-License-Identifier: GPL-3.0-or-later
/** The simulation keeps a driver in the lane. The knock, slide and return are offsets to the drawn car. */
import { FLAG, MOST, PARKED } from '../life/moving.ts';
import type { Moves } from '../render/moves.ts';
import { height, type City, type Near, type Player } from './city.ts';
import { clamp, eased, lerp, lerpTurn, towards, wrap } from './sums.ts';
import { touch } from './touch.ts';

export const KG = 125, HEAVY = 6000;
const ACROSS = 7.5, ALONG = 5, ROLL = 0.6, BRAKE_AFTER = 0.45, AXLE = 0.3;
const BEAT = 9.5, DAMPING = 0.24, MAX_LEAN = 0.075, PARK = 1.5, FURTHEST = 10;
const body = (): Player => ({ x: 0, y: 0, z: 0, speed: 0, heading: 0, long: 0.5, wide: 0.5, siren: false });
type Driver = { x: number; z: number; size: { wide: number } };
type State = 'sliding' | 'waiting' | 'returning';
const limit = (x: number, z: number, max: number) => Math.min(1, max / (Math.hypot(x, z) || 1));

class Hit {
  id = -1; lot: Float32Array | undefined; row = 0; state: State = 'sliding';
  x = 0; z = 0; y = 0; heading = 0; long = 0; wide = 0; kg = 0; inertia = 0;
  vx = 0; vz = 0; spin = 0; pushX = 0; pushZ = 0; slid = 0; wait = 0; honk = -1;
  roll = 0; pitch = 0; rolling = 0; pitching = 0;
  // The unshifted row in the lane. Yaw here and on the body is 0 along -z.
  ax = 0; ay = 0; az = 0; yaw = 0; missing = 0;
  readonly brake = body(); readonly obstacle = body();
  get lift() { return Math.abs(this.roll) * this.wide * 0.3 + Math.abs(this.pitch) * this.long * 0.15; }
  start(c: Near, original: Float32Array | undefined) {
    this.id = c.id; this.lot = c.lot; this.row = c.row ?? 0; this.state = 'sliding';
    this.x = c.x; this.y = c.y; this.z = c.z; this.heading = c.heading;
    this.ax = original?.[this.row] ?? c.x; this.ay = original?.[this.row + 1] ?? c.y; this.az = original?.[this.row + 2] ?? c.z; this.yaw = c.heading;
    this.long = c.long; this.wide = c.wide; this.kg = c.long * c.wide * c.high * KG; this.inertia = (c.long ** 2 + c.wide ** 2) / 12;
    this.vx = c.vx; this.vz = c.vz; this.spin = this.pushX = this.pushZ = this.slid = this.wait = this.missing = 0; this.honk = -1;
    this.roll = this.pitch = this.rolling = this.pitching = 0;
  }
  lean(dt: number, roll: number, pitch: number) {
    while (dt > 0) {
      const t = Math.min(dt, 1 / 60); dt -= t;
      this.rolling += ((roll - this.roll) * BEAT ** 2 - this.rolling * 2 * DAMPING * BEAT) * t;
      this.pitching += ((pitch - this.pitch) * BEAT ** 2 - this.pitching * 2 * DAMPING * BEAT) * t;
      this.roll += this.rolling * t; this.pitch += this.pitching * t;
      const scale = limit(this.roll, this.pitch, MAX_LEAN); this.roll *= scale; this.pitch *= scale;
    }
  }
  slide(city: City, cars: readonly Near[], dt: number) {
    const x = -Math.sin(this.heading), z = -Math.cos(this.heading), side = -z * this.vx + x * this.vz, along = x * this.vx + z * this.vz;
    this.slid += dt;
    const on = towards(along, 0, (this.lot || this.slid > BRAKE_AFTER ? ALONG : ROLL) * dt);
    // Each axle stops its own lateral slip. A corner hit swings about the other end.
    let across = side;
    for (let end = 1; end >= -1; end -= 2) {
      const arm = end * AXLE * this.long, slip = across - this.spin * arm;
      const stop = clamp(-slip / (1 + arm * arm / this.inertia), -ACROSS * 0.5 * dt, ACROSS * 0.5 * dt);
      across += stop; this.spin -= stop * arm / this.inertia;
    }
    this.vx = x * on - z * across; this.vz = z * on + x * across;
    const lean = 0.008 / Math.max(dt, 0.001); this.lean(dt, (side - across) * lean, (along - on) * lean);
    this.x += this.vx * dt; this.z += this.vz * dt; this.heading = wrap(this.heading + this.spin * dt);
    const radius = this.wide * 0.5, reach = Math.max(this.long * 0.5 - radius, 0);
    for (let end = -1; end <= 1; end++) {
      const hit = touch(city, cars, this.x - Math.sin(this.heading) * reach * end, this.z - Math.cos(this.heading) * reach * end, radius, this.y, false, undefined, this.id);
      if (!hit || hit.solid.made === 'bin') continue;
      const { nx, nz, depth } = hit, into = this.vx * nx + this.vz * nz;
      this.x += nx * Math.min(depth, 0.2); this.z += nz * Math.min(depth, 0.2);
      if (into < 0) { this.vx -= nx * into; this.vz -= nz * into; this.spin *= 0.5; }
    }
    const dx = this.x - this.ax, dz = this.z - this.az, d = Math.hypot(dx, dz), max = this.lot ? PARK : FURTHEST;
    if (d > max) { this.x = this.ax + dx * max / d; this.z = this.az + dz * max / d; }
    if (d > 0) {
      const brake = Math.max((this.vx * dx + this.vz * dz) / d - Math.sqrt(16 * Math.max(max - d, 0)), 0);
      this.vx -= dx / d * brake; this.vz -= dz / d * brake;
    }
    this.y = lerp(this.y, height(city, this.x, this.z, this.y), eased(14, dt));
    if (Math.hypot(this.vx, this.vz) >= 0.05 || Math.abs(this.spin) >= 0.02) return;
    if (this.lot) {
      if (Math.hypot(this.roll, this.pitch) >= 0.002 || Math.hypot(this.rolling, this.pitching) >= 0.02) return;
      this.roll = this.pitch = 0;
    }
    this.vx = this.vz = this.spin = 0; this.state = 'waiting';
  }
  free(driver: Driver | undefined) {
    if (!driver) return true;
    const dx = this.ax - this.x, dz = this.az - this.z, px = driver.x - this.x, pz = driver.z - this.z;
    const t = clamp((px * dx + pz * dz) / (dx * dx + dz * dz || 1), 0, 1);
    return Math.hypot(px - t * dx, pz - t * dz) > this.long * 0.5 + driver.size.wide * 0.5 + 0.3;
  }
  /** Steer back by metres driven. A stopped car stays stopped. */
  back(x: number, y: number, z: number, yaw: number) {
    const metres = Math.hypot(x - this.ax, z - this.az), dx = this.x - this.ax, dz = this.z - this.az, d = Math.hypot(dx, dz);
    const left = Math.max(0, d * Math.exp(-metres / Math.max(6, d * 2)) - metres * 0.02), scale = left / (d || 1);
    const wasX = this.x, wasZ = this.z; this.x = x + dx * scale; this.z = z + dz * scale;
    let wanted = metres > 0.02 && Math.hypot(wasX - this.x, wasZ - this.z) > 0.02 ? Math.atan2(wasX - this.x, wasZ - this.z) : yaw;
    if (Math.abs(wrap(wanted - yaw)) > 1 || left < 0.05) wanted = yaw;
    const t = eased(1 / 3, metres); this.heading = lerpTurn(this.heading, wanted, t); this.y = lerp(this.y, y, t);
    return Math.hypot(this.roll, this.pitch) < 0.004 && left < 0.01 && Math.abs(wrap(this.heading - yaw)) < 0.01 && Math.abs(this.y - y) < 0.01;
  }
}

export class CityCars {
  private readonly pool = Array.from({ length: 8 }, () => new Hit());
  private count = 0;
  get active() { return this.count > 0; }
  readonly moving = new Array<Hit | undefined>(MOST);
  // One parallel row per parking space: original x, y, z, turn, slope, displaced bit and roll.
  private readonly places = new WeakMap<Float32Array, Float32Array>();
  honk: (x: number, y: number, z: number, heavy: boolean) => void = () => {};

  /** Keep a displaced car across lot updates only while its parking space remains occupied. */
  park(before: Float32Array | undefined, now: Float32Array | undefined) {
    const old = before && this.places.get(before), fresh = now?.slice();
    if (now && fresh) {
      for (let i = 0; i < fresh.length; i += PARKED) fresh[i + 5] = fresh[i + 6] = 0;
      this.places.set(now, fresh);
    }
    if (!old || !before) return;
    for (let k = 0; k < old.length; k += PARKED) {
      if (!old[k + 5]) continue;
      const hit = this.parked(before, k);
      let kept = false;
      if (now && fresh) for (let j = 0; j < now.length; j += PARKED) {
        if (fresh[j] !== old[k] || fresh[j + 1] !== old[k + 1] || fresh[j + 2] !== old[k + 2] || now[j + 5] !== before[k + 5] || now[j + 6] !== before[k + 6]) continue;
        for (let n = 0; n < 5; n++) now[j + n] = before[k + n]!;
        fresh[j + 5] = 1; fresh[j + 6] = old[k + 6]!;
        if (hit) { hit.lot = now; hit.row = j; }
        kept = true; break;
      }
      if (!kept && hit) this.release(hit);
    }
    this.places.delete(before);
  }
  rolls(lot: Float32Array) { return this.places.get(lot)!; }
  private parked(lot: Float32Array, row: number) {
    if (this.count) for (const h of this.pool) if (h.lot === lot && h.row === row) return h;
    return undefined;
  }
  private release(h: Hit) {
    if (!h.lot) this.moving[h.id] = undefined;
    h.lot = undefined; h.id = -1; this.count--;
  }
  leave() {
    for (const h of this.pool) if (h.id >= 0) {
      if (h.lot) {
        const original = this.places.get(h.lot)!;
        h.lot[h.row + 1] = h.y; h.lot[h.row + 4] = original[h.row + 4]!; original[h.row + 6] = 0;
        this.release(h);
      } else { h.state = 'returning'; h.honk = -1; }
    }
  }
  correct(c: Near) {
    if (!this.count) return;
    const h = c.lot ? this.parked(c.lot, c.row!) : this.moving[c.id];
    if (!h) return;
    h.id = c.id;
    if (h.state === 'sliding') { c.vx = h.vx; c.vz = h.vz; }
  }
  knock(c: Near, x: number, z: number, nx: number, nz: number, into: number, kg: number) {
    if (c.id < 0) return 1;
    const old = c.lot ? this.parked(c.lot, c.row!) : this.moving[c.id];
    let h = old;
    if (!h) {
      for (const one of this.pool) if (one.id < 0) { h = one; break; }
      if (!h) return 1;
      h.start(c, c.lot && this.places.get(c.lot));
    }
    const dx = x - h.x, dz = z - h.z, arm = dz * nx - dx * nz, mass = h.kg / (1 + arm * arm / h.inertia);
    const share = mass / (mass + kg), push = -into * 1.15 * (1 - share) * mass / h.kg, px = nx * push, pz = nz * push;
    if (Math.abs(push) < 0.05 || h.lot && Math.hypot(h.x - h.ax, h.z - h.az) >= PARK - 0.0001 && (h.x - h.ax) * px + (h.z - h.az) * pz > 0) {
      if (!old) { h.id = -1; h.lot = undefined; }
      return Math.abs(push) < 0.05 ? share : 1;
    }
    if (!old) {
      this.count++;
      if (h.lot) this.places.get(h.lot)![h.row + 5] = 1; else this.moving[c.id] = h;
    }
    if (h.state !== 'sliding') {
      h.state = 'sliding'; h.vx = c.vx; h.vz = c.vz; h.pushX = h.pushZ = h.slid = 0;
    }
    const scale = limit(h.pushX + px, h.pushZ + pz, 6), gx = (h.pushX + px) * scale - h.pushX, gz = (h.pushZ + pz) * scale - h.pushZ;
    h.vx += gx; h.vz += gz; h.pushX += gx; h.pushZ += gz;
    h.spin = clamp(h.spin + (dz * px - dx * pz) / h.inertia, -2.6, 2.6);
    const s = Math.sin(h.heading), b = Math.cos(h.heading);
    h.rolling += (gx * b - gz * s) * 0.05; h.pitching -= (gx * s + gz * b) * 0.05;
    if (!h.lot && into > 1 && h.honk < 0 && h.wait <= 0) h.honk = 0.45;
    h.wait = 1.8;
    return share;
  }
  advance(seconds: number, city: City, cars: readonly Near[], driver?: Driver) {
    if (!this.count) return;
    const dt = Math.min(seconds, 0.1);
    for (const h of this.pool) {
      if (h.id < 0) continue;
      if (h.honk >= 0 && (h.honk -= dt) < 0) this.honk(h.x, h.y + 1, h.z, h.kg > HEAVY);
      if (h.state === 'sliding') {
        if (h.lot) for (const c of cars) if (c.lot === h.lot && c.row === h.row) h.id = c.id;
        h.slide(city, cars, dt);
        if (h.lot) {
          const a = h.lot, k = h.row, orig = this.places.get(a)!;
          a[k] = h.x; a[k + 1] = h.y + h.lift; a[k + 2] = h.z; a[k + 3] = h.heading - Math.PI;
          a[k + 4] = orig[k + 4]! - h.pitch; orig[k + 6] = h.roll;
          if (h.state !== 'sliding') this.release(h);
        }
      } else if (h.state === 'waiting') {
        h.lean(dt, 0, 0);
        if ((h.wait -= dt) <= 0 && (h.free(driver) || h.wait < -9)) h.state = 'returning';
      }
    }
  }
  inTheWay(players: Player[]) {
    if (!this.count) return;
    for (const h of this.pool) {
      if (h.id < 0 || h.lot || h.state === 'returning') continue;
      const x = -Math.sin(h.yaw), z = -Math.cos(h.yaw), brakes = Math.max(h.vx * x + h.vz * z, 0);
      const ahead = h.long * 0.5 + 1 + Math.round(brakes * brakes / ALONG) * 0.5, b = h.brake;
      b.x = h.ax + x * ahead; b.y = h.ay; b.z = h.az + z * ahead; b.heading = h.yaw; players.push(b);
      if (Math.hypot(h.x - h.ax, h.z - h.az) <= 0.8) continue;
      const s = h.obstacle; s.x = Math.round(h.x * 4) / 4; s.y = h.ay; s.z = Math.round(h.z * 4) / 4;
      s.heading = Math.round(h.heading * 10) / 10; s.long = h.long * 0.5; s.wide = h.wide * 0.5; players.push(s);
    }
  }
  /** The next interpolation measures distance and slope from the lane, never from a shove. */
  restore(m: Moves) {
    if (!this.count) return;
    for (const h of this.pool) if (h.id >= 0 && !h.lot) {
      const k = h.id * 3; m.at[k] = h.ax; m.at[k + 1] = h.ay; m.at[k + 2] = h.az;
    }
  }
  /** Move the interpolated row before the trailers, lamps, shadows and sound read it. */
  apply(m: Moves, seconds: number) {
    if (!this.count) return;
    for (const h of this.pool) {
      const id = h.id; if (id < 0 || h.lot) continue;
      if (m.there[id]! <= 0) { if (++h.missing > 12) this.release(h); continue; }
      const k = id * 3, x = m.at[k]!, y = m.at[k + 1]!, z = m.at[k + 2]!, yaw = m.heading[id]! + Math.PI;
      if (h.state === 'returning') h.lean(Math.min(seconds, 0.1), 0, 0);
      if (h.missing || h.state === 'returning' && h.back(x, y, z, yaw)) { this.release(h); continue; }
      h.ax = x; h.ay = y; h.az = z; h.yaw = yaw;
      m.at[k] = h.x; m.at[k + 1] = h.y + h.lift; m.at[k + 2] = h.z; m.heading[id] = h.heading - Math.PI;
      if (h.state !== 'returning') m.flags[id]! |= FLAG.brake;
    }
  }
}
