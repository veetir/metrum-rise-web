// SPDX-License-Identifier: GPL-3.0-or-later
/** Who rides along in the garbage truck, as in the game (garbage_round.gd): gets out where it stands by full bins, brings them one after the other to the lifter at its rear, takes them back and gets in again. */
import type { City, Player } from './city.ts';
import { Pose, seated, stride, type Standing } from './crew.ts';
import { FootWay, within, type KeepOff } from './foot_way.ts';
import type { Bin, FullBins } from './jobs.ts';
import { Seat, type Door, type Stood } from './seat.ts';
import { footing } from './walker.ts';
import { lying, same, type Fall, type Placed } from './yard_bins.ts';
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
const HOLD = 0.8, TAKE = 1.05, GRAB_S = 0.4, HANG_S = 0.25, UP_S = 1, SHAKE_S = 0.4, DOWN_S = 0.9, /** One that lies is stood up first. */ STAND_UP_S = 3;
/** A small bin is tipped onto its wheels, about their axle, up and back in its own frame. */
const TILT = 0.42, WHEELS = [0.1, -0.28] as const;
/** The lifter's axle and how far it turns; where bins hang on it, small ones on either side; when a lid falls open, and how far. All up and back in the truck's frame. */
const AXLE = [1.38, 3.8] as const, LIFTS = 2.304, SMALL = [0.45, 0.077, 4.312] as const, BIG = [0, 0, 4.358] as const, LID_FROM = 1.745, LID_TURN = 0.61;
/** Ground nobody walks on; behind it where a way ends, where whoever hangs a bin stands, and waits. */
const TRUCK: KeepOff['rect'] = [-1.6, -4.3, 1.6, 4.3], REAR = 4, BEHIND = 6.3, HANGS = 5.1, WAITS = 5.9, BESIDE = 1.8;
/** From a truck that drove off without them: they run after it, or are in it when nobody sees them. */
const BACK = 30, GONE = 45;
/** The shed in its own frame, right, up and ahead: its ground, where one stands before it, its sill, the seconds its door takes, and its height over the yard. The bins of one are walked in so many trips, and the rest counts with the last. */
const SHED: KeepOff['rect'] = [-2.2, -2.8, 2.2, 2.8], FRONT = 4, SILL = 2.3, DOOR_S = 0.9, FLOOR = 0.03, TRIPS = 2;

export interface Held extends Placed { key: string; bin: Bin; slot: number; shed: Fall | undefined; /** Of the sacks beside it one rides along. */ sack: boolean }
/** A shed whose door is open so far, 0 to 1. */
export interface Hut { key: string; at: Fall; open: number }
const big = (b: Bin): boolean => b.kind === 2;
/** The ground under its middle, standing or lying. */
const groundOf = (b: Bin): Fall | Spot => b.fall ?? b.at;
const yawOf = (x: number, z: number): number => Math.atan2(x, z);

export class Helper {
  step: Step = 'in_cab'; readonly pose = new Pose(); readonly seat = new Seat(); /** The bins in hand. */ held: Held[] = []; hut: Hut | undefined; /** How far the lifter is up. */ lift = 0;
  private readonly city: City; private readonly empty: (key: string, bin: Bin) => void; private readonly say: (line: string) => void;
  private readonly on: Stood = { x: 0, y: 0, z: 0, heading: 0, wide: 2.5, long: 8 }; private pitch = 0; private stood = 0; private spent = 0;
  private x = 0; private y = 0; private z = 0; /** As a bin's turn: 0 looks along +z. */ private facing = 0; private pace = 0; private line: Spot[] = []; private next = 0; private way: FootWay | undefined; private back: Spot[] = []; private whole = 0;
  private readonly barred = new Set<Bin>(); private full: readonly FullBins[] = []; private called = false; private emptied = false; private taken = false; private readonly trips = new Map<string, number>(); private round = 0; private from = 0; private to = 0;
  private readonly box: Player = { x: 0, y: 0, z: 0, heading: 0, long: 0.5, wide: 0.5, speed: 0, siren: false }; private readonly boxes: readonly Player[] = [this.box];
  constructor(city: City, empty: (key: string, bin: Bin) => void, say: (line: string) => void) { this.city = city; this.empty = empty; this.say = say; this.seat.use(DOOR, this.on); }

  /** Whether the truck has to stand. */
  get out(): boolean { return this.step !== 'in_cab' && this.step !== 'left'; }
  get player(): readonly Player[] { const { box } = this; box.x = this.x; box.y = this.y; box.z = this.z; box.heading = this.pose.heading; box.speed = this.pace; return this.pose.on && !this.pose.clip ? this.boxes : NOBODY; }
  holds(bin: Bin): boolean { return this.held.some(h => h.bin.place === bin.place && h.bin.at[0] === bin.at[0] && h.bin.at[2] === bin.at[2]); }
  /** The driver wants to go on: the bin in hand is finished, and no other fetched. */
  callBack(): void { if (this.called || !this.out) return; this.called = true; if (this.step === 'to_bin' && !this.held[0]!.shed) { this.held = []; this.stop(); this.go('searching'); } }
  /** They are in the cab, and every bin in its place. */
  rest(): void { this.putBack(); this.shut(); this.stop(); this.step = 'in_cab'; this.lift = 0; this.pose.on = false; this.seat.clear(); this.barred.clear(); }

  /** One frame with the truck there, the full bins around, and whether it is full itself. */
  advance(seconds: number, { x, y, z, heading, pitch }: Standing, speed: number, full: readonly FullBins[], isFull: boolean): void {
    const { on, seat } = this; on.x = x; on.y = y; on.z = z; on.heading = heading; this.pitch = pitch; this.full = full; const stands = speed < STAND; this.stood = stands ? this.stood + seconds : 0;
    if (!stands) { this.barred.clear(); this.called = false; } this.spent += seconds; this.pace = 0;
    const inside = seat.phase === 'entering', settled = seat.advance(seconds, this.x, this.y, this.z, this.facing + Math.PI); this.move(seconds, stands, isFull, settled && !inside, settled && inside); if (this.hut && !WALKS.has(this.step)) this.door(seconds, false); this.draw(seconds);
  }
  private go(to: Step): void { this.step = to; this.spent = 0; }
  private stop(): void { this.line = []; this.next = 0; this.way = undefined; }
  private world(u: number, v: number): Spot { const { x, y, z, heading } = this.on, c = Math.cos(heading), s = Math.sin(heading); return [x + u * c + v * s, y - v * Math.sin(this.pitch), z - u * s + v * c]; }
  private get truckFront(): number { return this.on.heading + Math.PI; }
  private get arrived(): boolean { return this.next >= this.line.length; }

  private move(seconds: number, stands: boolean, isFull: boolean, gotOut: boolean, gotIn: boolean): void {
    const { seat, on } = this, lost = () => { this.putBack(); this.shut(); this.stop(); this.lift = 0; this.go('left'); }, shed = this.held[0]?.shed;
    switch (this.step) {
      case 'in_cab': if (this.stood > STAND_S && !isFull && !this.called && this.reach().length) { const [x, z] = seat.beside(); this.x = x; this.z = z; this.y = footing(this.city, x, z, on.y); this.facing = this.truckFront; seat.leave(x, this.y, z); this.emptied = false; this.trips.clear(); this.go('getting_out'); } break;
      case 'getting_out': if (gotOut) { this.stop(); const [u, v] = [DOOR.hinge![0], DOOR.seat[1] + DOOR.start[1] + 0.45]; this.line = [this.world(u + 0.55, v), this.world(u + BESIDE - 1.1, v)]; this.go('searching'); } break;
      case 'searching': this.follow(seconds, RUN); if (!stands) lost(); else if (this.arrived) this.seek(isFull); break;
      case 'to_bin': this.follow(seconds, RUN); this.door(seconds, !!shed && this.toGo < 6.5); if (!stands) lost(); else if (this.arrived) this.takeHold(); break;
      case 'grab': {
        this.swing(); if (!stands) { lost(); break; } if (this.spent < GRAB_S + this.rises) break;
        this.way ??= this.find([this.world(0, BEHIND)], shed && inShed(shed, FRONT)); if (!this.way.search(4)) break; const { points } = this.way; this.way = undefined;
        if (!points.length) { for (const h of this.held) this.barred.add(h.bin); this.putBack(); this.shut(); this.stop(); this.say('The helper finds no way to the truck'); this.go('searching'); break; }
        this.line = shed ? [[this.x, this.y, this.z], inShed(shed, SILL), ...points] : points; this.next = 1; this.back = [...this.line].reverse(); this.whole = this.toGo; this.go('to_lift'); break;
      }
      case 'to_lift': this.follow(seconds, PUSH); this.door(seconds, !!shed && this.toGo > this.whole - 5); if (!stands) lost(); else if (this.arrived && this.roll(seconds, HANGS)) this.go('hang'); break;
      case 'hang': this.face(this.truckFront, seconds); if (this.spent >= HANG_S) this.go('lift'); break;
      case 'lift': {
        if (this.spent < UP_S) this.roll(seconds, WAITS); else if (!this.emptied) { this.emptied = true; this.unload(); } else if (this.spent > UP_S + SHAKE_S + 0.3) this.roll(seconds, HANGS);
        const down = smoothstep(UP_S + SHAKE_S, UP_S + SHAKE_S + DOWN_S, this.spent), shaken = this.spent - UP_S; this.lift = LIFTS * (smoothstep(0, UP_S, this.spent) - down) - (shaken > 0 && shaken < SHAKE_S ? 0.1 * Math.abs(Math.sin(shaken / SHAKE_S * Math.PI * 2)) : 0);
        if (down >= 1) { this.lift = 0; this.go('unhang'); } break;
      }
      case 'unhang': this.face(on.heading, seconds); if (this.spent >= HANG_S) {
        // From where it lay they came another way.
        if (this.held[0]!.bin.fall) { this.way ??= this.find(this.before(true), this.world(0, BEHIND)); if (!this.way.search(4)) break; const { points } = this.way; this.way = undefined; if (points.length) this.back = points; }
        this.line = [this.world(0, BEHIND), ...this.back]; this.next = 0; this.go('to_place'); } break;
      case 'to_place': this.follow(seconds, PUSH); this.door(seconds, !!shed && this.toGo < 7); if (this.arrived) { const { x, z } = this.homes; this.from = this.facing + Math.PI; this.to = yawOf(x - this.x, z - this.z); this.go('set_down'); } break;
      case 'set_down': this.swing(); this.door(seconds, !!shed); if (this.spent >= GRAB_S) { this.putBack(); this.stop(); if (shed) this.line = [inShed(shed, SILL), inShed(shed, FRONT)]; this.emptied = false; this.go(stands ? 'searching' : 'left'); } break;
      case 'to_cab': this.follow(seconds, RUN); if (!stands) lost(); else if (this.arrived) { seat.come(this.x, this.z); this.go('getting_in'); } break;
      case 'getting_in':
        if (gotIn) this.go('in_cab'); else if (seat.phase === 'coming') { if (!stands) { seat.clear(); lost(); } else if (seat.wayX || seat.wayZ) this.walkTo(this.x + seat.wayX * 9, this.z + seat.wayZ * 9, RUN * Math.hypot(seat.wayX, seat.wayZ), seconds); else this.face(this.truckFront, seconds); } break;
      case 'left': {
        const far = Math.hypot(this.x - on.x, this.z - on.z); if (far > GONE) this.go('in_cab'); else if (this.stood > STAND_S && far < BACK) { this.stop(); this.go('searching'); }
      }
    }
  }

  /** The full bins to fetch from here, nearest first. */
  private reach(): { key: string; bin: Bin; far: number; shed: Fall | undefined }[] {
    const [x, y, z] = this.world(0, REAR), out: { key: string; bin: Bin; far: number; shed: Fall | undefined }[] = [];
    for (const f of this.full) { const most = Math.hypot(f.kerb[0] - this.on.x, f.kerb[2] - this.on.z) < REACH ? FAR : REACH; for (const bin of f.bins) { const at = groundOf(bin), far = Math.hypot(at[0] - x, at[2] - z); if (bin.kind < 3 && far < most && Math.abs(bin.at[1] - y) < 4 && !this.barred.has(bin) && !this.told(bin)) out.push({ key: f.key, bin, far, shed: f.shed ?? undefined }); } }
    return out.sort((a, b) => a.far - b.far);
  }
  /** Answers come anew with other objects: the same bin is told by its place. */
  private told(bin: Bin): boolean { for (const b of this.barred) if (b.at[0] === bin.at[0] && b.at[2] === bin.at[2]) return true; return false; }
  private seek(isFull: boolean): void {
    if (!this.held.length) {
      const near = isFull || this.called ? [] : this.reach(), [first] = near; if (!first) { this.seekHome(); return; }
      const other = big(first.bin) || first.bin.fall ? undefined : near.find(n => n !== first && n.key === first.key && !big(n.bin) && !n.bin.fall && Math.hypot(n.bin.at[0] - first.bin.at[0], n.bin.at[2] - first.bin.at[2]) < PAIR);
      this.held = [first, other].flatMap(n => (n ? [{ key: n.key, bin: n.bin, slot: 0, shed: n.shed, sack: n.bin.sacks > 0, x: n.bin.at[0], y: n.bin.at[1], z: n.bin.at[2], yaw: n.bin.yaw, tip: 0, lid: 0 }] : [])); this.way = undefined; this.round = 0;
    }
    const { shed } = this.held[0]!; this.way ??= this.find(shed ? [inShed(shed, FRONT)] : this.before()); if (!this.way.search(4)) return; const { points } = this.way; this.way = undefined;
    if (!points.length) { for (const h of this.held) this.barred.add(h.bin); this.held = []; if (!this.reach().length) this.say('The helper finds no way to the bins'); return; }
    this.line = shed ? [...points, inShed(shed, SILL), this.before()[0]!] : points; this.next = 1; this.go('to_bin');
  }
  /** From before their fronts, or beside them where something is in the way. */
  private before(home = false): Spot[] {
    const { x, z } = home ? this.homes : this.middle, { bin } = this.held[0]!, yaw = home ? bin.yaw : bin.fall?.[3] ?? bin.yaw, s = Math.sin(yaw), c = Math.cos(yaw), y = home ? bin.at[1] : groundOf(bin)[1];
    return [[x + s * TAKE, y, z + c * TAKE], [x + c * TAKE, y, z - s * TAKE], [x - c * TAKE, y, z + s * TAKE]];
  }
  /** To beside the cab's door, or round the truck's corners where something is close beside it; without a way they are at the door. */
  private seekHome(): void {
    const u = DOOR.hinge![0] + 0.7; this.way ??= this.find(this.round ? [this.world(u, -BEHIND), this.world(u, BEHIND)] : [this.world(u, DOOR.hinge![1] + 1.2)]); if (!this.way.search(4)) return;
    const { points } = this.way; this.way = undefined; if (points.length) { this.round = 0; this.line = points; this.next = 1; this.go('to_cab'); return; } if (!this.round) { this.round = 1; return; }
    this.round = 0; const [x, z] = this.seat.beside(); this.x = x; this.z = z; this.seat.come(x, z); this.go('getting_in');
  }
  private find(goals: readonly Spot[], from: Spot = [this.x, this.y, this.z]): FootWay {
    const { on } = this, shed = this.held[0]?.shed, off: KeepOff[] = [{ x: on.x, z: on.z, heading: on.heading, rect: TRUCK }], half = Math.hypot(goals[0]![0] - from[0], goals[0]![2] - from[2]); if (shed) off.push({ x: shed[0], z: shed[2], heading: shed[3], rect: SHED });
    const add = (b: Bin) => { const [x, , z] = groundOf(b), large = big(b); if (Math.hypot(x - from[0], z - from[2]) < half + 25) { const w = b.fall ? large ? 0.89 : 0.5 : large ? 0.9 : 0.5, d = b.fall ? large ? 0.79 : 0.74 : large ? 0.7 : 0.6; off.push({ x, z, heading: b.fall?.[3] ?? b.yaw, rect: [-w, -d, w, d] }); } };
    // Nor through the bins that stay.
    const taken = this.step !== 'searching'; for (const f of this.full) if (!f.shed) for (const b of f.bins) if (!(taken && this.holds(b))) add(b);
    return new FootWay(this.city, this.city.cars(from[0], from[2], half + 25), from, goals, off, DETOUR);
  }
  private get middle(): { x: number; z: number } { const { held } = this, [a] = held, at = groundOf(a!.bin); return held.length > 1 ? this.homes : { x: at[0], z: at[2] }; }
  /** The same where they belong. */
  private get homes(): { x: number; z: number } { const [a, b = a] = this.held; return { x: (a!.bin.at[0] + b!.bin.at[0]) / 2, z: (a!.bin.at[2] + b!.bin.at[2]) / 2 }; }

  /** The bins swing round them to the side that they leave by. */
  private takeHold(): void {
    const { held, on, city } = this, [a, b] = held; if (held.some(h => moved(city.bins.find(h.key, h.bin.place), h.bin))) { this.held = []; this.stop(); this.go('searching'); return; }
    for (const h of held) city.bins.hold(h.key, h.bin.place, true); this.taken = true;
    const { shed } = a!, out = shed && inShed(shed, SILL), { x, z } = this.middle, [bx, , bz] = out ?? this.world(0, BEHIND);
    if (b) { const { yaw } = a!.bin, first = Math.cos(yaw) * (a!.bin.at[0] - b.bin.at[0]) - Math.sin(yaw) * (a!.bin.at[2] - b.bin.at[2]) > 0; a!.slot = first ? SMALL[0] : -SMALL[0]; b.slot = -a!.slot; }
    else if (!big(a!.bin)) a!.slot = (this.x - on.x) * Math.cos(on.heading) - (this.z - on.z) * Math.sin(on.heading) < 0 ? -SMALL[0] : SMALL[0];
    this.from = yawOf(x - this.x, z - this.z); this.to = yawOf(bx - this.x, bz - this.z); this.way = undefined; this.go('grab');
  }
  private swing(): void { this.facing = lerpTurn(this.from, this.to, smoothstep(this.rises, this.rises + GRAB_S, this.spent)); }
  /** Seconds in which they stand it up. */
  private get rises(): number { return this.step === 'grab' && this.held[0]?.bin.fall ? STAND_UP_S : 0; }
  private putBack(): void { if (this.taken) for (const { key, bin } of this.held) this.city.bins.hold(key, bin.place, false); this.taken = false; this.held = []; }
  /** What they hold is in the truck, and with the last trip to a shed all that is in it. */
  private unload(): void {
    const { held, full } = this, { key, shed } = held[0]!, take = (key: string, bin: Bin) => { this.city.bins.empty(key, bin.place); this.empty(key, bin); }; for (const h of held) { h.sack = false; take(key, h.bin); } if (!shed) return;
    const trips = (this.trips.get(key) ?? 0) + 1; this.trips.set(key, trips); if (trips >= TRIPS) for (const bin of full.find(f => f.key === key)?.bins ?? []) if (!this.holds(bin)) take(key, bin);
  }
  /** Moves the door of the shed they are at, which is drawn in place of the one that stands there. */
  private door(seconds: number, wide: boolean): void {
    if (!this.hut) { if (!wide) return; const { key, shed } = this.held[0]!; this.hut = { key, at: shed!, open: 0 }; this.city.bins.open(key, true); }
    this.hut.open = towards(this.hut.open, wide ? 1 : 0, seconds / DOOR_S); if (!wide && this.hut.open <= 0) this.shut();
  }
  private shut(): void { if (this.hut) this.city.bins.open(this.hut.key, false); this.hut = undefined; }
  /** Metres of the line that are left. */
  private get toGo(): number { const { line } = this; let far = 0, { x, z } = this; for (let i = this.next; i < line.length; i++) { far += Math.hypot(line[i]![0] - x, line[i]![2] - z); [x, , z] = line[i]!; } return far; }
  private floor(): number { const at = this.held[0]?.shed ?? this.hut?.at; return at && within({ x: at[0], z: at[2], heading: at[3], rect: SHED }, this.x, this.z) ? at[1] + FLOOR : footing(this.city, this.x, this.z, this.y); }

  private follow(seconds: number, pace: number): void { const to = this.line[this.next]; if (to && this.walkTo(to[0], to[2], pace, seconds)) this.next++; }
  private walkTo(x: number, z: number, pace: number, seconds: number): boolean {
    const dx = x - this.x, dz = z - this.z, far = Math.hypot(dx, dz), step = Math.min(pace * seconds, far); if (far > 1e-6) { this.x += dx / far * step; this.z += dz / far * step; }
    this.y = towards(this.y, this.floor(), CLIMB * seconds); if (far > 0.05) this.face(yawOf(dx, dz), seconds); this.pace = pace; return far <= pace * seconds + 0.02;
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
    const { step, spent, facing } = this, share = smoothstep(this.rises, this.rises + GRAB_S, spent), hung = smoothstep(0, HANG_S, spent), front = this.truckFront; h.lid = 0;
    switch (step) {
      case 'grab': if (h.bin.fall) this.raised(h, h.bin.fall, share); else this.swung(h, share, this.to); break; case 'set_down': this.swung(h, 1 - share, this.from); break;
      case 'to_lift': this.pushed(h, facing, facing, 1); break; case 'to_place': this.pushed(h, facing + Math.PI, facing + Math.PI, 1); break;
      case 'hang': this.pushed(h, facing, facing, 1); this.hung(h, hung); break; case 'unhang': this.pushed(h, front, front, 1); this.hung(h, 1 - hung); break;
      case 'lift': this.hung(h, 1); h.lid = LID_TURN * clamp((this.lift - LID_FROM) / (LIFTS - LID_FROM), 0, 1); break;
    }
  }
  /** Between its own place and rolled along. */
  private swung(h: Held, share: number, yaw: number): void { this.pushed(h, this.facing, lerpTurn(h.bin.yaw, yaw, share), share); const { at, yaw: own } = h.bin, s = 1 - smoothstep(0, 0.3, share); this.mix(h, at[0], at[1], at[2], own, 0, s); }
  /** From where it lies up on its foot, and from there rolled along. */
  private raised(h: Held, fall: Fall, share: number): void {
    this.pushed(h, this.facing, this.to, share); if (share >= 1) return; const { x, y, z, yaw, tip } = h, up = smoothstep(0, STAND_UP_S, this.spent);
    lying(fall, h.bin.kind, h); this.mix(h, fall[0], fall[1], fall[2], h.bin.yaw, 0, up); h.lid *= 1 - up; this.mix(h, x, y, z, yaw, tip, share);
  }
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
/** The steps in which a shed's door is theirs to move. */
const WALKS = new Set<Step>(['to_bin', 'grab', 'to_lift', 'to_place', 'set_down']);
/** So far ahead of a shed's middle. */
const inShed = (s: Fall, ahead: number): Spot => [s[0] + Math.sin(s[3]) * ahead, s[1] + (ahead < FRONT ? FLOOR : 0), s[2] + Math.cos(s[3]) * ahead];
/** A car may have moved a bin while they walked. */
const moved = (stands: { fall: Fall | undefined } | undefined, { fall }: Bin): boolean => !!stands && !same(stands.fall, fall ?? undefined);
