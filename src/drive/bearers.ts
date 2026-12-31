// SPDX-License-Identifier: GPL-3.0-or-later
/** The hearse's two bearers, its driver and the one beside them, and the coffin, as in the game (bearer_crew.gd, loose_coffin.gd): they walk to the home and in, carry the coffin out and onto the deck, and at the cemetery in by the door. */
import { height, type City, type Player } from './city.ts';
import { floorAt, headingOf, Line, Pose, Rear, seated, stride, type Hold, type Standing } from './crew.ts';
import { FootWay } from './foot_way.ts';
import { DOORS, Seat, type Door, type Stood } from './seat.ts';
import { clamp, eased, lerp, lerpTurn, smoothstep, towards, turned } from './sums.ts';
import { touch } from './touch.ts';
import type { Spot } from './way.ts';

type Step = 'seated' | 'searching' | 'out' | 'walking' | 'inside' | 'lifting' | 'carrying' | 'getting_in' | 'searching_in' | 'out_again' | 'to_rear' | 'carrying_in' | 'gone';
const HEARSE: Hold = { deck: 0.66, lip: 2.8, middle: [0, 1.45], reach: 1.4, bow: 0.3, out: 6.8, corner: [2.1, 5.6], nose: [2, -3.6], rect: [-1.35, -3.4, 1.35, 3.5] };
/** The one beside the driver comes first. */
const SEATS: readonly Door[] = [{ clip: 'board', takes: 1.5, hinge: [0.915, -1.455], seat: [0.36, -0.52], start: [0.8, 0.12] }, DOORS.hearse];
/** m/s with free hands and with the coffin, and slower by the deck; seconds in the home; one goes so far after the other; a cycle's metres. */
const WALK = 2.6, CARRY = 1.9, LOADING = 1.5, INSIDE_S = 1, APART = 1.1, STRIDE = 1.5, RUN_LONG = 3.1, DETOUR = 25;
/** The coffin's underside on the deck and carried, half its length, and how far before and behind its middle the bearers walk. */
const REST = 0.678, CARRIED = 0.53, HALF = 1.13, AHEAD = 1.42, BEHIND = 1.49, /** Metres in which a door hides them. */ DOOR = 0.5;
/** A bearer has no room nearer than this behind the hearse's middle and steps so far aside; from where to where the coffin comes up to the deck; from so far on the tailgate can shut. */
const REAR = 3.35, ASIDE = 0.86, RISES = 3.8, RISEN = 2.7, CLEAR = 5.8;
/** How they reach in after it and bow to one in the street, for so long, and how far aside one passes it. */
const REACH_BOW = 0.3, LIFT_BOW = 0.62, LIFTING_S = 1.4, PASS = 0.85, BOW_RATE = 2.2, GRIP_RATE = 5;
/** Thrown out: what the deck and the street take off its pace, m/s²; how it tips; two circles that hit walls; how a crash throws it. */
const DECK_DRAG = 0.4, STREET_DRAG = 3.2, TIPS = 1.6, RADIUS = 0.36, END = 0.72, BOUNCE = 0.25, THROWN = 0.5, THROWN_LEAST = 5, THROWN_MOST = 8, SPIN = 0.7;

interface Bearer { pose: Pose; seat: Seat; door: Door; sits: boolean; inside: boolean; line: Spot[]; next: number; pace: number }
const leftOf = ({ pose, line, next }: Bearer): number => { let sum = 0, x = pose.x, z = pose.z; for (let i = next; i < line.length; i++) { const [a, , b] = line[i]!; sum += Math.hypot(a - x, b - z); x = a; z = b; } return sum; };

export class Bearers {
  step: Step = 'seated'; /** The one beside the driver, and the driver. */ readonly people: readonly [Pose, Pose] = [new Pose(), new Pose()]; readonly coffin = { on: false, x: 0, y: 0, z: 0, heading: 0, tilt: 0, gone: 0 }; /** The coffin is in the hearse. */ aboard = false;
  /** They found no way there on foot, and whether for want of room right behind it. */ noWay = false; noRoom = false;
  private readonly city: City; private readonly two: readonly Bearer[]; private readonly on: Stood = { x: 0, y: 0, z: 0, heading: 0, wide: 1.9, long: 5.8 }; private pitch = 0; private rear: Rear | undefined;
  private way: FootWay | undefined; private fresh = false; private ends: readonly Spot[] = []; private trail: Spot[] = []; private readonly line = new Line(); private far = 0; private pace = 0; private spent = 0; private x = 0; private y = 0; private z = 0; private yaw = 0;
  /** It lies in the street, or slides there. */ loose = false; private street = false; private onDeck = false; private vx = 0; private vy = 0; private vz = 0; private spin = 0;
  private readonly box: Player = { x: 0, y: 0, z: 0, heading: 0, long: 4, wide: 0.6, speed: 0, siren: false }; private readonly boxes: readonly Player[] = [this.box];
  constructor(city: City) { this.city = city; this.two = SEATS.map((door, i) => { const seat = new Seat(); seat.use(door, this.on); return { pose: this.people[i]!, seat, door, sits: true, inside: false, line: [], next: 0, pace: 0 }; }); }

  /** They fetch the coffin at the end of a way from the kerb to a home's door. */
  fetch(on: Standing, ends: readonly Spot[]): void { this.sit(false); this.begin(on, ends); this.step = 'searching'; }
  /** They carry it in at the end of a way to the cemetery's door. */
  bring(on: Standing, ends: readonly Spot[]): void { this.street = false; this.begin(on, ends); this.step = 'searching_in'; }
  /** They fetch the one that a crash threw out. */
  fetchBack(on: Standing): void { const { x, y, z } = this.coffin; this.begin(on, [[x, y, z]]); this.street = true; this.step = 'searching'; }
  private begin(on: Standing, ends: readonly Spot[]): void { const rear = this.rear = new Rear(HEARSE, on), from = ends[0]!, [x, , z] = rear.door, reach = Math.hypot(x - from[0], z - from[2]) + 25; this.ends = ends; this.noWay = this.noRoom = false; this.fresh = true; this.way = new FootWay(this.city, this.city.cars(from[0], from[2], reach), from, [rear.door], [rear.keepOff], DETOUR); }
  /** A crash at so many m/s throws it out over the deck's edge. */
  throwOut(by: number): void {
    const { on, coffin: c } = this, pace = clamp(by * THROWN, THROWN_LEAST, THROWN_MOST), s = Math.sin(on.heading), k = Math.cos(on.heading); this.place(); this.aboard = false; this.loose = this.onDeck = c.on = true; this.vx = s * pace; this.vz = k * pace; this.vy = 0; this.spin = SPIN * Math.sin(on.x * 0.7 + on.z * 1.3);
  }
  get still(): boolean { return !this.onDeck && !this.vx && !this.vy && !this.vz && !this.coffin.tilt; }
  /** Both sit in the hearse, with the coffin in it or without. */
  sit(aboard: boolean): void { this.step = 'seated'; this.way = undefined; this.noWay = this.loose = this.street = false; this.aboard = aboard; for (const b of this.two) { b.sits = true; b.seat.clear(); b.pose.gone = b.pose.bow = 0; } }
  rest(): void { this.sit(false); for (const p of this.people) p.on = false; this.coffin.on = false; this.noWay = false; }

  /** Whether the hearse has to stand: its driver is out, or the coffin is not clear of it. */
  holds(gate: number): boolean { const { step } = this; return step !== 'seated' && step !== 'searching' && step !== 'searching_in' && step !== 'gone' && (step !== 'carrying_in' || this.fromRest < CLEAR || gate > 0.02); }
  get wantsGate(): boolean { const { step } = this; return this.loose || step === 'walking' || step === 'inside' || step === 'carrying' || step === 'to_rear' || (step === 'carrying_in' && this.fromRest < CLEAR); }
  get driverOut(): boolean { return !this.two[1]!.sits; }
  /** How far the doors are open, the one beside the driver first. */
  get side(): number { return this.two[0]!.seat.open; }
  get driver(): number { return this.two[1]!.seat.open; }
  /** What the city's cars wait for. */
  get player(): readonly Player[] { const { box, coffin: c, step } = this; if ((!this.loose && step !== 'lifting' && step !== 'carrying' && step !== 'carrying_in') || !c.on || c.gone >= 1) return NOBODY; box.x = c.x; box.y = c.y; box.z = c.z; box.heading = c.heading; box.speed = this.pace; return this.boxes; }

  /** One frame with the hearse there and its tailgate so far open. */
  advance(seconds: number, { x, y, z, heading, pitch }: Standing, gate: number): void {
    const { on, two, step } = this; on.x = x; on.y = y; on.z = z; on.heading = heading; this.pitch = pitch; if (this.loose && step !== 'lifting') this.slide(seconds);
    // The doors they left shut behind them.
    if (step === 'walking' || step === 'inside' || step === 'lifting' || step === 'carrying' || step === 'to_rear' || step === 'carrying_in') for (const b of two) b.seat.advance(seconds, b.pose.x, b.pose.y, b.pose.z, b.pose.heading);
    switch (step) {
      case 'searching': case 'searching_in': this.search(); break;
      case 'out': case 'out_again': {
        let out = true; for (const b of two) if (b.seat.advance(seconds, b.pose.x, b.pose.y, b.pose.z, b.pose.heading)) { b.sits = false; [b.pose.x, b.pose.z] = b.seat.beside(); b.pose.clip = ''; b.pose.tilt = 0; b.pose.heading = heading; } else if (b.sits) out = false; else this.stand(b, seconds, ''); if (out) this.setOff(); break;
      }
      case 'walking': this.walkThere(seconds); break;
      case 'inside': this.spent += seconds; if (this.spent >= INSIDE_S) this.carry([...this.trail].reverse(), 'carrying', -HALF); break;
      case 'lifting': this.spent += seconds; this.lift(seconds, Math.min(this.spent / LIFTING_S, 1)); break;
      case 'carrying': this.travel(seconds, this.line.long); this.carried(seconds); if (this.far >= this.line.long - 0.01) { this.aboard = true; this.step = 'getting_in'; for (const b of two) b.seat.come(b.pose.x, b.pose.z); } break;
      case 'getting_in': this.getIn(seconds, gate); break;
      case 'to_rear': { for (const b of two) this.walk(b, seconds, WALK); if (gate >= 0.95 && two.every(b => b.next >= b.line.length)) { this.aboard = false; this.carry(this.trail, 'carrying_in', 0); } break; }
      case 'carrying_in': this.travel(seconds, Infinity); this.carried(seconds); if (this.far > this.line.long + BEHIND + DOOR) { this.step = 'gone'; this.coffin.on = false; for (const p of this.people) p.on = false; }
    }
    if (this.step === 'gone') return;
    two.forEach((b, i) => { if (!b.sits && !b.seat.holds) return; if (b.sits && !b.seat.holds) b.seat.sit(); /* Who sits at the wheel belongs to the hearse's own model. */ b.pose.on = !i || !b.sits || b.seat.holds; b.pose.gone = 0; seated(b.pose, b.seat, on, pitch); });
    if (this.aboard) this.place(); else if (!this.loose && this.step !== 'carrying' && this.step !== 'carrying_in' && this.step !== 'lifting') this.coffin.on = false;
  }
  /** The coffin on the deck. */
  private place(): void { const { on, pitch, coffin: c } = this, back = HEARSE.middle[1]; c.on = true; c.gone = 0; c.x = on.x + Math.sin(on.heading) * back; c.z = on.z + Math.cos(on.heading) * back; c.y = on.y + REST - back * Math.sin(pitch); c.heading = on.heading; c.tilt = pitch; }
  private search(): void {
    const rear = this.rear!, way = this.way!; if (this.fresh) { this.fresh = false; this.noRoom = !rear.open(this.city); } if (!this.noRoom && !way.search()) return; const points = this.noRoom ? [] : way.points; this.way = undefined;
    if (!points.length) { this.noWay = true; this.step = 'seated'; return; }
    this.trail = [...rear.wayOut(), ...[...points].reverse().slice(1), ...this.ends.slice(1)]; this.step = this.step === 'searching' ? 'out' : 'out_again';
    for (const { pose: p, seat } of this.two) { const [x, z] = seat.beside(); p.x = x; p.z = z; p.y = floorAt(this.city, undefined, x, z, this.on.y); p.on = true; p.gone = 0; seat.leave(x, p.y, z); }
  }
  /** Round the rear corner on their own side, then to the home's door, to the coffin in the street, or to the tailgate. */
  private setOff(): void {
    const rear = this.rear!, home = this.step === 'out'; this.two.forEach((b, i) => {
      const side = i ? -1 : 1; b.next = 0; b.inside = false; b.pace = 0; b.line = [rear.world(side * 1.65, -0.05), rear.world(side * 1.65, 3.5)]; if (!home) { b.line.push(i ? rear.world(0, REAR) : rear.world(ASIDE, REAR)); return; }
      b.line.push(rear.world(side * 1.1, 4.6), ...this.trail.slice(3)); if (this.street) this.toCoffin(b, !i);
    }); this.step = home ? 'walking' : 'to_rear';
  }
  /** One to its near end, the other past it to the far one, as they will carry it. */
  private toCoffin({ line }: Bearer, near: boolean): void {
    const { trail, coffin: { x, y, z } } = this, a = trail.at(-2)!, b = trail.at(-1)!, l = Math.hypot(a[0] - b[0], a[2] - b[2]) || 1, dx = (a[0] - b[0]) / l, dz = (a[2] - b[2]) / l, at = (by: number, aside: number): Spot => [x + dx * by - dz * aside, y, z + dz * by + dx * aside];
    if (Math.hypot(line.at(-1)![0] - x, line.at(-1)![2] - z) < AHEAD) line.pop(); if (near) line.push(at(AHEAD, 0)); else line.push(at(1.6, PASS), at(-1.2, PASS), at(-BEHIND, 0));
  }
  private walkThere(seconds: number): void {
    const { two, street } = this, left = two.map(leftOf);
    two.forEach((b, i) => {
      if (b.inside) { if (street) this.walk(b, seconds, 0); return; } const other = two[1 - i]!, behind = left[i]! - left[1 - i]!;
      // Whoever is nearer goes first.
      this.walk(b, seconds, !other.inside && (behind > 0 || (behind === 0 && i === 1)) && behind < APART ? 0 : WALK); b.pose.gone = street ? 0 : 1 - clamp(leftOf(b) / DOOR, 0, 1); if (b.next >= b.line.length) { b.inside = true; b.pose.on = street; }
    });
    if (!two.every(b => b.inside)) return; this.spent = 0; if (street) this.carry([...this.trail].reverse(), 'lifting', 0); else this.step = 'inside';
  }
  private walk(b: Bearer, seconds: number, pace: number): void {
    const { pose: p } = b; b.pace = lerp(b.pace, pace, eased(6, seconds)); let step = b.pace * seconds;
    while (b.next < b.line.length && step > 0) { const [x, , z] = b.line[b.next]!, dx = x - p.x, dz = z - p.z, far = Math.hypot(dx, dz); if (far > 0.01) p.heading = lerpTurn(p.heading, headingOf(dx, dz), eased(9, seconds)); if (far > step) { p.x += dx / far * step; p.z += dz / far * step; break; } step -= far; p.x = x; p.z = z; b.next++; }
    if (b.next >= b.line.length) { b.pace = 0; if (!this.street) p.heading = lerpTurn(p.heading, this.on.heading, eased(6, seconds)); } this.stand(b, seconds, '');
  }
  private stand(b: Bearer, seconds: number, held: string): void {
    const { pose: p } = b; p.clip = ''; p.tilt = 0; p.y = floorAt(this.city, this.rear, p.x, p.z, p.y); if (held && p.held !== held) { p.held = held; p.grip = Math.min(p.grip, 0.4); } p.grip = towards(p.grip, held ? 1 : 0, GRIP_RATE * seconds); stride(p, b.pace, seconds, STRIDE, RUN_LONG);
  }
  private getIn(seconds: number, gate: number): void {
    let done = true; for (const b of this.two) {
      const { pose: p, seat } = b; p.bow = towards(p.bow, 0, BOW_RATE * seconds);
      if (!b.sits && !seat.holds) { b.pace = lerp(b.pace, Math.hypot(seat.wayX, seat.wayZ) * WALK, eased(6, seconds)); p.x += seat.wayX * WALK * seconds; p.z += seat.wayZ * WALK * seconds; p.heading = lerpTurn(p.heading, seat.wayX || seat.wayZ ? headingOf(seat.wayX, seat.wayZ) : this.on.heading, eased(9, seconds)); this.stand(b, seconds, ''); }
      const came = !b.sits && seat.phase === 'entering'; if (seat.advance(seconds, p.x, p.y, p.z, p.heading) && came) { b.sits = true; b.pace = 0; } done &&= b.sits && seat.open <= 0;
    }
    if (done && gate <= 0.02) this.step = 'seated';
  }

  private carry(points: Spot[], step: Step, from: number): void { this.line.lay(points); this.far = from; this.pace = this.spent = 0; const { x, z } = this.line.at(from); this.x = x; this.z = z; this.y = floorAt(this.city, this.rear, x, z, points[0]![1]); this.yaw = this.line.heading(from); this.step = step; for (const b of this.two) b.inside = false; }
  /** How far the coffin is from its rest on the deck, along its way. */
  private get fromRest(): number { return this.step === 'carrying' ? this.line.long - this.far : this.far; }
  private travel(seconds: number, until: number): void {
    const { line } = this, was = this.far, pace = lerp(LOADING, CARRY, smoothstep(HEARSE.lip + 0.6, HEARSE.lip + 2.4, this.fromRest + HEARSE.middle[1])); this.pace = lerp(this.pace, pace, eased(4, seconds)); this.far = Math.min(was + this.pace * seconds, until);
    const { x, z } = line.at(this.far); this.y = floorAt(this.city, this.rear, x, z, this.y); this.x = x; this.z = z; this.yaw = lerpTurn(this.yaw, line.heading(this.far), eased(5, seconds));
  }
  /** How much of what is so far along the way the building's door hides. */
  private hidden(along: number): number { return this.street ? 0 : 1 - clamp((this.step === 'carrying' ? along : this.line.long - along) / DOOR, 0, 1); }
  private carried(seconds: number): void {
    const { yaw, coffin: c, x, z } = this, rear = this.rear!, loads = this.step === 'carrying', fx = -Math.sin(yaw), fz = -Math.cos(yaw), rest = this.fromRest, by = rest < CLEAR, up = 1 - smoothstep(RISEN, RISES, rest);
    this.two.forEach((b, i) => {
      // The driver's partner is at the end that is in the hearse first and out of it last.
      const { pose: p } = b, leads = !i === loads, along = leads ? AHEAD : -BEHIND; let ax = x + fx * along, az = z + fz * along; const v = rear.back(ax, az), room = !by || v > REAR + 0.25, lets = !i && !room && v < REAR - 0.1;
      if (!room) { const [rx, , rz] = rear.world(rear.right(ax, az) + (i ? 0 : ASIDE * smoothstep(0, 1, REAR + 0.25 - v)), Math.max(v, REAR)); ax = rx; az = rz; }
      const walked = Math.hypot(ax - p.x, az - p.z); p.x = ax; p.z = az; b.pace = lerp(b.pace, seconds > 0 && walked < 1 ? Math.min(walked / seconds, WALK) : 0, eased(8, seconds)); p.heading = lerpTurn(p.heading, lets ? headingOf(x - ax, z - az) : yaw, eased(8, seconds));
      // Who pushes it in reaches after it.
      p.bow = towards(p.bow, loads && !room && i ? REACH_BOW * clamp((REAR - v) / 0.3, 0, 1) : 0, BOW_RATE * seconds); p.gone = this.hidden(this.far + along); p.on = p.gone < 1; this.stand(b, seconds, lets ? '' : leads ? 'pull' : 'carry');
    });
    const [a, b] = this.people, fore = loads ? a : b, aft = loads ? b : a, tilt = Math.atan(clamp((fore.y - aft.y) / Math.max(Math.hypot(a.x - b.x, a.z - b.z), 1), -0.5, 0.5)) * (1 - up);
    c.x = x; c.z = z; c.heading = yaw; c.tilt = tilt + (loads ? this.pitch : -this.pitch) * up; c.y = lerp(floorAt(this.city, this.rear, x, z, this.y) + CARRIED, this.on.y + REST - HEARSE.middle[1] * Math.sin(this.pitch), up); c.gone = this.hidden(this.far); c.on = c.gone < 1;
  }
  /** Both bow to it, and it comes up between them, turning to the way they will go. */
  private lift(seconds: number, share: number): void {
    const { yaw, coffin: c } = this, up = smoothstep(0.35, 1, share); if (this.loose) { this.loose = false; this.vx = c.x; this.vy = c.y; this.vz = c.z; this.spin = Math.abs(turned(c.heading, yaw)) > Math.PI / 2 ? c.heading + Math.PI : c.heading; }
    this.two.forEach((b, i) => { b.pace = 0; b.pose.heading = lerpTurn(b.pose.heading, yaw, eased(7, seconds)); b.pose.bow = LIFT_BOW * Math.sin(Math.PI * Math.min(share * 1.05, 1)); this.stand(b, seconds, share > 0.3 ? (i ? 'carry' : 'pull') : ''); });
    c.x = lerp(this.vx, this.x, up); c.z = lerp(this.vz, this.z, up); c.y = lerp(this.vy, this.y + CARRIED, up); c.heading = lerpTurn(this.spin, yaw, up); if (share >= 1) this.step = 'carrying';
  }
  /** Off the deck, down to the street and on until it lies still. */
  private slide(seconds: number): void {
    if (this.still) return; const { coffin: c, on, city } = this; let x = c.x + this.vx * seconds, y = c.y, z = c.z + this.vz * seconds, pace = Math.hypot(this.vx, this.vz); const slow = (by: number) => { const to = Math.max(pace - by * seconds, 0), k = pace ? to / pace : 0; this.vx *= k; this.vz *= k; pace = to; };
    if (this.onDeck) { slow(DECK_DRAG); this.onDeck = pace > 0 && (x - on.x) * Math.sin(on.heading) + (z - on.z) * Math.cos(on.heading) < HEARSE.lip; c.x = x; c.z = z; return; }
    const ground = height(city, x, z, y); this.vy -= 9.81 * seconds; y += this.vy * seconds; if (y <= ground) { y = ground; this.vy = 0; slow(STREET_DRAG); c.tilt = towards(c.tilt, 0, TIPS * 2 * seconds); } else c.tilt = towards(c.tilt, 0.35, TIPS * seconds);
    c.heading += this.spin * seconds * Math.min(pace / 3, 1); const ex = Math.sin(c.heading) * END, ez = Math.cos(c.heading) * END, cars = city.cars(x, z, 8);
    for (const side of [1, -1]) { const hit = touch(city, cars, x + ex * side, z + ez * side, RADIUS, y); if (!hit) continue; const { nx, nz, depth } = hit; x += nx * depth; z += nz * depth; const into = this.vx * nx + this.vz * nz; if (into < 0) { this.vx -= nx * into * (1 + BOUNCE); this.vz -= nz * into * (1 + BOUNCE); } }
    c.x = x; c.y = y; c.z = z;
  }
}
const NOBODY: readonly Player[] = [];
