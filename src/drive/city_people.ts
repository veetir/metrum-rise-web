// SPDX-License-License-Identifier: GPL-3.0-or-later
/** The eight people who can leave the crowd to avoid the player. A place in the crowd keeps moving while its owner is away. */
import { Vector2 } from 'three';
import { MOST } from '../life/moving.ts';
import { Nearest } from '../life/nearest.ts';
import type { Moves } from '../render/moves.ts';
import { height, type City, type Near, type Player, type Solid } from './city.ts';
import { clamp, eased, lerp, lerpTurn, smoothstep, towards, wrap } from './sums.ts';
import { LEVEL, touch } from './touch.ts';

type By = 'car' | 'scooter' | 'foot';
type Place = Pick<Player, 'x' | 'y' | 'z' | 'heading'>;
interface Crowd { moves: Moves; phase(id: number): number; size(id: number): number }
export const GASPS = ['world.startled_man', 'world.startled_woman'] as const;
const NOTICE = { car: 1.5, scooter: 1.2, foot: 0.6 }, HURRIED = { car: 3, scooter: 4, foot: 4 };
const STEP = 2.4, JUMP_SPEED = 4.2, JUMP_TIME = 0.48, CATCH = 1.6, STOP = 1.5, ROOM = 0.5;
const NONE: Near[] = [], fract = (x: number) => x - Math.floor(x), yaw = (v: Vector2) => Math.atan2(v.x, v.y);
// First row and duration in the reaction bake, 15 rows a second.
const STUMBLE = 0, FORWARD = 16, BACK = 71, JUMP = 126, STARTLED = 142, GESTURE = 158;
const lengthOf = (clip: number) => clip === FORWARD || clip === BACK ? 3.6 : clip === GESTURE ? 1.4 : 1;

export class Person {
  id = -1; look = 0; kind = 0; y = 0; turn = 0; phase = 0; size = 1; stride = 0;
  readonly at = new Vector2(); readonly was = new Vector2(); readonly aside = new Vector2(); readonly push = new Vector2();
  clip = -1; time = 0; next = false; row = 0; share = 0; down = 0; pitch = 0; lean = 0;
  left = 0; duration = 0; hold = 0; pace = 0; step = 0; after = 0; face = Infinity; sway = 0; swaying = 0;
  lookFor = 0; came = 0; resigned = false; quiet = 0;
  readonly body: Player = { x: 0, y: 0, z: 0, heading: 0, long: 0.6, wide: 0.6, speed: 0, siren: false };
  get rides() { return this.kind >= 4; }
  get radius() { return this.rides ? 0.36 : 0.25; }
  get fallen() { return this.clip === FORWARD || this.clip === BACK; }
  get tipped() { return this.clip === GESTURE ? 0 : this.blend; }
  get blend() { return smoothstep(0, 1, this.share); }

  take(id: number, crowd: Crowd) {
    const { moves } = crowd;
    this.id = id; this.kind = moves.kind[id]!; this.look = moves.steer[id]!; this.size = crowd.size(id);
    this.at.set(moves.at[id * 3]!, moves.at[id * 3 + 2]!); this.was.copy(this.at); this.y = moves.at[id * 3 + 1]!;
    this.turn = moves.heading[id]!; this.phase = crowd.phase(id); this.face = Infinity;
    this.clip = -1; this.next = this.resigned = false;
    this.time = this.share = this.left = this.hold = this.step = this.after = this.sway = this.lookFor = this.quiet = 0;
  }
  play(clip: number, gesture: boolean) { this.clip = clip; this.time = 0; this.next = gesture; }
  animate(dt: number, pace: number, stands: boolean, distance: number, phase: number, stride: number) {
    if (this.sway && (this.swaying += dt) > 1.6) this.sway = 0;
    this.lean = this.sway * Math.sin(this.swaying * 9) * Math.exp(-this.swaying * 2.2);
    if (this.clip >= 0) {
      this.time += dt;
      this.row = this.clip + 15 * Math.min(this.time, lengthOf(this.clip));
      if (this.time >= lengthOf(this.clip)) this.play(this.next ? GESTURE : -1, false);
    }
    this.share = towards(this.share, this.clip >= 0 ? 1 : 0, dt / 0.12);
    this.down = this.fallen ? smoothstep(0.15, 0.5, this.time) * (1 - smoothstep(this.clip === FORWARD ? 1.2 : 1.4, 2.4, this.time)) : 0;
    this.pitch = this.down * (this.clip === FORWARD ? 1.5 : -0.4);
    this.stride = lerp(stride, 1, smoothstep(0.05, 0.25, distance));
    if (stands) return;
    if (!this.rides && distance > 0.25) {
      this.phase = fract(this.phase + pace * dt / (1.35 * this.size));
      if (pace < 0.1) this.phase -= clamp(this.phase % 0.5 - 0.25, -dt, dt);
    } else this.phase = fract(phase - towards(fract(phase - this.phase + 0.5) - 0.5, 0, dt * 1.2));
  }
}

/** A vehicle standing in the way. Clip the journey against its two pairs of sides. */
class Box {
  readonly at = new Vector2(); readonly along = new Vector2(); readonly across = new Vector2();
  long = 0; wide = 0; y = 0;
  set(p: Place, long: number, wide: number) {
    this.at.set(p.x, p.z); this.y = p.y; this.long = long; this.wide = wide;
    this.along.set(-Math.sin(p.heading), -Math.cos(p.heading)); this.across.set(-this.along.y, this.along.x);
  }
  crosses(a: Vector2, b: Vector2, radius: number) {
    let enter = 0, leave = 1;
    for (let k = 0; k < 2; k++) {
      const axis = k ? this.across : this.along, half = (k ? this.wide : this.long) + radius;
      const start = a.dot(axis) - this.at.dot(axis), way = b.dot(axis) - a.dot(axis);
      if (Math.abs(way) < 0.0001) { if (Math.abs(start) >= half) return false; continue; }
      const one = (-half - start) / way, other = (half - start) / way;
      enter = Math.max(enter, Math.min(one, other)); leave = Math.min(leave, Math.max(one, other));
    }
    return enter < leave;
  }
}

export class CityPeople {
  readonly met = new Array<Person | undefined>(MOST);
  private readonly pool = Array.from({ length: 8 }, () => new Person());
  readonly solid: Solid[] = [];
  private readonly circles = Array.from({ length: 56 }, (): Solid => ({ made: 'person', x: 0, y: 0, z: 0, points: undefined, reach: 0, tall: 0 }));
  private readonly near = new Nearest(48);
  private readonly boxes = [new Box(), new Box(), new Box()]; private count = 0;
  private readonly corners = Array.from({ length: 4 }, () => new Vector2()); private readonly cost = new Float64Array(4);
  private readonly player = new Box(); private by: By = 'foot'; private speed = 0; private due = 0; private depth = 0;
  private readonly on = new Vector2(); private readonly side = new Vector2(); private readonly centre = new Vector2();
  private readonly home = new Vector2(); private readonly forward = new Vector2(); private readonly facing = new Vector2();
  private readonly here = new Vector2(); private readonly way = new Vector2(); private readonly out = new Vector2();
  private readonly goal = new Vector2(); private readonly delta = new Vector2(); private readonly step = new Vector2();
  private readonly city: City; private readonly crowd: Crowd;
  private readonly rest = [0, 0]; private readonly voice: (id: string, x: number, y: number, z: number) => void;
  struck = 0;
  constructor(city: City, crowd: Crowd, voice: (id: string, x: number, y: number, z: number) => void) { this.city = city; this.crowd = crowd; this.voice = voice; }
  clear() { for (const p of this.pool) if (p.id >= 0) this.release(p); this.solid.length = this.count = 0; }
  private release(p: Person) { this.met[p.id] = undefined; p.id = -1; }
  stand(at: Place, long: number, wide: number) { this.boxes[this.count++]!.set(at, long, wide); }
  offWay(players: Player[]) {
    for (const p of this.pool) if (p.id >= 0 && p.clip >= 0 && p.at.distanceTo(p.was) > 0.6) {
      const b = p.body; b.x = Math.round(p.at.x * 2) / 2; b.y = Math.round(p.y * 2) / 2; b.z = Math.round(p.at.y * 2) / 2; players.push(b);
    }
  }
  private circle(x: number, y: number, z: number, radius: number) {
    const s = this.circles[this.solid.length]!; s.x = x; s.y = y; s.z = z; s.reach = radius + (this.by === 'scooter' ? 0.25 : 0); this.solid.push(s);
  }

  advance(dt: number, by: By, at: Place, vx: number, vz: number, long: number, wide: number) {
    const { near, player, crowd, on, home, forward, pool, met } = this, { moves: m } = crowd;
    this.solid.length = this.struck = 0; this.by = by; player.set(at, long, wide);
    this.speed = on.set(vx, vz).length(); this.centre.copy(player.at).addScaledVector(on, dt);
    on.normalize(); this.side.set(-on.y, on.x);
    for (let i = 0; i < 2; i++) this.rest[i] = Math.max(this.rest[i]! - dt, 0);
    const reach = 14 + 1.9 * this.speed; near.find(m, at, reach);
    for (const p of pool) if (p.id >= 0 && (m.there[p.id]! <= 0 || p.look !== m.steer[p.id]! || p.at.distanceTo(player.at) > reach && p.was.distanceTo(player.at) > reach && p.clip < 0 && !p.share)) this.release(p);
    for (let i = 0; i < near.count; i++) {
      const id = near.ids[i]!, k = id * 3, y = m.at[k + 1]!;
      if (met[id] || Math.abs(y - at.y) > LEVEL) continue;
      home.set(m.at[k]!, m.at[k + 2]!); forward.set(Math.sin(m.heading[id]!), Math.cos(m.heading[id]!));
      const r = m.kind[id]! >= 4 ? 0.36 : 0.25;
      if (this.touches(home, r, this.centre) || this.threat(home, forward, m.steer[id]!, r, false) || this.block(home, this.goal.copy(home).addScaledVector(forward, STOP + r), r, y)) {
        for (const p of pool) if (p.id < 0) { p.take(id, crowd); met[id] = p; break; }
      }
      if (by !== 'car' && !met[id] && near.far[i]! < 3) this.circle(home.x, y, home.y, r);
    }
    for (const p of pool) if (p.id >= 0) {
      this.move(p, dt);
      if (by !== 'car' && p.id >= 0) this.circle(p.at.x, p.y, p.at.y, p.radius);
    }
    this.count = 0;
  }

  private threat(here: Vector2, facing: Vector2, look: number, r: number, knows: boolean) {
    const { by, speed, player, side, on, way } = this, to = this.delta.subVectors(here, player.at);
    this.due = Infinity;
    if (speed > 0.4) {
      const along = to.dot(on), off = to.dot(side), need = player.wide + r + ROOM * clamp(speed / 3, 0.4, 1) - Math.abs(off);
      if (along <= 0 || need <= 0) return false;
      const away = !knows && facing.dot(on) > 0.3, dreams = !knows && fract(look * 7919) < 0.3;
      const notice = by === 'car' ? Math.max(away || dreams ? 0.7 : NOTICE.car, need / JUMP_SPEED + 0.35) : away && dreams ? 0 : away || dreams ? 0.3 : NOTICE[by];
      this.due = Math.max((along - player.long - r) / speed, 0);
      if (this.due >= notice) return false;
      way.copy(side).multiplyScalar((need + 0.15) * (off >= 0 ? 1 : -1)); return true;
    }
    const along = -to.dot(facing), off = facing.cross(to), need = player.wide + r + 0.2 - Math.abs(off);
    if (by === 'car' || along <= 0 || along >= 1.5 || need <= 0) return false;
    way.set(-facing.y, facing.x).multiplyScalar((need + 0.05) * (off >= 0 ? 1 : -1)); return true;
  }
  private touches(here: Vector2, r: number, centre: Vector2) {
    const { out, player: b } = this, to = this.delta.subVectors(here, centre);
    if (this.by === 'foot') {
      const d = to.length(); this.depth = r + b.wide + 0.04 - d;
      if (d > 0.001) out.copy(to).normalize(); else out.set(1, 0);
      return this.depth > 0;
    }
    const a = to.dot(b.along), c = to.dot(b.across), u = a - clamp(a, -b.long, b.long), v = c - clamp(c, -b.wide, b.wide), d = Math.hypot(u, v);
    if (d >= r) return false;
    if (d > 0.001) { this.depth = r - d; out.copy(b.along).multiplyScalar(u / d).addScaledVector(b.across, v / d); }
    else { this.depth = b.wide - Math.abs(c) + r; out.copy(b.across).multiplyScalar(c >= 0 ? 1 : -1); }
    return true;
  }
  private gasp(p: Person) {
    const sex = (p.kind & 3) >> 1;
    if (p.quiet > 0 || this.rest[sex]! > 0) return;
    p.quiet = this.rest[sex] = 3; this.voice(GASPS[sex]!, p.at.x, p.y + 1.55, p.at.y);
  }
  private dodge(p: Person, speed: number) {
    const { way, on } = this, pace = way.length() / Math.max(this.due - (p.hold > 0 ? 0 : 0.12), 0.01), fast = speed > HURRIED[this.by];
    if (fast && pace > STEP && way.length() > 0.55) {
      p.push.copy(way);
      if (p.rides) { p.sway = 0.22; p.swaying = 0; }
      else { p.play(JUMP, fract(p.look * 631) < 0.5); p.push.clampLength(0, JUMP_SPEED * JUMP_TIME); }
      p.push.divideScalar(JUMP_TIME); p.left = p.duration = JUMP_TIME; p.face = Math.atan2(-on.x, -on.y); this.gasp(p); return;
    }
    p.aside.copy(way); p.hold = 0.7; p.pace = clamp(pace * 1.25, 1.1, STEP);
    if (fast && !p.rides) p.after = lerp(0.4, 1.1, fract(p.look * 619));
  }
  private knock(p: Person, into: number) {
    const { way, on, side, player, by } = this;
    p.hold = p.after = 0;
    if (by === 'car') way.addVectors(on, this.out).normalize();
    else way.copy(on).addScaledVector(side, Math.sign(this.delta.subVectors(p.at, player.at).dot(side) + 0.001) * 0.9).normalize();
    const behind = Math.sin(p.turn) * way.x + Math.cos(p.turn) * way.y > 0;
    p.face = behind ? yaw(way) : Math.atan2(-way.x, -way.y);
    if (p.rides) {
      p.sway = clamp(into * 0.09, 0.16, 0.5); p.swaying = 0; p.push.copy(way).multiplyScalar(clamp(into * 0.35, 0.5, 1.6)); p.duration = 0.5;
    } else if (by === 'car' && into > 3.6) {
      p.play(JUMP, true); p.push.copy(way).multiplyScalar(JUMP_SPEED); p.duration = JUMP_TIME; p.face = Math.atan2(-way.x, -way.y);
    } else if (into > 3.6) {
      p.play(behind ? FORWARD : BACK, true); p.push.copy(way).multiplyScalar(clamp(into * 0.4, 1.4, 2.6)); p.duration = 0.55;
    } else {
      p.play(behind ? STUMBLE : STARTLED, true); p.push.copy(way).multiplyScalar(clamp(into * 0.5, 0.7, 1.6)); p.duration = 0.45;
    }
    p.left = p.duration; this.gasp(p); this.struck = Math.max(this.struck, into);
  }

  private block(from: Vector2, to: Vector2, r: number, y: number) {
    for (let i = 0; i < this.count; i++) {
      const b = this.boxes[i]!;
      if (Math.abs(b.y - y) < LEVEL && b.at.distanceToSquared(from) < 400 && b.crosses(from, to, r)) return b;
    }
    return undefined;
  }
  /** Shortest path by the four corners, including the cost of a side against a wall. */
  private round(b: Box, goal: Vector2, p: Person) {
    const { corners, cost, here } = this, r = p.radius, room = r + 0.35;
    for (let i = 0; i < 4; i++) {
      const c = corners[i]!.copy(b.at).addScaledVector(b.along, (b.long + room) * (i < 2 ? 1 : -1)).addScaledVector(b.across, (b.wide + room) * (i === 0 || i === 3 ? 1 : -1));
      cost[i] = b.crosses(c, goal, r) ? Infinity : c.distanceTo(goal);
    }
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 4; i++) {
      const c = corners[i]!;
      for (let j = 1; j <= 3; j += 2) { const n = (i + j) % 4; cost[i] = Math.min(cost[i]!, cost[n]! + c.distanceTo(corners[n]!)); }
    }
    let best = goal, least = Infinity;
    for (let i = 0; i < 4; i++) {
      const c = corners[i]!, d = here.distanceTo(c);
      if (d < 0.05 || b.crosses(here, c, r)) continue;
      const total = d + cost[i]! + (touch(this.city, NONE, c.x, c.y, 0.2, p.y) ? 40 : 0);
      if (total < least) { least = total; best = c; }
    }
    return best;
  }
  private byVehicle(p: Person, b: Box, dt: number, moved: number) {
    const { here, home, goal, forward, delta } = this, r = p.radius;
    if (!p.resigned) {
      p.resigned = true; p.came = Math.min(moved / Math.max(dt, 0.001), 2);
      if (!p.rides && !b.crosses(here, here, r + 0.1)) p.lookFor = lerp(0.5, 1.1, fract(p.look * 211));
    }
    if (p.lookFor > 0) {
      p.lookFor -= dt; p.face = yaw(delta.subVectors(b.at, here));
      if (p.lookFor <= 0 && fract(p.look * 977) < 0.7) p.play(GESTURE, false);
      p.came = towards(p.came, 0, 2 * dt / 0.35); goal.copy(here).addScaledVector(forward, p.came * dt);
      if (!b.crosses(here, goal, r + 0.1)) here.copy(goal);
      return;
    }
    goal.copy(home);
    for (let i = 0; i < (b.long + b.wide + r) * 4 && b.crosses(goal, goal, r + 0.05); i++) goal.addScaledVector(forward, 0.5);
    const to = b.crosses(here, goal, r) ? this.round(b, goal, p) : goal;
    here.add(delta.subVectors(to, here).clampLength(0, Math.max(2.2 * dt, moved * 1.5)));
  }
  private avoid(p: Person) {
    const { here, player, by, on, side, speed, home, facing, out, delta } = this, r = p.radius;
    if (Math.abs(p.y - player.y) >= LEVEL) return;
    if (this.touches(here, r, this.centre)) {
      const into = speed * on.dot(out);
      if (into > 1.2 && !p.left && !(p.fallen && p.time < 2.2)) this.knock(p, into);
      else if (p.clip < 0 && p.hold <= 0 && into > 0.1) {
        if (!this.threat(here, facing, p.look, r, false)) this.way.copy(out).multiplyScalar(0.5);
        this.dodge(p, Math.min(speed, 1));
      }
      if (by === 'car') here.addScaledVector(out, this.depth);
    } else if (p.clip < 0 && !p.left && !p.sway) {
      const knows = p.hold > 0 || p.after > 0;
      if (this.threat(here, facing, p.look, r, knows)) this.dodge(p, speed);
      else if (knows && speed >= 0.4) {
        const to = delta.subVectors(home, player.at), along = to.dot(on);
        if (Math.abs(to.dot(side)) < player.wide + r + ROOM && along > -player.long - r && along < player.long + r + speed * 1.9) p.hold = Math.max(p.hold, 0.2);
      }
    }
  }
  /** Even a leap is swept in short steps so a thin fence cannot be skipped. */
  private walls(p: Person) {
    const { here, step } = this, n = Math.max(1, Math.ceil(here.distanceTo(p.at) / 0.15));
    step.subVectors(here, p.at).divideScalar(n); here.copy(p.at);
    for (let i = 0; i < n; i++) {
      const x = here.x, z = here.y; here.add(step);
      for (let j = 0; j < 3; j++) {
        const hit = touch(this.city, NONE, here.x, here.y, 0.2, p.y, true); if (!hit) break;
        here.x += hit.nx * (hit.depth + 0.001); here.y += hit.nz * (hit.depth + 0.001);
        if (j === 2) here.set(x, z);
      }
    }
  }
  private move(p: Person, dt: number) {
    const { home, here, player, forward, facing, delta, goal, step, crowd, crowd: { moves: m } } = this;
    const id = p.id, k = id * 3, heading = m.heading[id]!, phase = crowd.phase(id);
    home.set(m.at[k]!, m.at[k + 2]!); here.copy(p.at); forward.set(Math.sin(heading), Math.cos(heading));
    if (here.distanceTo(home) > 0.8) facing.subVectors(home, here).normalize(); else facing.copy(forward);
    p.quiet = Math.max(p.quiet - dt, 0); this.avoid(p);
    const moved = home.distanceTo(p.was), r = p.radius;
    const box = this.block(here, home, r, p.y) ?? this.block(here, goal.copy(home).addScaledVector(forward, STOP), r, p.y);
    if (!box && here.distanceTo(home) < 0.5) p.resigned = false;
    let stands = false;
    if (p.left > 0) {
      const part = Math.min(dt, p.left); here.addScaledVector(p.push, part * 2 * p.left / p.duration); p.left -= part; stands = true;
    } else if (p.clip >= 0) stands = true;
    else if (p.hold > 0) {
      p.hold -= dt; p.step = towards(p.step, Math.min(p.pace, Math.sqrt(14 * p.aside.length())), 7 * dt);
      const side = goal.copy(p.aside).normalize();
      step.copy(p.aside).clampLength(0, p.step * dt); p.aside.sub(step);
      delta.subVectors(home, here).clampLength(0, CATCH * dt).add(home).sub(p.was);
      here.add(step).add(delta).addScaledVector(side, -delta.dot(side));
    } else if (p.sway && p.swaying < 0.9) stands = true;
    else if (p.after > 0) p.after -= dt;
    else if (box) this.byVehicle(p, box, dt, moved);
    else { p.lookFor = 0; here.add(delta.subVectors(home, here).clampLength(0, Math.max(CATCH * dt, moved * 1.5))); }
    p.was.copy(home); if (p.hold <= 0) p.step = 0;
    if (!stands && this.by !== 'car' && this.touches(here, r, player.at)) here.addScaledVector(this.out, this.depth);
    this.walls(p);
    const pace = dt > 0 ? here.distanceTo(p.at) / dt : 0, d = here.distanceTo(home);
    let wanted = heading;
    if (p.lookFor > 0) wanted = p.face;
    else if (p.clip === GESTURE || p.after > 0 && p.hold <= 0 && p.clip < 0) wanted = yaw(delta.subVectors(player.at, here));
    else if (p.clip < 0 && pace > 0.35 && d > 0.12) wanted = yaw(delta.subVectors(here, p.at));
    else if (p.clip >= 0 && Number.isFinite(p.face)) wanted = p.face;
    else if (p.rides && stands) wanted = p.turn;
    p.turn = lerpTurn(p.turn, wanted, eased(10, dt)); p.at.copy(here);
    p.y = lerp(p.y, lerp(m.at[k + 1]!, height(this.city, here.x, here.y, p.y), smoothstep(0.1, 0.8, d)), eased(14, dt));
    p.animate(dt, pace, stands, d, phase, 1 - m.paint[id]! / 16);
    if (d < 0.03 && !box && p.clip < 0 && !p.left && p.hold <= 0 && p.after <= 0 && !p.share && !p.sway && Math.abs(wrap(p.turn - heading)) < 0.06 && Math.abs(fract(phase - p.phase + 0.5) - 0.5) < 0.03) this.release(p);
  }
}
