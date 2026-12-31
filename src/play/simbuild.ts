// SPDX-License-Identifier: GPL-3.0-or-later
/** Building and taking away in the simulation's city: it says what a click would do, and it alone does it. */
import { Newest } from '../sim/newest.ts';
import type { Sim } from '../sim/sim.ts';
import type { KindId, RoadId } from '../roads/kinds.ts';
import type { P2 } from '../roads/path.ts';
import type { Overlook } from './overlook.ts';
import type { At, Tape } from './tape.ts';

export type Way = 'straight' | 'curve' | 'spline' | 'freeform';
/** How the player wants roads drawn. */
export interface Drawing { way: Way; /** Roads run on in the direction of the end they start at. */ continuous: boolean; snap: boolean; guides: boolean; /** Degrees, 0 free. */ angle: number; /** Metres, 0 free. */ step: number; /** Roads run straight from the height of one end to that of the other. */ level: boolean }

/** What a click would take away. */
interface Target { kind: 'building' | 'road' | 'vegetation'; points: P2[]; width_m: number; label: string; demolish_count: number; lots: P2[][] }

/** The road under way, as the simulation's road tool answers. */
interface Road { built: boolean; placed: number; editing: boolean; cursor: P2 | null; /** With heights where it leaves the ground. */ stroke: At[]; /** An end off the ground: the ground there, then the end. */ ends: [At, At][]; /** Half its width. */ half: number; lines: ['guide' | 'near' | 'corner' | 'leg', P2[]][]; dots: P2[]; bad: boolean; say: string; lots: P2[][] }
type Ray = readonly [...from: number[], loose: boolean, broken: boolean];
type Act = 'road_press' | 'road_release' | 'road_build' | 'road_raise' | 'road_lower';
/** The game's names of its road types. */
export const TYPES: Record<KindId, string> = { walkway: 'walkway', street: 'road_2l', avenue: 'road_4l', oneway: 'one_way_1l', oneway2: 'one_way_2l', gravel: 'gravel', country: 'country' };
/** A road type as the simulation is asked for it. */
export const typed = (id: RoadId): string => (id in TYPES ? `builtin:${TYPES[id as KindId]}` : id);

/** `points` with more between them, so that a band along them lies on the ground. */
export function finer(points: readonly At[], step = 3): At[] {
  const out = points.slice(0, 1);
  for (let i = 1; i < points.length; i++) { const [a, b] = [points[i - 1]!, points[i]!], n = Math.max(Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step), 1); for (let k = 1; k <= n; k++) { const x = a[0] + (b[0] - a[0]) * k / n, z = a[1] + (b[1] - a[1]) * k / n; out.push(a[2] === undefined || b[2] === undefined ? [x, z] : [x, z, a[2] + (b[2] - a[2]) * k / n]); } }
  return out;
}
/** The two sides of a band along `points`. */
export function band(points: readonly At[], wide: number): [At, At][] {
  return points.map(([x, z, y], i) => {
    const a = points[Math.max(i - 1, 0)]!, b = points[Math.min(i + 1, points.length - 1)]!, long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = ((b[0] - a[0]) / long) * wide, dz = ((b[1] - a[1]) / long) * wide;
    return y === undefined ? [[x + dz, z - dx], [x - dz, z + dx]] : [[x + dz, z - dx, y], [x - dz, z + dx, y]];
  });
}
/** A convex outline as a band across it. */
export const filled = (points: readonly P2[]): [P2, P2][] => Array.from({ length: Math.ceil((points.length + 1) / 2) }, (_, i) => [points[i]!, points[(points.length - i) % points.length]!]);

const ringed = (at: P2, r: number, wide: number): [P2, P2][] => Array.from({ length: 41 }, (_, i) => { const a = i / 40 * Math.PI * 2, x = Math.cos(a), z = Math.sin(a); return [[at[0] + x * r, at[1] + z * r], [at[0] + x * (r + wide), at[1] + z * (r + wide)]]; });

/** How many points a road has. */
const POINTS: Record<Exclude<Way, 'freeform'>, number> = { straight: 2, curve: 3, spline: 4 };
/** So near, in pixels, a finger takes hold of a point. */
const HOLD = 48;
/** Pixels between two places on the screen. */
export const apart = (a: readonly [number, number] | undefined, b: readonly [number, number]): number => (a ? Math.hypot((a[0] - b[0]) * innerWidth, (a[1] - b[1]) * innerHeight) / 2 : Infinity);

export class SimBuilder {
  /** Fingers work it: a tap says where, what comes of it is shown, and only a word builds or takes away. */
  touch = false; private finger: [number, number] | undefined; /** Where the last tap was, or the point in hand was let go. */ private parked: P2 | undefined;
  private laid = 0; /** The road's last point is there, and can still be moved. */ private ended = false; private grip: [number, number] | undefined; private pressed = false; private marked = false;
  kind: RoadId = 'street'; removing = false; loose = false; /** A bend's handle is dragged without the one across. */ broken = false;
  readonly drawing: Drawing = { way: 'straight', continuous: false, snap: true, guides: true, angle: 0, step: 0, level: false };
  /** What the player did, for its sound. */ deed: (sound: string) => void = () => {};
  private on = false; private pointer: [number, number] | undefined; private stale = true; private seen = ''; private count = -1; private why = '';
  private readonly sim: Sim; private readonly view: Overlook; private readonly tape: Tape;
  private readonly target: Newest<P2, Target | null>; private readonly road: Newest<{ ray: Ray; hand: P2 }, Road>;
  /** What was answered last, and where the hand was then. */ private drawn: Road | undefined; private hand: P2 | undefined;
  /** Where the road under way goes on from. */ private from: P2 | undefined;
  constructor(sim: Sim, view: Overlook, tape: Tape) {
    this.sim = sim; this.view = view; this.tape = tape;
    this.target = new Newest(p => sim.ask<Target | null>('get_bulldoze_target_at', ...p), target => this.mark(target));
    this.road = new Newest(({ ray }) => sim.ask<Road>('road_at', ...ray), (road, { hand }) => this.lay(road, hand));
  }

  /** Where the pointer is, -1 to 1 both ways; nothing when it has left. */
  move(to: [number, number] | undefined): void {
    if (this.touch) { this.finger = to ?? this.finger; if (to && this.grip) { const at = this.view.pick(to[0] + this.grip[0], to[1] + this.grip[1]); if (at) this.park([at.x, at.z]); } return; }
    if (to?.[0] !== this.pointer?.[0] || to?.[1] !== this.pointer?.[1]) this.why = ''; this.pointer = to; this.stale = true;
  }
  private park(at: P2 | undefined): void { this.parked = at; this.why = ''; this.marked = false; this.stale = true; this.pointer = at && this.view.project(...at); }
  change(): void { this.stale = true; if (this.on && !this.removing) this.set(); }
  begin(): void { this.on = true; this.stale = true; if (!this.removing) this.set(); }
  finish(): void { this.cancel(); if (this.on) this.clear(); this.on = false; }
  /** Lets go of the road being drawn; false if there was none. */
  cancel(): boolean { const had = Boolean(this.from || this.parked); if (had) { this.drop(); this.clear(); void this.sim.ask('road_stop'); this.stale = true; } return had; }
  /** Points are down, and only a word goes on: first to moving them about, then to building. */
  get waits(): 'Done' | 'Build' | 'Bulldoze' | '' {
    if (this.touch && this.on && this.removing) return this.parked && this.marked ? 'Bulldoze' : '';
    if (this.ended) return this.drawn && !this.drawn.bad && this.drawn.stroke.length > 1 ? 'Build' : '';
    return this.drawing.way !== 'freeform' || !this.from || !this.drawn ? '' : this.drawn.editing ? 'Build' : this.drawn.placed > 1 ? 'Done' : '';
  }
  /** Builds what is shown. */
  build(): void {
    if (!this.touch) { if (this.from) void this.go('road_build'); return; }
    if (this.waits === 'Bulldoze') { const at = this.parked!; this.drop(); void this.remove(at); } else if (this.waits) void this.finishRoad();
  }
  /** The road is built, and the next begins where a finger says. */
  private async finishRoad(): Promise<void> {
    const word: Act[] = this.ended ? ['road_press', 'road_release'] : ['road_build']; this.ended = false; let built = false;
    for (const act of word) built = (await this.go(act))?.built || built;
    if (built) { if (!this.drawing.continuous || !this.laid) this.cancel(); } else if (word.length > 1) this.ended = Boolean(this.parked);
  }
  private drop(): void { this.parked = this.grip = this.pointer = undefined; this.laid = 0; this.ended = this.pressed = this.marked = false; }
  /** Whether a finger there takes hold of a point, and does not move the map. */
  grips(at: [number, number]): boolean {
    if (!this.on || this.removing || !this.touch) return false; if (this.ended && this.parked) return apart(this.view.project(...this.parked), at) < HOLD;
    return Boolean(this.drawn?.editing) && this.drawn!.dots.some(d => apart(this.view.project(...d), at) < HOLD);
  }
  private tap(): void {
    const { finger } = this, hit = finger && this.view.pick(...finger); if (!finger || !hit) return; const at: P2 = [hit.x, hit.z], held = this.grips(finger);
    if (this.removing) return this.park(at);
    if (this.ended) { if (held) { const p = this.view.project(...this.parked!)!; this.grip = [p[0] - finger[0], p[1] - finger[1]]; } else this.park(at); return; }
    if (this.drawn?.editing && !held) return;
    this.park(at); const { way } = this.drawing;
    if (way !== 'freeform' && this.laid === POINTS[way] - 1) { this.ended = true; return; }
    this.laid++; this.grip = held ? [0, 0] : undefined; this.pressed = true; void this.go('road_press');
  }

  /** Raises the end in hand by half a metre a step, or lowers it. */
  lift(steps: number): void { if (!this.on || this.removing) return; for (let i = Math.abs(steps); i > 0; i--) void this.go(steps > 0 ? 'road_raise' : 'road_lower'); }

  /** The button goes down: a point is placed, or one of the road under way is taken hold of until the button comes up. */
  press(): void { if (!this.on) return; if (this.touch) this.tap(); else if (!this.removing) void this.go('road_press'); }
  release(): void { if (!this.on) return; if (this.touch) { this.grip = undefined; if (this.pressed) { this.pressed = false; void this.go('road_release'); } return; } if (!this.removing) return void this.go('road_release'); const at = this.aim(); if (at) void this.remove(at); }
  /** Tells the simulation how the player wants roads drawn. */
  private set(): void { const { way, snap, guides, angle, step, continuous, level } = this.drawing; void this.sim.ask('road_draw', typed(this.kind), way, snap, guides, angle, step, continuous, level); }
  private ray(): Ray | undefined {
    // What a finger has pointed at stays there, from wherever it is looked at.
    if (this.touch) return this.parked && [this.parked[0], this.view.high(...this.parked) + 300, this.parked[1], 0, -1, 0, this.loose, this.broken];
    if (!this.pointer) return undefined; const [from, to] = this.view.ray(...this.pointer); return [...from, ...to, this.loose, this.broken];
  }
  private async go(what: Act): Promise<Road | undefined> {
    const ray = this.ray(), hand = this.aim(); if (!ray || !hand) return undefined;
    this.road.forget(); const road = await (what !== 'road_press' && what !== 'road_build' ? this.sim.ask<Road>(what, ...ray) : this.sim.order<Road>(what, ...ray));
    if (!this.on || this.removing) return undefined;
    this.from = road.placed || road.editing ? road.cursor ?? hand : undefined; this.lay(road, hand); this.stale = true; if (this.touch) this.laid = road.placed;
    if (road.built) this.deed('world.road_place'); return road;
  }
  private async remove(at: P2): Promise<void> {
    this.clear(); const gone = await this.sim.order<{ kind: string; deleted: boolean } | null>('bulldoze_at', ...at); this.stale = true;
    if (gone?.deleted) this.deed('world.bulldoze'); else if (gone) this.refuse(`This ${gone.kind} cannot be taken away`);
  }
  undo(): Promise<void> { return this.back('undo_action', 'ui.undo'); }
  redo(): Promise<void> { return this.back('redo_action', 'ui.redo'); }
  private async back(what: string, sound: string): Promise<void> {
    if (this.on) this.clear(); const { done, why } = await this.sim.order<{ done: boolean; why: string | null }>(what); this.stale = true;
    if (done) this.deed(sound); else if (why) this.refuse(why);
  }
  /** Said by the pointer until it moves. */
  private refuse(why: string): void { this.why = why; this.deed('ui.error'); this.tape.say(why, this.pointer ?? [0, 0], true); if (!this.on) setTimeout(() => { if (this.why === why && !this.on) { this.why = ''; this.tape.say('', undefined); this.tape.clear(); } }, 4000); }

  private aim(): P2 | undefined { if (this.touch) return this.parked; const hit = this.pointer && this.view.pick(...this.pointer); return hit && [hit.x, hit.z]; }
  private clear(): void { this.target.forget(); this.road.forget(); this.drawn = this.from = undefined; this.tape.clear(); }

  /** Asks again when the pointer, the view or the city has changed. */
  update(): void {
    const { seen } = this.view, { count } = this.sim;
    if (!this.on || (!this.stale && seen === this.seen && Math.abs(count - this.count) < AGAIN)) return;
    if (this.touch) { this.pointer = this.parked && this.view.project(...this.parked); if (!this.stale && this.count === count && this.drawn && this.parked && !this.removing) { this.seen = seen; this.draw(this.parked); return; } }
    this.stale = false; this.seen = seen; this.count = count;
    const at = this.aim(); if (!at) { this.target.forget(); this.road.forget(); this.tape.clear(); return; }
    if (this.removing) return this.target.ask(at);
    // The line follows the hand now; the answer comes when it comes.
    this.draw(at); this.road.ask({ ray: this.ray()!, hand: at });
  }

  private lay(road: Road, hand: P2): void { if (!this.on || this.removing) return; this.drawn = road; this.hand = hand; this.draw(this.aim() ?? hand); }

  private mark(target: Target | null): void {
    if (!this.on || !this.removing) return;
    this.marked = Boolean(target); const { tape } = this; tape.begin();
    if (target) {
      tape.strip(target.kind === 'road' ? band(target.points, target.width_m / 2) : filled(target.points), 1);
      for (const lot of target.lots) tape.strip(filled(lot), 1);
    }
    tape.end(true); if (this.why) return;
    const n = target?.demolish_count ?? 0; tape.say([target?.label, n && `demolishes ${n} building${n === 1 ? '' : 's'}`].filter(Boolean).join('  '), this.pointer);
  }

  /** The road as it was last answered, or, once the hand has left that behind, straight on to the hand. */
  private draw(hand: P2): void {
    const { tape, drawn: road, from } = this, ring = (at: P2, r: number, strength: number) => tape.strip(ringed(at, r, Math.max(this.view.far * 0.005, 0.3)), strength);
    if (!road) return;
    const { half, stroke } = road, late = !road.editing && (!this.hand || Math.hypot(hand[0] - this.hand[0], hand[1] - this.hand[1]) > Math.max(this.view.far * 0.02, 2));
    tape.begin();
    if (!late) {
      if (stroke.length > 1) tape.strip(band(finer(stroke), half), 1);
      for (const [kind, points] of road.lines) tape.strip(band(finer(points), Math.max(this.view.far * 0.0012, 0.12)), kind === 'near' ? 1.2 : 3);
      for (const dot of road.dots) ring(dot, half * 0.55, 3);
      if (road.cursor && !road.dots.length) ring(road.cursor, half * 0.55, 4.5);
      for (const lot of road.lots) tape.strip(filled(lot), 1.5);
      const wide = Math.max(this.view.far * 0.0016, 0.15), [x, z] = [Math.cos(this.view.yaw) * wide, -Math.sin(this.view.yaw) * wide];
      for (const [foot, end] of road.ends) { tape.strip([foot, end].map(([a, b, y]): [At, At] => [[a - x, b - z, y!], [a + x, b + z, y!]]), 4.5); ring([foot[0], foot[1]], half * 0.3, 4.5); }
    } else if (from) { const [a, b] = [stroke[0]?.[2], stroke.at(-1)?.[2]]; tape.strip(band(finer(a === undefined || b === undefined ? [from, hand] : [[...from, a], [...hand, b]]), half), 1); }
    if (late) ring(hand, half * 0.55, 4.5);
    // Large enough for a finger to find.
    if (this.touch) ring(road.cursor && !late ? road.cursor : hand, Math.max(this.view.far * (this.ended ? 0.035 : 0.02), half), 4.5);
    tape.end(road.bad && !late); if (!this.why) tape.say(late ? '' : road.say.replaceAll(' · ', ', '), this.pointer, road.bad);
  }
}
/** States of the simulation between two questions about the same place. */
const AGAIN = 15;
