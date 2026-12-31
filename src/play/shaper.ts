// SPDX-License-Identifier: GPL-3.0-or-later
/** Raises, lowers, flattens, smooths and grades the ground while the button is held. */
import { along, SHAPES, type Anchor, type Press, type Shape, type Strength } from '../world/terrain.ts';
import type { World } from '../world/world';
import type { BrushMark } from '../render/brush_mark';
import { clearing } from '../render/trees';
import type { P2 } from '../roads/path.ts';
import type { Overlook } from './overlook';
import type { Tape } from './tape';

export const STRENGTHS = ['Gentle', 'Normal', 'Strong'] as const;
/** What holds the ground, as the simulation numbers it. */
const HELD = { road: 1, building: 2, field: 8 } as const;
const name = (s: Shape) => s[0]!.toUpperCase() + s.slice(1);
const tenth = (v: number, signed = false) => { const r = Math.round(v * 10) / 10 || 0; return `${r < 0 ? '−' : signed && r > 0 ? '+' : ''}${Math.abs(r).toFixed(1)}`; };

/** Whoever moves the ground for the brush. */
export interface Digs {
  /** The brush stands there now. */ aim(x: number, z: number, radius: number, follow: boolean): void;
  /** The samples the brush may not move, and the height that Flatten takes there if it is not the ground's. */ kept(follow: boolean): Uint8Array; yard(x: number, z: number): number | undefined;
  press(press: Press, follow: boolean): void; work(x: number, z: number, seconds: number): void; /** Metres the stroke has moved the ground at a place. */ moved(x: number, z: number): number;
  /** Lets the brush go; says why when the stroke was undone. */ release(): string | undefined | Promise<string | undefined>;
}

export class Shaper {
  shape: Shape | undefined; wide = 60; strength: Strength = 1; follow = false;
  private pointer: P2 | undefined; private held: Shape | undefined; private ends: Anchor[] = [];
  private note = ''; private noteFor = 0; private told = 0; private level = 0;
  private readonly works: Digs; private readonly world: World; private readonly view: Overlook; private readonly mark: BrushMark; private readonly tape: Tape; private readonly amount: HTMLElement;
  constructor(works: Digs, world: World, view: Overlook, mark: BrushMark, tape: Tape, amount: HTMLElement) { this.works = works; this.world = world; this.view = view; this.mark = mark; this.tape = tape; this.amount = amount; }

  /** Takes up a shape, or puts the brush down. */
  take(shape: Shape | undefined): void { this.release(); if (shape !== this.shape) this.ends = []; this.shape = shape; if (!shape) this.clear(); }
  /** The next or the last of the five. */
  turn(by: number): Shape { const s = SHAPES[(SHAPES.indexOf(this.shape!) + by + SHAPES.length) % SHAPES.length]!; this.take(s); this.told = 1.5; return s; }
  widen(by: number): void { this.release(); this.wide = Math.min(Math.max(this.wide + by * 10, 20), 200); this.told = 1.5; }
  harden(): void { this.release(); this.strength = ((this.strength + 1) % 3) as Strength; this.told = 1.5; }
  move(to: P2 | undefined): void { this.pointer = to; if (!to) this.release(); }

  /** The button goes down: the left one works, the right one turns Raise and Lower round. */
  press(right: boolean): void {
    const at = this.pointer && this.view.pick(...this.pointer), { shape, ends } = this;
    if (!at || !shape || this.held) return;
    if (right && shape !== 'raise' && shape !== 'lower') return;
    if (shape === 'ramp' && ends.length < 2) {
      if (ends[0] && Math.hypot(at.x - ends[0].x, at.z - ends[0].z) < 1) this.say('Ramp anchors must be at least 1 m apart'); else ends.push({ x: at.x, y: this.world.ground(at.x, at.z), z: at.z });
      return;
    }
    this.held = right ? (shape === 'raise' ? 'lower' : 'raise') : shape; this.level = this.floor(at.x, at.z);
    this.works.press({ shape: this.held, radius: this.wide / 2, strength: this.strength, x: at.x, z: at.z, level: this.level, ...(ends.length === 2 ? { ramp: [ends[0]!, ends[1]!] as const } : {}) }, this.follow);
  }
  release(): void { if (!this.held) return; this.held = undefined; void Promise.resolve(this.works.release()).then(why => { if (why) this.say(`${why}, so the stroke was undone`); }); }
  /** Esc: the ends of a ramp go first. */
  cancel(): boolean { if (this.held) { this.release(); return true; } if (!this.ends.length) return false; this.ends = []; return true; }

  private say(what: string): void { this.note = what; this.noteFor = 2.5; }
  /** The height Flatten takes: a building's floor on its yard, the ground elsewhere. */
  private floor(x: number, z: number): number { return this.works.yard(x, z) ?? this.world.ground(x, z); }

  step(seconds: number): void {
    const { shape, pointer, view, world, ends } = this;
    if (!shape) return;
    this.noteFor -= seconds; this.told -= seconds;
    let at = pointer && view.pick(...pointer);
    if (at && this.held) { this.works.work(at.x, at.z, seconds); at = view.pick(...pointer!) ?? at; }
    const inside = at && Math.max(Math.abs(at.x), Math.abs(at.z)) < world.half;
    if (!at || !inside) { this.clear(); if (at) this.tape.say('Outside the world', pointer, true); return; }
    this.works.aim(at.x, at.z, this.wide / 2, this.follow);
    const now = this.held ?? shape, ramp = ends.length === 2 ? [ends[0]!, ends[1]!] as const : undefined, kept = this.works.kept(this.follow);
    if (!this.held) this.level = this.floor(at.x, at.z);
    const flat = { x: at.x, y: this.level, z: at.z };
    this.mark.show(at.x, at.z, this.wide / 2, now, now === 'flatten' ? [flat, flat] : ramp, kept);
    clearing.value.set(at.x, at.z, this.wide / 2);
    this.guide();
    const lines: string[] = [];
    if (now === 'flatten') lines.push(`Flatten ${tenth(this.level)} m`);
    else if (now === 'ramp') lines.push(!ends[0] ? 'Ramp: set A' : !ramp ? `A ${tenth(ends[0].y)} m, set B` : `Ramp ${tenth(along(ramp, at.x, at.z))} m, ${tenth((100 * (ramp[1].y - ramp[0].y)) / Math.hypot(ramp[1].x - ramp[0].x, ramp[1].z - ramp[0].z), true)} %`);
    if (this.told > 0) lines.push(`${lines.length ? '' : `${name(now)}, `}${STRENGTHS[this.strength].toLowerCase()}`);
    const why = this.keeps(at.x, at.z, kept);
    if (why) lines.push(why);
    if (this.noteFor > 0) lines.push(this.note);
    this.tape.say(lines.join('\n'), pointer, this.noteFor > 0);
    const moved = this.works.moved(at.x, at.z), { style } = this.amount;
    this.amount.textContent = this.held ? `${tenth(moved, true)} m` : `${this.wide} m`;
    style.color = this.held && Math.abs(moved) >= 0.05 ? (moved > 0 ? '#ffdb9e' : '#b8deff') : '#fff';
    style.display = 'block'; style.left = `${((pointer![0] + 1) / 2) * innerWidth}px`; style.top = `${((1 - pointer![1]) / 2) * innerHeight}px`;
  }

  /** What the brush will leave alone, in words. */
  private keeps(x: number, z: number, kept: Uint8Array): string {
    const { header: { cell, samples: n }, half } = this.world, r = this.wide / 2; let what = 0, free = false;
    for (let j = Math.max(Math.ceil((z - r + half) / cell), 0); j <= Math.min((z + r + half) / cell, n - 1); j++) for (let i = Math.max(Math.ceil((x - r + half) / cell), 0); i <= Math.min((x + r + half) / cell, n - 1); i++) {
      if (Math.hypot(i * cell - half - x, j * cell - half - z) > r) continue;
      const k = kept[j * n + i]!; what |= k; if (!k) free = true;
    }
    if (!what) return '';
    return `${what === HELD.road ? 'Road' : what === HELD.building ? 'Building and its yard' : what === HELD.field ? 'Field' : 'Road, building and yard'} ${free ? 'kept' : 'protected'}`;
  }
  /** The ends of the ramp and the line between them. */
  private guide(): void {
    const [a, b] = this.ends, { tape } = this, wide = Math.max(tape.far * 0.002, 0.15), dot = Math.max(tape.far * 0.008, 0.6);
    tape.begin();
    for (const e of this.ends) tape.strip(Array.from({ length: 17 }, (_, i) => { const t = (i / 16) * Math.PI * 2; return [[e.x, e.z], [e.x + Math.cos(t) * dot, e.z + Math.sin(t) * dot]] as const; }), 4.5);
    if (a && b) { const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz), ux = (-dz / l) * wide, uz = (dx / l) * wide, many = Math.ceil(l / 4); tape.strip(Array.from({ length: many + 1 }, (_, i) => { const x = a.x + (dx * i) / many, z = a.z + (dz * i) / many; return [[x - ux, z - uz], [x + ux, z + uz]] as const; }), 4.5); }
    tape.end(false);
  }
  private clear(): void { this.mark.hide(); this.tape.clear(); this.amount.style.display = 'none'; clearing.value.set(1e6, 1e6, 1); }
}
