// SPDX-License-Identifier: GPL-3.0-or-later
/** Two medics and their stretcher: they run from the ambulance to whoever is ill, lay them on it and wheel them back in by the rear doors, and at the hospital in by its door. When the ambulance leaves without them they still lay the patient down, and wait there. */
import type { City, Player } from './city.ts';
import { AMBULANCE, floorAt, headingOf, Line, Pose, Rear, stride, type Standing } from './crew.ts';
import { FootWay } from './foot_way.ts';
import { clamp, eased, lerp, lerpTurn, smoothstep, towards, turned } from './sums.ts';
import type { Spot } from './way.ts';

type Step = 'away' | 'searching' | 'opening' | 'out' | 'lifting' | 'waiting' | 'searching_back' | 'back' | 'shutting' | 'aboard' | 'searching_in' | 'in';
/** m/s to the patient, with them, and in and out of the ambulance; seconds to lay them down. */
const RUN = 4.2, WHEEL = 2.6, LOADING = 1.5, LIFT_S = 4.4, DETOUR = 15;
/** Shares of the lift by which the patient stands at the stretcher's side, and lies on it. */
const STEP_UP = 0.26, LYING = 0.82;
/** Where the medics are before and behind the stretcher's middle, where it stops short of the patient, and where the clip that lies them down begins, to its side. */
const REACH = 1.42, SHORT = 2.2, BESIDE = 0.6, TURN = 5, AXLE = 0.7;
/** How much lower than the floor the raised bed's wheels would hang, how far folded legs keep; how fast a back bends and how far to a lowered stretcher; how fast hands take hold; metres in which a door hides them. */
const RAISED = 0.38, FOLDED = 0.4, BOW_RATE = 2.2, LOW_BOW = 0.5, GRIP_RATE = 5, DOOR = 0.5;
/** How deep someone lies in the mattress, so that the blanket covers them. */
const SINK = 0.1;
const STRIDES: readonly (readonly [number, number])[] = [[1.5, 3.1], [1.41, 2.9]];

const NOBODY: readonly Player[] = [];

export class Medics {
  step: Step = 'away'; readonly people: readonly [Pose, Pose] = [new Pose(), new Pose()]; patient: Pose | undefined;
  /** Its middle on the ground, the way its feet end points, how much of its legs is out and of its blanket drawn up. */ readonly stretcher = { on: false, x: 0, y: 0, z: 0, heading: 0, tilt: 0, legs: 1, drawn: 0, gone: 0 };
  /** They found no way to the ambulance where it stands, and whether for want of room right behind it. */ noWay = false; noRoom = false;
  private readonly city: City; private rear: Rear | undefined; private way: FootWay | undefined; private then: 'out' | 'in' = 'out'; private fresh = false; private sameplace = false; private onward: readonly Spot[] = [];
  private readonly line = new Line(); private far = 0; x = 0; y = 0; z = 0; private yaw = 0; private back = false; pace = 0; private lifted = 0; private stoodX = 0; private stoodY = 0; private stoodZ = 0; private stoodYaw = 0; /** Which side of the stretcher they get onto it from, 1 the right one. */ private side = 1;
  private readonly box: Player = { x: 0, y: 0, z: 0, heading: 0, long: 1.7, wide: 0.4, speed: 0, siren: false }; private readonly all: readonly Player[] = [this.box];
  constructor(city: City) { this.city = city; }

  /** The ambulance stands there: they fetch someone, or come back to it with them. */
  fetch(on: Standing, who: Pose): void {
    this.rear = new Rear(AMBULANCE, on); this.patient = who; this.noWay = this.noRoom = false; this.fresh = true; if (this.step !== 'away') return;
    this.lifted = 0; this.begin([who.x, who.y, who.z]); this.step = 'searching';
  }
  /** It left without them. */
  leave(): void {
    this.rear = undefined; this.sameplace = false;
    if (this.step === 'searching' || (this.step === 'opening' && this.then === 'out')) { this.way = undefined; this.step = 'away'; this.stretcher.on = false; for (const p of this.people) p.on = false; } else if (this.step === 'searching_back' || this.step === 'back') { this.way = undefined; this.pace = 0; this.step = 'waiting'; }
  }
  /** Out of the ambulance with someone, and along a way that ends at a door. */
  bring(on: Standing, who: Pose, onward: readonly Spot[]): void {
    this.rear = new Rear(AMBULANCE, on); this.patient = who; this.lifted = 1; this.onward = onward; this.noWay = this.noRoom = false; this.then = 'in';
    this.way = onward[0] && this.walk(this.rear.door, [onward[0]]); this.step = 'searching_in';
  }
  /** Nobody of them is there any more. */
  end(): void { this.hide(); this.step = 'away'; this.way = undefined; this.rear = undefined; this.patient = undefined; }
  private hide(): void { this.stretcher.on = false; for (const p of this.people) p.on = false; if (this.patient) { this.patient.on = false; this.patient.clip = ''; this.patient.tilt = 0; } }

  /** Whether the rear doors are to be open. */
  get wantsDoors(): boolean {
    const { step, rear } = this; if (!rear) return false;
    return step === 'opening' || step === 'out' || step === 'lifting' || step === 'waiting' || step === 'searching_back' || step === 'back' || (step === 'in' && this.far < rear.of.lip - rear.of.middle[1] + 4.5);
  }
  /** Whether one of them or the stretcher is in the doorway. */
  get inDoorway(): boolean { const { step, rear } = this; return !!rear && (step === 'opening' || step === 'shutting' || ((step === 'out' || step === 'lifting' || step === 'back' || step === 'in') && rear.inDoorway(this.x, this.z))); }
  /** The stretcher with both of them, as others have to wait for it. */
  get boxes(): readonly Player[] { const { box, stretcher: s } = this; if (!s.on || s.gone >= 1) return NOBODY; box.x = s.x; box.y = this.y; box.z = s.z; box.heading = s.heading; box.speed = this.pace; return this.all; }
  /** Whether the patient is drawn as they say. */
  get holds(): boolean { return this.stretcher.on && this.step !== 'out' && !(this.step === 'opening' && this.then === 'out'); }

  private walk(from: Spot, to: Spot[]): FootWay { const [x, , z] = from, reach = Math.hypot(to[0]![0] - x, to[0]![2] - z) + 25; return new FootWay(this.city, this.city.cars(x, z, reach), from, to, [this.rear!.keepOff], DETOUR); }
  private begin(from: Spot): void { this.way = this.walk(from, [this.rear!.door]); }
  private search(): boolean { if (this.fresh) { this.fresh = false; this.noRoom = !this.rear!.open(this.city); if (this.noRoom) { this.way!.done = true; this.way!.points = []; } } return this.way!.search(); }
  /** The way found, on into the ambulance; empty where there is none. */
  private found(): Spot[] { const { points } = this.way!; this.way = undefined; return points.length ? [...points, ...this.rear!.wayOut().reverse().slice(1)] : []; }

  /** One frame, with the rear doors so far open. */
  advance(seconds: number, open: number): void {
    const { line } = this;
    switch (this.step) {
      case 'away': case 'aboard': return;
      case 'searching': {
        if (!this.search()) return; const way = this.found(); if (!way.length) { this.step = 'away'; this.noWay = true; return; }
        this.sameplace = true; this.then = 'out'; this.setOut(way.reverse()); break;
      }
      case 'opening': if (open >= 0.95) this.step = this.then; break;
      case 'out': this.travel(seconds, RUN, line.long - SHORT); if (this.far >= line.long - SHORT - 0.01) this.lift(); break;
      case 'lifting': this.pace = 0; this.lifted = Math.min(this.lifted + seconds / LIFT_S, 1); if (this.lifted === 1) this.step = 'waiting'; break;
      case 'waiting': this.pace = 0; if (this.sameplace) this.goBack([...line.points].reverse(), line.long - this.far); else if (this.rear && !this.noWay) { this.begin([this.x, this.y, this.z]); this.step = 'searching_back'; } break;
      case 'searching_back': if (this.search()) { const way = this.found(); if (way.length) this.goBack(way, 0); else { this.step = 'waiting'; this.noWay = true; } } break;
      case 'back': this.travel(seconds, WHEEL, line.long); if (this.far >= line.long - 0.01) this.step = 'shutting'; break;
      case 'shutting': this.pace = 0; if (open <= 0.02) { this.step = 'aboard'; this.hide(); return; } break;
      case 'searching_in': {
        if (this.way && !this.way.search()) return; const { onward } = this, rear = this.rear!, out = rear.wayOut(), [, lip, door] = out as [Spot, Spot, Spot], points = this.way?.points ?? []; this.way = undefined;
        // Without a way they go round it, and without a door they are gone a little behind it.
        if (points.length > 1) out.push(...points.slice(1)); else if (onward[0]) out.push(...rear.round(onward[0]).reverse(), onward[0]); else out.push([door[0] * 2 - lip[0], door[1], door[2] * 2 - lip[2]]);
        this.setOut([...out, ...onward.slice(1)]); break;
      }
      case 'in': this.travel(seconds, WHEEL, Infinity); if (this.far > line.long + REACH) { this.end(); return; }
    }
    this.pose(seconds);
  }
  private setOut(points: Spot[]): void {
    this.line.lay(points); this.far = this.pace = 0; this.back = false; const { x, z } = this.line.at(0); this.x = x; this.z = z; this.y = this.rear!.floor(x, z); this.yaw = this.line.heading(0); this.step = 'opening';
    this.people.forEach((p, i) => { p.on = true; p.heading = this.yaw + (i ? 0 : Math.PI); p.bow = AMBULANCE.bow; p.grip = 1; p.phase = 0.26; });
  }
  private goBack(points: Spot[], from: number): void { this.line.lay(points); this.far = from; /* Whichever end is nearer the way leads. */ this.back = Math.abs(turned(this.yaw, this.line.heading(from))) > Math.PI / 2; this.step = 'back'; }
  private lift(): void { const { patient: p } = this; this.step = 'lifting'; this.lifted = 0; if (p) { this.stoodX = p.x; this.stoodY = p.y; this.stoodZ = p.z; this.stoodYaw = p.heading; this.side = (p.x - this.x) * Math.cos(this.yaw) - (p.z - this.z) * Math.sin(this.yaw) < 0 ? -1 : 1; } }
  private behind(x: number, z: number): number { return this.rear?.behind(x, z) ?? Infinity; }
  private floor(x: number, z: number): number { return floorAt(this.city, this.rear, x, z, this.y); }
  private travel(seconds: number, pace: number, until: number): void {
    const { rear, line } = this, was = this.far; if (rear) pace = lerp(LOADING, pace, smoothstep(rear.of.lip + 0.6, rear.of.lip + 2.4, Math.min(rear.behind(this.x, this.z), 99)));
    this.pace = lerp(this.pace, pace, eased(4, seconds)); this.far = Math.max(Math.min(was + this.pace * seconds, until), was); if (seconds > 0) this.pace = (this.far - was) / seconds;
    const { x, z } = line.at(this.far); this.y = this.floor(x, z); this.x = x; this.z = z; this.yaw = lerpTurn(this.yaw, line.heading(this.far) + (this.back ? Math.PI : 0), eased(TURN, seconds));
  }
  /** How far the hospital's door hides what is so far ahead of the stretcher's middle. */
  private hidden(ahead: number): number { return this.step === 'in' ? clamp((this.far + ahead - this.line.long) / DOOR + 1, 0, 1) : 0; }

  private pose(seconds: number): void {
    const { rear, yaw, step, stretcher: s, x, z } = this, fx = -Math.sin(yaw), fz = -Math.cos(yaw), of = AMBULANCE, behind = Math.min(this.behind(x, z), 99);
    const fore = this.floor(x + fx * AXLE, z + fz * AXLE), aft = this.floor(x - fx * AXLE, z - fz * AXLE);
    // At the ambulance the legs fold up while the medics hold the bed, which slides in over the floor.
    const fold = rear ? 1 - smoothstep(of.lip + 1.05, of.lip + 1.9, behind) : 0, low = step === 'lifting' ? smoothstep(0, STEP_UP * 0.9, this.lifted) * (1 - smoothstep(LYING, 1, this.lifted)) : 0;
    s.on = true; s.x = x; s.z = z; s.y = (fore + aft) / 2 + (of.deck - RAISED) * fold - RAISED * low; s.heading = yaw; s.tilt = Math.atan2(clamp(fore - aft, -0.8, 0.8), 2 * AXLE); s.legs = lerp(1, FOLDED, Math.max(fold, low)); s.drawn = smoothstep(LYING, 0.97, this.lifted); s.gone = this.hidden(0);
    const going = this.pace > 0.05, reach = rear ? lerp(of.reach, REACH, smoothstep(of.middle[1], of.lip - 0.3, behind)) : REACH;
    for (let i = 0; i < 2; i++) {
      // The first at the feet end.
      const p = this.people[i]!, end = i ? -1 : 1, leads = !i !== this.back, px = x + fx * end * reach, pz = z + fz * end * reach, inside = Math.min(this.behind(px, pz), 99); p.x = px; p.z = pz; p.y = this.floor(px, pz) + (rear ? rear.stepUp(inside) : 0);
      p.bow = towards(p.bow, Math.max(LOW_BOW * low, rear ? rear.bow(inside) : 0), BOW_RATE * seconds); p.grip = Math.min(p.grip + GRIP_RATE * seconds, 1); p.held = leads && going ? 'pull' : 'push';
      // Against the bulkhead one turns round to the patient.
      const to = going && inside > (rear ? of.middle[1] : 0.9) ? yaw + (this.back ? Math.PI : 0) : yaw + (i ? 0 : Math.PI); const [walk, run] = STRIDES[i]!; p.heading = lerpTurn(p.heading, to, eased(8, seconds)); stride(p, this.pace, seconds, walk, run); p.gone = this.hidden(leads ? REACH : -REACH);
    }
    if (this.patient && this.holds) this.lay(this.patient);
  }
  /** On foot to the lowered stretcher's side, down onto it, and up with it. */
  private lay(p: Pose): void {
    const { stretcher: s, lifted, stoodX, stoodZ, side } = this, rx = Math.cos(s.heading), rz = -Math.sin(s.heading); p.on = true; p.gone = s.gone; p.walking = 0;
    if (lifted < STEP_UP) {
      const bx = s.x + rx * side * BESIDE, bz = s.z + rz * side * BESIDE, dx = bx - stoodX, dz = bz - stoodZ, share = smoothstep(0, 1, lifted / STEP_UP), y = this.floor(bx, bz);
      // Their back to the stretcher at the end.
      p.heading = lerpTurn(lerpTurn(this.stoodYaw, headingOf(dx, dz), smoothstep(0, 0.25, share)), headingOf(rx * side, rz * side), smoothstep(0.65, 1, share)); p.clip = ''; p.tilt = 0; p.x = stoodX + dx * share; p.z = stoodZ + dz * share; p.y = lerp(this.stoodY, y, share); p.walking = 0.6 * Math.sin(Math.PI * share); p.phase = Math.hypot(dx, dz) * share / 0.9 % 1; return;
    }
    const lean = Math.sin(s.tilt) * RAISED; p.clip = side > 0 ? 'lie' : 'lie_left'; p.share = clamp((lifted - STEP_UP) / (LYING - STEP_UP), 0, 1); p.heading = s.heading; p.tilt = s.tilt; p.x = s.x + Math.sin(s.heading) * lean; p.z = s.z + Math.cos(s.heading) * lean; p.y = s.y + Math.cos(s.tilt) * RAISED - SINK * smoothstep(0.7, 1, p.share);
  }
}
