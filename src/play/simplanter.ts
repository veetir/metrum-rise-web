// SPDX-License-Identifier: GPL-3.0-or-later
/** The planting brushes in the simulation's city: it alone plants, clears and paints, and says why it does not. */
import type { Ink, RingMark } from '../render/ring_mark.ts';
import type { P2 } from '../roads/path.ts';
import { Newest } from '../sim/newest.ts';
import { plantOf } from '../sim/pieces.ts';
import type { Sim } from '../sim/sim.ts';
import type { Plant, PresetId } from '../world/plants.ts';
import type { World } from '../world/world.ts';
import type { Overlook } from './overlook.ts';
import { handOf, SIZES, type Hand, type Planting } from './planting.ts';
import type { Tape } from './tape.ts';

/** The game's numbers of what its brush plants. */
export const PRESET: Readonly<Record<PresetId, number>> = {
  rock: 3, pine: 4, spruce: 5, birch: 6, aspen: 7, mixed_forest: 8, scattered_trees: 9, young_forest: 10, lilac: 11, spirea: 12, rugosa_rose: 13, cotoneaster: 14, mountain_pine: 15, juniper: 16,
  peony: 20, lupine: 21, hydrangea: 23, rhododendron: 24, summer_flowers: 25, grey_alder: 31, rowan: 32, dead_tree: 33, stump: 34, fallen_trunk: 35,
};
const HEDGE = 17;
/** Why a plant cannot stand at a place, and why land is not painted, by the game's numbers. */
const WHY = ['', 'Nothing to plant', 'Outside the world', 'Ground is under water', 'Ground is too uneven', 'Blocked by a road, building or field', 'Too close to a path or street light', 'Too close to another plant'];
const UNPAINTED = ['', 'This land cannot be painted', 'Outside the world', 'Water stays water'];
const INK: Record<Hand, Ink> = { preset: 'plant', yard: 'plant', line: 'plant', paint: 'paint', clears: 'remove' };
/** Seconds between two touches of a brush held still; from one plant to the next in the game's list. */
const AGAIN = 0.1, STRIDE = 0x9e3779b1;
/** Longest hedge drawn at once, metres. */
const LONG = 256;

type Lanes = [number, number, number, number, number, number];
type Aim = { kind: 'one'; x: number; z: number; preset: number; pick: number } | { kind: 'row'; from: P2; to: P2 } | { kind: 'end'; to: P2 };
interface Answer { plants: Plant[]; why: string; end?: P2 }

export class SimPlanter {
  what: Planting | undefined;
  /** What the player did, for its sound. */ deed: (sound: string) => void = () => {};
  /** Shows plants where they would stand. */ show: (plants: readonly Plant[]) => void = () => {};
  private readonly radii: Record<Hand, number> = { preset: 32, yard: 8, paint: 32, clears: 16, line: 1 };
  private pointer: P2 | undefined; private held = false; private last: P2 | undefined; private wait = 0; private first: P2 | undefined; private busy = false;
  private note = ''; private noteFor = 0; private told = 0; private pick = 1; private asked = ''; private answer: Answer | undefined;
  /** Touches of one press are one step back. */ private stroke = Date.now() % 1e9;
  private readonly hover: Newest<Aim, Answer>; private readonly sim: Sim; private readonly world: World; private readonly view: Overlook; private readonly mark: RingMark; private readonly tape: Tape; private readonly amount: HTMLElement;
  constructor(sim: Sim, world: World, view: Overlook, mark: RingMark, tape: Tape, amount: HTMLElement) {
    this.sim = sim; this.world = world; this.view = view; this.mark = mark; this.tape = tape; this.amount = amount;
    this.hover = new Newest(aim => this.look(aim), answer => { this.answer = answer; this.show(answer.why ? [] : answer.plants); });
  }

  take(what: Planting | undefined): void { const before = this.what; this.release(); this.drop(); this.what = what; this.told = 1.5; if (before && !what) this.clear(); }
  get wide(): number { return this.what && !this.lines ? this.radii[handOf(this.what)] * 2 : 0; }
  get ones(): boolean { return Boolean(this.what && 'preset' in this.what && this.radii[handOf(this.what)] <= 1); }
  private get lines(): boolean { return Boolean(this.what && 'line' in this.what); }
  widen(by: number): void {
    if (!this.what || this.lines) return;
    const hand = handOf(this.what), [least, most] = SIZES[hand], r = this.radii[hand] * 1.4 ** by;
    this.release(); this.drop(); this.radii[hand] = Math.min(Math.max(r < 2 && by < 0 ? least : r < 2 ? 2 : Math.round(r), least), most); this.told = 1.5;
  }
  move(to: P2 | undefined): void { this.pointer = to; if (!to) { this.release(); this.drop(); } }
  change(): void { this.asked = ''; }

  press(): void {
    const { what } = this, at = this.at; if (!what || this.held || !at) return;
    this.stroke++;
    if (this.lines) { this.first = this.answer?.end ?? [at.x, at.z]; this.held = true; return; }
    if (this.ones && 'preset' in what) { void this.set(at.x, at.z, PRESET[what.preset]); return; }
    this.held = true; this.last = undefined; this.wait = 0;
  }
  release(): void {
    if (!this.held) return;
    const { first, what } = this, at = this.at; this.held = false; this.first = undefined;
    if (first && at) { void this.lay(first, [at.x, at.z]); return; }
    this.drop(); if (what && 'paint' in what) void this.sim.order('type_rest');
  }

  /** What would come of a click there. */
  private async look(aim: Aim): Promise<Answer> {
    const { sim } = this;
    if (aim.kind === 'end') return { plants: [], why: '', end: await sim.ask<P2>('hedge_end', ...aim.to) };
    if (aim.kind === 'one') { const { plant, why } = await sim.ask<{ plant?: Lanes; why: number | null }>('plant_at', aim.x, aim.z, aim.preset, aim.pick); return { plants: plant ? plantOf(...plant) : [], why: WHY[why ?? 0]! }; }
    if (Math.hypot(aim.to[0] - aim.from[0], aim.to[1] - aim.from[1]) > LONG) return { plants: [], why: 'Too long for one hedge' };
    const row = await sim.ask<Lanes[]>('hedge_at', ...aim.from, ...aim.to, HEDGE); return { plants: row.flatMap(piece => plantOf(...piece)), why: row.length ? '' : 'No room for a hedge here' };
  }
  private ask(aim: Aim): void { const key = JSON.stringify(aim, (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 20) : v)); if (key !== this.asked) { this.asked = key; this.hover.ask(aim); } }

  private async set(x: number, z: number, preset: number): Promise<void> {
    if (this.busy) return;
    this.busy = true; const { pick, answer } = this, stands = await this.sim.order<boolean>('plant_set', x, z, preset, pick); this.busy = false;
    if (stands) { this.pick = pick + STRIDE >>> 0; this.deed('world.tree_plant'); this.drop(); } else { this.say(answer?.why || 'No room for a plant here'); this.deed('ui.error'); }
  }
  private async lay(from: P2, to: P2): Promise<void> {
    const { answer } = this, many = await this.sim.order<number>('hedge_lay', ...from, ...to, HEDGE, this.stroke); this.drop();
    if (many) this.deed('world.tree_plant'); else { this.say(answer?.why || 'No room for a hedge here'); this.deed('ui.error'); }
  }
  /** One touch of a brush. Several at once would come late together, so the next waits for this one. */
  private async touch(x: number, z: number, radius: number): Promise<void> {
    const what = this.what!, { sim, stroke } = this; this.busy = true;
    if ('clears' in what) { if (await sim.order<number>('plant_clear', x, z, radius, stroke)) this.deed('world.bulldoze'); }
    else if ('paint' in what) { const { why } = await sim.order<{ why: number }>('type_paint', x, z, radius, 'type' in what.paint ? what.paint.type : what.paint.rock, stroke); if (why) this.say(UNPAINTED[why]!); else this.noteFor = 0; }
    else if ('preset' in what && await sim.order<number>('plant_sow', x, z, radius, PRESET[what.preset], stroke)) this.deed('world.tree_plant');
    this.busy = false;
  }

  private say(what: string): void { this.note = what; this.noteFor = 1.5; }
  private drop(): void { this.first = undefined; this.asked = ''; this.answer = undefined; this.hover.forget(); this.show([]); }
  private get at() { const { pointer, view } = this; return pointer && view.pick(...pointer); }

  step(seconds: number): void {
    const { what, pointer, world } = this;
    if (!what) return;
    this.noteFor -= seconds; this.told -= seconds; this.wait -= seconds;
    const at = this.at;
    if (!at || Math.max(Math.abs(at.x), Math.abs(at.z)) >= world.half) { if (this.asked) this.drop(); this.clear(); if (at) this.tape.say('Outside the world', pointer, true); return; }
    const hand = handOf(what), radius = this.radii[hand], { ones } = this;
    if (this.lines) { this.draw([at.x, at.z]); return; }
    if (ones && 'preset' in what) { if (!this.busy) this.ask({ kind: 'one', x: at.x, z: at.z, preset: PRESET[what.preset], pick: this.pick }); }
    else if (this.held && !this.busy) {
      const gone = this.last ? Math.hypot(at.x - this.last[0], at.z - this.last[1]) : Infinity;
      if (gone > radius * (hand === 'clears' ? 0.1 : 0.5) || ((hand === 'preset' || hand === 'yard') && this.wait <= 0)) { this.last = [at.x, at.z]; this.wait = AGAIN; void this.touch(at.x, at.z, radius); }
    }
    const bad = ones ? this.answer?.why ?? '' : '';
    this.mark.show(at.x, at.z, ones ? 1.5 : radius, bad ? 'remove' : INK[hand]);
    this.tape.say(this.noteFor > 0 ? this.note : bad, pointer, true);
    const { style } = this.amount;
    this.amount.textContent = `${Math.round(radius * 2)} m`; style.color = '#fff'; style.display = ones || (this.told <= 0 && !this.held) ? 'none' : 'block';
    style.left = `${((pointer![0] + 1) / 2) * innerWidth}px`; style.top = `${((1 - pointer![1]) / 2) * innerHeight}px`;
  }
  private draw(to: P2): void {
    const { first, mark, tape, pointer } = this; this.ask(first ? { kind: 'row', from: first, to } : { kind: 'end', to });
    const bad = first && this.answer?.why, on = first ? to : this.answer?.end ?? to;
    mark.show(...on, 0.8, bad ? 'remove' : 'plant'); this.amount.style.display = 'none';
    tape.say(this.noteFor > 0 ? this.note : bad || (first ? `${Math.max(Math.round(Math.hypot(to[0] - first[0], to[1] - first[1])), 1)} m` : ''), pointer, Boolean(this.noteFor > 0 || bad));
  }
  private clear(): void { this.mark.hide(); this.tape.clear(); this.amount.style.display = 'none'; }
}
