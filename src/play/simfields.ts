// SPDX-License-Identifier: GPL-3.0-or-later
/** The land of a farm, a log landing, a mine or a peat works: its corners are clicked once the building stands, and dragged later. The simulation judges and prices it. */
import { Newest } from '../sim/newest.ts';
import type { Sim } from '../sim/sim.ts';
import type { P2 } from '../roads/path.ts';
import type { Overlook } from './overlook.ts';
import { apart, filled } from './simbuild.ts';
import type { Tape } from './tape.ts';

/** A building just placed that needs land: its lasting number, its lot and how far from that its land may begin. */
export interface Pending { id: number; lot: P2[]; reach: number }
/** The simulation's word on an area. `roads`: the gravel roads that bring a far forest within reach. */
export interface Quote { good: boolean; why?: string; area?: number; price?: number; utilities?: number; forest?: string | null; takes?: number; lots?: P2[][]; roads?: { good: boolean; say: string; lines: P2[][]; half: number } }
interface Done { good: boolean; why: string | null }

/** Metres from the first corner within which a click closes the area; from far away it is a distance on the screen, as for taking hold of a corner. */
const CLOSE = 3, HOLD = 14;

export const priced = (n: number): string => { const a = Math.abs(n), s = n < 0 ? '-' : ''; return a >= 1e6 ? `${s}$${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${s}$${(a / 1e3).toFixed(1)}k` : `${s}$${a.toFixed(0)}`; };
const sentence = (words: string): string => words && words[0]!.toUpperCase() + words.slice(1);
/** What is said of an area by the pointer. */
export function telling(q: Quote, change = false): string {
  if (!q.good) return sentence(q.why ?? '');
  const { area = 0, price = 0, utilities = 0, takes = 0 } = q, imported = `utilities ${priced(utilities)}/day if imported`;
  return [change ? `Area ${(area / 10000).toFixed(2)} ha: expansion ${priced(price)}` : `Area ${(area / 10000).toFixed(2)} ha: setup ${priced(price)}`, sentence(imported), q.forest && sentence(q.forest), takes > 0 && `Demolishes ${takes} building${takes === 1 ? '' : 's'}`, q.roads?.say].filter(Boolean).join('\n');
}
const cross = (a: P2, b: P2, c: P2) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
const meet = (a: P2, b: P2, c: P2, d: P2) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
/** Whether a line through these points, closed or not, crosses itself. */
export function crosses(points: readonly P2[], closed: boolean): boolean {
  const n = points.length, m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) for (let j = i + 2; j < m; j++) if (meet(points[i]!, points[i + 1]!, points[j]!, points[(j + 1) % n]!)) return true;
  return false;
}
/** Metres from a point to a lot, 0 inside it. */
export function beyond(lot: readonly P2[], [x, z]: P2): number {
  let least = Infinity, inside = false;
  lot.forEach((a, i) => {
    const b = lot[(i + 1) % lot.length]!, dx = b[0] - a[0], dz = b[1] - a[1], t = Math.min(Math.max(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1), 0), 1);
    least = Math.min(least, Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z)); if (a[1] > z !== b[1] > z && x < a[0] + (dx * (z - a[1])) / dz) inside = !inside;
  });
  return inside ? 0 : least;
}

export class SimFields {
  /** What the player did, for its sound. */
  deed: (sound: string) => void = () => {};
  private pending: Pending | undefined; private points: P2[] = [];
  private edit: { id: number; was: P2[]; held: number } | undefined;
  private pointer: P2 | undefined; private stale = false; private seen = ''; private busy = false; private quote: Quote | undefined;
  /** What was last refused; it stays by the pointer until that moves on. */
  private refused: { why: string; at: P2 | undefined } | undefined;
  private readonly asked: Newest<{ id: number; points: P2[]; roads: boolean }, Quote>;
  private readonly sim: Sim; private readonly view: Overlook; private readonly tape: Tape;
  constructor(sim: Sim, view: Overlook, tape: Tape) {
    this.sim = sim; this.view = view; this.tape = tape;
    this.asked = new Newest(({ id, points, roads }) => sim.ask<Quote>('area_quote', id, points, roads), (quote, { id }) => { if (id === this.id && !this.refused) { this.quote = quote; this.draw(); } });
  }
  private get id(): number | undefined { return this.pending?.id ?? this.edit?.id; }
  /** The pointer is this tool's. */
  get on(): boolean { return this.id !== undefined; }

  /** The building stands and its land is to be drawn. */
  begin(pending: Pending): void { this.finish(); this.pending = pending; this.stale = true; }
  /** The corners of land that is there can be dragged. */
  change(id: number, polygon: readonly P2[]): void { this.finish(); this.points = polygon.map(p => [...p] as P2); this.edit = { id, was: [...this.points], held: -1 }; this.stale = true; }
  /** Lets go; a building without land goes too. */
  finish(): void {
    if (!this.on) return;
    if (this.pending) void this.sim.order('area_drop', this.pending.id);
    this.over();
  }
  private over(): void { this.pending = this.edit = this.quote = this.refused = undefined; this.points = []; this.asked.forget(); this.tape.clear(); }
  /** One step back: false when there is nothing to let go. */
  cancel(): boolean {
    if (!this.on) return false;
    if (this.edit && this.edit.held >= 0) { this.points = [...this.edit.was]; this.edit.held = -1; this.quote = undefined; this.stale = true; } else this.finish();
    return true;
  }
  /** Takes the last corner back. */
  back(): void { if (this.pending && !this.busy && this.points.pop()) { this.refused = this.quote = undefined; this.stale = true; } }

  /** Fingers work it: they are nowhere once they are lifted. */ touch = false;
  /** Whether a finger there takes hold of a corner, and does not move the map. */
  grips(at: P2): boolean { return Boolean(this.edit) && this.points.some(p => apart(this.view.project(...p), at) < 48); }
  move(to: P2 | undefined): void { this.pointer = to; this.stale = true; }
  private aim(): P2 | undefined { const hit = this.pointer && this.view.pick(...this.pointer); return hit && [hit.x, hit.z]; }
  /** Metres a distance on the screen is where the camera looks. */
  private wide(pixels: number): number { return (this.view.far * pixels) / innerHeight * 1.5; }
  private closes(at: P2): boolean { const [first] = this.points; return first !== undefined && this.points.length > 1 && Math.hypot(at[0] - first[0], at[1] - first[1]) <= Math.max(CLOSE, this.wide(HOLD)); }

  press(): void {
    const at = this.aim(), { edit } = this; if (!at || !edit || this.busy) return;
    let least = Math.max(CLOSE, this.wide(HOLD)); edit.held = -1;
    this.points.forEach(([x, z], i) => { const far = Math.hypot(x - at[0], z - at[1]); if (far < least) { least = far; edit.held = i; } });
    this.stale = true;
  }
  release(): void {
    if (this.busy) return;
    if (this.pending) { this.click(this.pending); return; }
    const { edit } = this, at = this.aim(); if (!edit || edit.held < 0) return;
    const held = edit.held; edit.held = -1; if (at) this.points[held] = at;
    const [x, z] = this.points[held]!, [a, b] = edit.was[held]!; if (x === a && z === b) return;
    void this.commit(edit);
  }
  private refuse(why: string): void { this.refused = { why, at: this.pointer }; this.asked.forget(); this.deed('ui.error'); this.draw(); }

  private click(pending: Pending): void {
    const at = this.aim(), { points } = this; if (!at) return;
    if (this.closes(at)) { if (points.length < 3) this.refuse('Production area needs at least three points before it can be closed'); else if (crosses(points, true)) this.refuse('Production area edges cannot cross'); else void this.build(pending); return; }
    if (!points.length && beyond(pending.lot, at) > pending.reach) { this.refuse(`Start the production area within ${pending.reach} m of the building`); return; }
    if (crosses([...points, at], false)) { this.refuse('Production area edges cannot cross'); return; }
    points.push(at); this.refused = undefined; this.stale = true; this.deed('ui.click');
  }
  private async build({ id }: Pending): Promise<void> {
    const points = [...this.points]; this.busy = true; this.asked.forget();
    try {
      const quote = await this.sim.ask<Quote>('area_quote', id, points, true); if (this.pending?.id !== id) return;
      this.quote = quote;
      if (!quote.good) { this.refuse(quote.why ?? ''); return; } if (quote.roads && !quote.roads.good) { this.refuse(quote.roads.say); return; }
      const { good, why } = await this.sim.order<Done>('area_build', id, points, Boolean(quote.roads)); if (this.pending?.id !== id) return;
      if (good) { this.over(); this.deed('world.building_place'); } else this.refuse(why ?? '');
    } finally { this.busy = false; this.stale = true; }
  }
  private async commit(edit: NonNullable<SimFields['edit']>): Promise<void> {
    const to = [...this.points]; this.busy = true; this.asked.forget();
    try {
      const { good, why } = crosses(to, true) ? { good: false, why: 'Production area edges cannot cross' } : await this.sim.order<Done>('area_change', edit.id, edit.was, to); if (this.edit !== edit) return;
      this.quote = undefined; if (good) { edit.was = to; this.deed('world.building_place'); } else { this.points = [...edit.was]; this.refuse(why ?? ''); }
    } finally { this.busy = false; this.stale = true; }
  }

  /** The area as it would be with the pointer's corner. */
  private shape(): P2[] {
    const { points, edit } = this, at = this.touch && !edit ? undefined : this.aim(); if (!at || this.busy) return points;
    if (edit) return edit.held < 0 ? points : points.map((p, i) => (i === edit.held ? at : p));
    const last = points.at(-1); return this.closes(at) || (last && last[0] === at[0] && last[1] === at[1]) ? points : [...points, at];
  }
  update(): void {
    if (!this.on || this.busy || (!this.stale && this.view.seen === this.seen)) return;
    this.stale = false; this.seen = this.view.seen; const { refused, pointer } = this;
    if (refused && (!pointer || !refused.at || Math.hypot((pointer[0] - refused.at[0]) * innerWidth, (pointer[1] - refused.at[1]) * innerHeight) > 24)) this.refused = undefined;
    const points = this.shape();
    if (this.refused || points.length < 3 || (this.edit && this.edit.held < 0)) { this.asked.forget(); this.quote = undefined; } else if (crosses(points, true)) { this.asked.forget(); this.quote = { good: false, why: 'Production area edges cannot cross' }; } else this.asked.ask({ id: this.id!, points, roads: Boolean(this.pending) });
    this.draw();
  }

  private draw(): void {
    const { tape, quote, pending, refused, edit } = this, points = this.shape(), bad = Boolean(refused) || quote?.good === false || quote?.roads?.good === false, t = Math.max(tape.far * 0.003, 0.25);
    tape.begin();
    if (pending) for (let i = 0; i < pending.lot.length; i++) this.line(pending.lot[i]!, pending.lot[(i + 1) % pending.lot.length]!, t * 0.7);
    points.forEach((p, i) => { if (i + 1 < points.length || points.length > 2) this.line(p, points[(i + 1) % points.length]!, t); });
    const r = t * 3.2; for (const [x, z] of edit ? points : points.slice(0, this.points.length)) tape.strip([[[x - r, z - r], [x + r, z - r]], [[x - r, z + r], [x + r, z + r]]], 4.5);
    if (quote?.good) for (const lot of quote.lots ?? []) tape.strip(filled(lot), 1);
    for (const road of quote?.roads?.lines ?? []) for (let i = 1; i < road.length; i++) this.line(road[i - 1]!, road[i]!, quote!.roads!.half);
    tape.end(bad);
    const hint = refused ? sentence(refused.why) : quote ? telling(quote, Boolean(edit)) : '';
    if (hint) tape.say(hint, this.pointer, bad); else tape.say('', undefined);
  }
  private line(a: P2, b: P2, half: number): void {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]); if (long < 0.01) return;
    const n = Math.min(Math.ceil(long / 5), 200), [ox, oz] = [((b[1] - a[1]) / long) * half, ((a[0] - b[0]) / long) * half];
    this.tape.strip(Array.from({ length: n + 1 }, (_, i) => { const x = a[0] + ((b[0] - a[0]) * i) / n, z = a[1] + ((b[1] - a[1]) * i) / n; return [[x - ox, z - oz], [x + ox, z + oz]]; }), 4.5);
  }
}
