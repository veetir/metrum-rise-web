// SPDX-License-Identifier: GPL-3.0-or-later
/** Who rides along in the garbage truck, as in the game (garbage_round.gd): gets out where it stands by full bins, brings them one after the other to the lifter at its rear, takes them back and gets in again. */
import type { City, Player } from './city.ts';
import { Pose, seated, stride, type Standing } from './crew.ts';
import { FootWay, type KeepOff } from './foot_way.ts';
import type { Bin, FullBins } from './jobs.ts';
import { Seat, type Door, type Stood } from './seat.ts';
import { footing } from './walker.ts';
import { clamp, eased, lerp, lerpTurn, smoothstep, towards } from './sums.ts';
import type { Spot } from './way.ts';

type Step = 'in_cab' | 'getting_out' | 'searching' | 'to_bin' | 'grab' | 'to_lift' | 'hang' | 'lift' | 'unhang' | 'to_place' | 'set_down' | 'to_cab' | 'getting_in' | 'left';
/** The cab's right door: its clip, hinge and seat. */
const DOOR: Door = { clip: 'climb', takes: 2.1, hinge: [1.145, -3.6], seat: [0.56, -2.74], start: [1.15, 0] };
/** m/s without a bin, with one, and up a step; how fast they turn; metres of a cycle's steps. */
const RUN = 4.8, PUSH = 4, CLIMB = 1.8, TURN = 9, WALK_LONG = 1.5, RUN_LONG = 3.1;
/** The truck stands, and since when; metres from its rear to bins, and to those of a place whose kerb is so near; a detour that is not worth it; two small ones so near each other go together. */
const STAND = 0.4, STAND_S = 0.4, REACH = 20, FAR = 40, DETOUR = 25, PAIR = 1.6;
/** Metres from the bin's middle to who pushes it and to who takes hold; seconds to take hold, to hang it on, up, shaken and down. */
const HOLD = 0.8, TAKE = 1.05, GRAB_S = 0.4, HANG_S = 0.25, UP_S = 1, SHAKE_S = 0.4, DOWN_S = 0.9;
/** A small bin is tipped onto its wheels, about their axle, up and back in its own frame. */
const TILT = 0.42, WHEELS = [0.1, -0.28] as const;
/** The lifter's axle and how far it turns; where bins hang on it, small ones on either side; when a lid falls open, and how far. All up and back in the truck's frame. */
const AXLE = [1.38, 3.8] as const, LIFTS = 2.304, SMALL = [0.45, 0.077, 4.312] as const, BIG = [0, 0, 4.358] as const, LID_FROM = 1.745, LID_TURN = 0.61;
/** Ground nobody walks on; behind it where a way ends, where whoever hangs a bin stands, and waits. */
const TRUCK: KeepOff['rect'] = [-1.6, -4.3, 1.6, 4.3], REAR = 4, BEHIND = 6.3, HANGS = 5.1, WAITS = 5.9, BESIDE = 1.8;
/** From a truck that drove off without them: they run after it, or are in it when nobody sees them. */
const BACK = 30, GONE = 45, /** Emptied bins that are remembered, and how near. */ KEPT = 48, NEAR = 200;

/** Where a bin is drawn: its turn, its front to +z at 0, how far tipped, and how far its lid hangs open. */
export interface Placed { x: number; y: number; z: number; yaw: number; tip: number; lid: number; kind: number }
interface Held extends Placed { key: string; bin: Bin; slot: number }
const big = (b: Bin): boolean => b.kind === 2;
const yawOf = (x: number, z: number): number => Math.atan2(x, z);

export class Helper {
  step: Step = 'in_cab'; readonly pose = new Pose(); readonly seat = new Seat(); /** The bins in hand. */ held: Held[] = []; /** Those that were emptied and stand in their places again. */ readonly left: (Placed & { key: string; place: number })[] = []; /** How far the lifter is up. */ lift = 0;
  private readonly city: City; private readonly empty: (key: string, bin: Bin) => void; private readonly say: (line: string) => void;
  private readonly on: Stood = { x: 0, y: 0, z: 0, heading: 0, wide: 2.5, long: 8 }; private pitch = 0; private stood = 0; private spent = 0;
  private x = 0; private y = 0; private z = 0; /** As a bin's turn: 0 looks along +z. */ private facing = 0; private pace = 0; private line: Spot[] = []; private next = 0; private way: FootWay | undefined; private back: Spot[] = [];
  private readonly barred = new Set<Bin>(); private full: readonly FullBins[] = []; private called = false; private emptied = false; private round = 0; private from = 0; private to = 0;
  private readonly box: Player = { x: 0, y: 0, z: 0, heading: 0, long: 0.5, wide: 0.5, speed: 0, siren: false }; private readonly boxes: readonly Player[] = [this.box];
  constructor(city: City, empty: (key: string, bin: Bin) => void, say: (line: string) => void) { this.city = city; this.empty = empty; this.say = say; this.seat.use(DOOR, this.on); }

  /** Whether the truck has to stand. */
  get out(): boolean { return this.step !== 'in_cab' && this.step !== 'left'; }
  get player(): readonly Player[] { const { box } = this; box.x = this.x; box.y = this.y; box.z = this.z; box.heading = this.pose.heading; box.speed = this.pace; return this.pose.on && !this.pose.clip ? this.boxes : NOBODY; }
  holds(bin: Bin): boolean { return this.held.some(h => h.bin.place === bin.place && h.bin.at[0] === bin.at[0] && h.bin.at[2] === bin.at[2]); }
  /** The driver wants to go on: the bin in hand is finished, and no other fetched. */
  callBack(): void { if (this.called || !this.out) return; this.called = true; if (this.step === 'to_bin') { this.held = []; this.stop(); this.go('searching'); } }
  /** They are in the cab, and every bin in its place. */
  rest(): void { this.held = []; this.stop(); this.step = 'in_cab'; this.lift = 0; this.pose.on = false; this.seat.clear(); this.left.length = 0; this.barred.clear(); }

  /** One frame with the truck there, the full bins around, and whether it is full itself. */
  advance(seconds: number, { x, y, z, heading, pitch }: Standing, speed: number, full: readonly FullBins[], isFull: boolean): void {
    const { on, seat, left } = this; on.x = x; on.y = y; on.z = z; on.heading = heading; this.pitch = pitch; this.full = full; const stands = speed < STAND; this.stood = stands ? this.stood + seconds : 0;
    if (!stands) { this.barred.clear(); this.called = false; } this.spent += seconds; this.pace = 0;
    for (let i = left.length - 1; i >= 0; i--) if (Math.hypot(left[i]!.x - x, left[i]!.z - z) > NEAR) left.splice(i, 1);
    const inside = seat.phase === 'entering', settled = seat.advance(seconds, this.x, this.y, this.z, this.facing + Math.PI); this.move(seconds, stands, isFull, settled && !inside, settled && inside); this.draw(seconds);
  }
  private go(to: Step): void { this.step = to; this.spent = 0; }
  private stop(): void { this.line = []; this.next = 0; this.way = undefined; }
  private world(u: number, v: number): Spot { const { x, y, z, heading } = this.on, c = Math.cos(heading), s = Math.sin(heading); return [x + u * c + v * s, y - v * Math.sin(this.pitch), z - u * s + v * c]; }
  private get truckFront(): number { return this.on.heading + Math.PI; }
  private get arrived(): boolean { return this.next >= this.line.length; }

  private move(seconds: number, stands: boolean, isFull: boolean, gotOut: boolean, gotIn: boolean): void {
    const { seat, on } = this, lost = () => { this.held = []; this.stop(); this.lift = 0; this.go('left'); };
    switch (this.step) {
      case 'in_cab': if (this.stood > STAND_S && !isFull && !this.called && this.reach().length) { const [x, z] = seat.beside(); this.x = x; this.z = z; this.y = footing(this.city, x, z, on.y); this.facing = this.truckFront; seat.leave(x, this.y, z); this.emptied = false; this.go('getting_out'); } break;
      case 'getting_out': if (gotOut) { this.stop(); const [u, v] = [DOOR.hinge![0], DOOR.seat[1] + DOOR.start[1] + 0.45]; this.line = [this.world(u + 0.55, v), this.world(u + BESIDE - 1.1, v)]; this.go('searching'); } break;
      case 'searching': this.follow(seconds, RUN); if (!stands) lost(); else if (this.arrived) this.seek(isFull); break;
      case 'to_bin': this.follow(seconds, RUN); if (!stands) lost(); else if (this.arrived) this.takeHold(); break;
      case 'grab': {
        this.swing(); if (!stands) { lost(); break; } if (this.spent < GRAB_S) break;
        this.way ??= this.find([this.world(0, BEHIND)]); if (!this.way.search(4)) break; const { points } = this.way; this.way = undefined;
        if (!points.length) { for (const h of this.held) this.barred.add(h.bin); this.held = []; this.stop(); this.say('The helper finds no way to the truck'); this.go('searching'); break; }
        this.line = points; this.next = 1; this.back = [...points].reverse(); this.go('to_lift'); break;
      }
      case 'to_lift': this.follow(seconds, PUSH); if (!stands) lost(); else if (this.arrived && this.roll(seconds, HANGS)) this.go('hang'); break;
      case 'hang': this.face(this.truckFront, seconds); if (this.spent >= HANG_S) this.go('lift'); break;
      case 'lift': {
        if (this.spent < UP_S) this.roll(seconds, WAITS); else if (!this.emptied) { this.emptied = true; for (const h of this.held) this.empty(h.key, h.bin); } else if (this.spent > UP_S + SHAKE_S + 0.3) this.roll(seconds, HANGS);
        const down = smoothstep(UP_S + SHAKE_S, UP_S + SHAKE_S + DOWN_S, this.spent), shaken = this.spent - UP_S; this.lift = LIFTS * (smoothstep(0, UP_S, this.spent) - down) - (shaken > 0 && shaken < SHAKE_S ? 0.1 * Math.abs(Math.sin(shaken / SHAKE_S * Math.PI * 2)) : 0);
        if (down >= 1) { this.lift = 0; this.go('unhang'); } break;
      }
      case 'unhang': this.face(on.heading, seconds); if (this.spent >= HANG_S) { this.line = [this.world(0, BEHIND), ...this.back]; this.next = 0; this.go('to_place'); } break;
      case 'to_place': this.follow(seconds, PUSH); if (this.arrived) { const { x, z } = this.middle; this.from = this.facing + Math.PI; this.to = yawOf(x - this.x, z - this.z); this.go('set_down'); } break;
      case 'set_down': this.swing(); if (this.spent >= GRAB_S) { this.putBack(); this.stop(); this.emptied = false; this.go(stands ? 'searching' : 'left'); } break;
      case 'to_cab': this.follow(seconds, RUN); if (!stands) lost(); else if (this.arrived) { seat.come(this.x, this.z); this.go('getting_in'); } break;
      case 'getting_in':
        if (gotIn) this.go('in_cab'); else if (seat.phase === 'coming') { if (!stands) { seat.clear(); lost(); } else if (seat.wayX || seat.wayZ) this.walkTo(this.x + seat.wayX * 9, this.z + seat.wayZ * 9, RUN * Math.hypot(seat.wayX, seat.wayZ), seconds); else this.face(this.truckFront, seconds); } break;
      case 'left': {
        const far = Math.hypot(this.x - on.x, this.z - on.z); if (far > GONE) this.go('in_cab'); else if (this.stood > STAND_S && far < BACK) { this.stop(); this.go('searching'); }
      }
    }
  }

  /** The full bins to fetch from here, nearest first. */
  private reach(): { key: string; bin: Bin; far: number }[] {
    const [x, y, z] = this.world(0, REAR), out: { key: string; bin: Bin; far: number }[] = [];
    for (const f of this.full) { const most = Math.hypot(f.kerb[0] - this.on.x, f.kerb[2] - this.on.z) < REACH ? FAR : REACH; for (const bin of f.bins) { const far = Math.hypot(bin.at[0] - x, bin.at[2] - z); if (bin.kind < 3 && far < most && Math.abs(bin.at[1] - y) < 4 && !this.barred.has(bin) && !this.told(bin)) out.push({ key: f.key, bin, far }); } }
    return out.sort((a, b) => a.far - b.far);
  }
  /** Answers come anew with other objects: the same bin is told by its place. */
  private told(bin: Bin): boolean { for (const b of this.barred) if (b.at[0] === bin.at[0] && b.at[2] === bin.at[2]) return true; return false; }
  private seek(isFull: boolean): void {
    if (!this.held.length) {
      const near = isFull || this.called ? [] : this.reach(), [first] = near; if (!first) { this.seekHome(); return; }
      const other = big(first.bin) ? undefined : near.find(n => n !== first && n.key === first.key && !big(n.bin) && Math.hypot(n.bin.at[0] - first.bin.at[0], n.bin.at[2] - first.bin.at[2]) < PAIR);
      this.held = [first, other].flatMap(n => (n ? [{ key: n.key, bin: n.bin, slot: 0, x: n.bin.at[0], y: n.bin.at[1], z: n.bin.at[2], yaw: n.bin.yaw, tip: 0, lid: 0, kind: n.bin.kind }] : [])); this.way = undefined; this.round = 0;
    }
    const { x, z } = this.middle, { yaw } = this.held[0]!.bin, s = Math.sin(yaw), c = Math.cos(yaw), y = this.held[0]!.bin.at[1];
    // From before their fronts, or beside them where something is in the way.
    this.way ??= this.find([[x + s * TAKE, y, z + c * TAKE], [x + c * TAKE, y, z - s * TAKE], [x - c * TAKE, y, z + s * TAKE]]); if (!this.way.search(4)) return; const { points } = this.way; this.way = undefined;
    if (!points.length) { for (const h of this.held) this.barred.add(h.bin); this.held = []; if (!this.reach().length) this.say('The helper finds no way to the bins'); return; }
    this.line = points; this.next = 1; this.go('to_bin');
  }
  /** To beside the cab's door, or round the truck's corners where something is close beside it; without a way they are at the door. */
  private seekHome(): void {
    const u = DOOR.hinge![0] + 0.7; this.way ??= this.find(this.round ? [this.world(u, -BEHIND), this.world(u, BEHIND)] : [this.world(u, DOOR.hinge![1] + 1.2)]); if (!this.way.search(4)) return;
    const { points } = this.way; this.way = undefined; if (points.length) { this.round = 0; this.line = points; this.next = 1; this.go('to_cab'); return; } if (!this.round) { this.round = 1; return; }
    this.round = 0; const [x, z] = this.seat.beside(); this.x = x; this.z = z; this.seat.come(x, z); this.go('getting_in');
  }
  private find(goals: readonly Spot[]): FootWay {
    const { on } = this, off: KeepOff[] = [{ x: on.x, z: on.z, heading: on.heading, rect: TRUCK }], start: Spot = [this.x, this.y, this.z], half = Math.hypot(goals[0]![0] - this.x, goals[0]![2] - this.z);
    const add = (x: number, z: number, heading: number, large: boolean) => { if (Math.hypot(x - this.x, z - this.z) < half + 25) { const w = large ? 0.9 : 0.5, d = large ? 0.7 : 0.6; off.push({ x, z, heading, rect: [-w, -d, w, d] }); } };
    // Nor through the bins that stay.
    const taken = this.step !== 'searching'; for (const f of this.full) for (const b of f.bins) if (!(taken && this.holds(b))) add(b.at[0], b.at[2], b.yaw, big(b)); for (const l of this.left) add(l.x, l.z, l.yaw, l.kind === 2);
    return new FootWay(this.city, this.city.cars(this.x, this.z, half + 25), start, goals, off, DETOUR);
  }
  private get middle(): { x: number; z: number } { const [a, b = a] = this.held; return { x: (a!.bin.at[0] + b!.bin.at[0]) / 2, z: (a!.bin.at[2] + b!.bin.at[2]) / 2 }; }

  /** The bins swing round them to the side that they leave by. */
  private takeHold(): void {
    const { held, on } = this, [a, b] = held, { x, z } = this.middle, [bx, , bz] = this.world(0, BEHIND);
    if (b) { const { yaw } = a!.bin, first = Math.cos(yaw) * (a!.bin.at[0] - b.bin.at[0]) - Math.sin(yaw) * (a!.bin.at[2] - b.bin.at[2]) > 0; a!.slot = first ? SMALL[0] : -SMALL[0]; b.slot = -a!.slot; }
    else if (!big(a!.bin)) a!.slot = (this.x - on.x) * Math.cos(on.heading) - (this.z - on.z) * Math.sin(on.heading) < 0 ? -SMALL[0] : SMALL[0];
    this.from = yawOf(x - this.x, z - this.z); this.to = yawOf(bx - this.x, bz - this.z); this.way = undefined; this.go('grab');
  }
  private swing(): void { this.facing = lerpTurn(this.from, this.to, smoothstep(0, GRAB_S, this.spent)); }
  private putBack(): void { for (const { key, bin } of this.held) { this.left.push({ key, place: bin.place, kind: bin.kind, x: bin.at[0], y: bin.at[1], z: bin.at[2], yaw: bin.yaw, tip: 0, lid: 0 }); if (this.left.length > KEPT) this.left.shift(); } this.held = []; }

  private follow(seconds: number, pace: number): void { const to = this.line[this.next]; if (to && this.walkTo(to[0], to[2], pace, seconds)) this.next++; }
  private walkTo(x: number, z: number, pace: number, seconds: number): boolean {
    const dx = x - this.x, dz = z - this.z, far = Math.hypot(dx, dz), step = Math.min(pace * seconds, far); if (far > 1e-6) { this.x += dx / far * step; this.z += dz / far * step; }
    this.y = towards(this.y, footing(this.city, this.x, this.z, this.y), CLIMB * seconds); if (far > 0.05) this.face(yawOf(dx, dz), seconds); this.pace = pace; return far <= pace * seconds + 0.02;
  }
  /** Along the truck's middle behind it, turned to it; whether they are there. */
  private roll(seconds: number, v: number): boolean {
    const [x, , z] = this.world(0, v), far = Math.hypot(x - this.x, z - this.z); if (far < 0.03) return true;
    const facing = this.facing; this.walkTo(x, z, PUSH * 0.6, seconds); this.facing = facing; this.face(this.truckFront, seconds); return false;
  }
  private face(yaw: number, seconds: number): void { this.facing = lerpTurn(this.facing, yaw, eased(TURN, seconds)); }

  private draw(seconds: number): void {
    const { pose: p, seat, on, step } = this; p.on = step !== 'left' || Math.hypot(this.x - on.x, this.z - on.z) < GONE; p.clip = ''; p.tilt = 0; if (!p.on) return;
    if (step === 'in_cab') seat.sit(); if (step === 'in_cab' || seat.holds) { seated(p, seat, on, this.pitch); return; }
    p.x = this.x; p.y = this.y; p.z = this.z; p.heading = this.facing + Math.PI; stride(p, this.pace, seconds, WALK_LONG, RUN_LONG);
    const pulls = step === 'to_place' || step === 'unhang', holds = pulls || step === 'grab' || step === 'to_lift' || step === 'hang' || step === 'set_down', how = pulls ? 'pull' : 'push'; if (holds && p.held !== how) { p.held = how; p.grip = Math.min(p.grip, 0.4); } p.grip = towards(p.grip, holds ? 1 : 0, 5 * seconds);
    for (const h of this.held) this.put(h);
  }
  /** Where a bin in hand is. */
  private put(h: Held): void {
    const { step, spent, facing } = this, share = smoothstep(0, GRAB_S, spent), hung = smoothstep(0, HANG_S, spent), front = this.truckFront; h.lid = 0;
    switch (step) {
      case 'grab': this.swung(h, share, this.to); break; case 'set_down': this.swung(h, 1 - share, this.from); break;
      case 'to_lift': this.pushed(h, facing, facing, 1); break; case 'to_place': this.pushed(h, facing + Math.PI, facing + Math.PI, 1); break;
      case 'hang': this.pushed(h, facing, facing, 1); this.hung(h, hung); break; case 'unhang': this.pushed(h, front, front, 1); this.hung(h, 1 - hung); break;
      case 'lift': this.hung(h, 1); h.lid = LID_TURN * clamp((this.lift - LID_FROM) / (LIFTS - LID_FROM), 0, 1); break;
    }
  }
  /** Between its own place and rolled along. */
  private swung(h: Held, share: number, yaw: number): void { this.pushed(h, this.facing, lerpTurn(h.bin.yaw, yaw, share), share); const { at, yaw: own } = h.bin, s = 1 - smoothstep(0, 0.3, share); this.mix(h, at[0], at[1], at[2], own, 0, s); }
  /** Before whoever stands there, towards `yaw`, its front turned to `front`, tipped by a share. */
  private pushed(h: Held, yaw: number, front: number, share: number): void {
    const far = lerp(TAKE, HOLD, share), s = Math.sin(front), c = Math.cos(front), pair = this.held.length > 1 ? h.slot : 0, tip = big(h.bin) ? 0 : -TILT * share, ct = Math.cos(tip), st = Math.sin(tip), [up, aft] = WHEELS, dz = aft - (st * up + ct * aft);
    h.x = this.x + Math.sin(yaw) * far - c * pair + s * dz; h.y = this.y + up - (ct * up - st * aft); h.z = this.z + Math.cos(yaw) * far + s * pair + c * dz; h.yaw = front; h.tip = tip;
  }
  /** On the lifter, as far as that is up. */
  private hung(h: Held, share: number): void {
    const [u, y, v] = big(h.bin) ? BIG : [h.slot, SMALL[1], SMALL[2]] as const, c = Math.cos(this.lift), s = Math.sin(this.lift), dy = y - AXLE[0], dv = v - AXLE[1], hy = AXLE[0] + c * dy + s * dv, hv = AXLE[1] - s * dy + c * dv, cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const [x, , z] = this.world(u, sp * hy + cp * hv); this.mix(h, x, this.on.y + cp * hy - sp * hv, z, this.truckFront, this.lift - this.pitch, share);
  }
  private mix(h: Held, x: number, y: number, z: number, yaw: number, tip: number, s: number): void { h.x = lerp(h.x, x, s); h.y = lerp(h.y, y, s); h.z = lerp(h.z, z, s); h.yaw = lerpTurn(h.yaw, yaw, s); h.tip = lerp(h.tip, tip, s); }
}
const NOBODY: readonly Player[] = [];
