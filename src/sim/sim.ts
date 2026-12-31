// SPDX-License-Identifier: GPL-3.0-or-later
/** The page's end of the simulation: orders go out, and the last two states come in and stay here for the drawing. */
import { HANDHELD } from '../ui/handheld.ts';
import type { Moving, Pair } from '../life/moving.ts';
import type { Piece } from './pieces.ts';
import { State } from './state.ts';
import type { Answer, From, Order } from './worker.ts';

/** What `Sim` needs of a worker. */
export interface Port { postMessage(order: Order, hand?: Transferable[]): void; onmessage: ((e: MessageEvent<Answer>) => void) | null }

export class Sim implements Moving {
  readonly cars: Pair; readonly people: Pair; share = 1;
  /** Why it stopped, if it did. */ failed = '';
  /** Why the player's city on this map could not be loaded, if so: a new one stands in its place, and must not be kept over it. */ refused = '';
  /** Hears how much of the simulation has arrived, 0 to 1. */ arrives: (share: number) => void = () => {};
  /** States that came. */ count = 0;
  /** Pieces of the city that came and wait to be put in place, the oldest first. */ readonly pieces: Piece[] = [];
  /** Whether every piece there is has come. */ whole = false;
  /** The page's number for each car look; 255 for one it has no model for. */ readonly looks = new Uint8Array(256);
  /** Orders not yet answered: until then nothing is said of what they change. */ private ordered = 0;
  /** Orders given since the page opened. */ orders = 0;
  private saving: ((why: string) => void) | undefined; private kept: Promise<string> | undefined;
  private readonly checks: ((why: string) => void)[] = [];
  private readonly asked: ((answer: string) => void)[] = [];
  before = new State(); now = new State(); private readonly eye: [number, number, number] = [0, 0, 0]; private fast = 0; private came = 0; private gap = 0;
  private readonly port: Port; private readonly time: () => number;
  constructor(port: Port, time = () => performance.now()) {
    this.port = port; this.time = time;
    this.cars = { before: this.before.cars, now: this.now.cars }; this.people = { before: this.before.people, now: this.now.people };
    port.onmessage = ({ data }) => { if (this.failed) return; if (typeof data === 'string') this.stop(data); else if (data instanceof ArrayBuffer) this.take(data); else if ('whole' in data) this.whole = !this.ordered; else if ('arrived' in data) this.arrives(data.arrived); else if ('saved' in data) { this.saving!(data.saved); this.saving = undefined; } else if ('refused' in data) this.refused = data.refused; else if ('checked' in data) this.checks.shift()!(data.checked); else if ('answer' in data) this.asked.shift()!(data.answer); else { this.whole = false; this.pieces.push(data); } };
  }
  stop(why: string): void {
    this.failed = why || 'The simulation stopped';
    this.saving?.(this.failed); this.saving = undefined;
    for (const answer of this.asked.splice(0)) answer('');
    for (const checked of this.checks.splice(0)) checked(this.failed);
  }
  /** Loads a city. It waits, paused, until it is given a speed. */
  load(from: From): void { this.port.postMessage({ load: from, ahead: HANDHELD ? 48 : 384 }); }
  /** Keeps the city as the player's on this map, and says why if it could not. One at a time. */
  save(map: string, view: readonly number[]): Promise<string> { if (this.failed) return Promise.resolve(this.failed); return this.kept ??= new Promise<string>(done => { this.saving = done; this.port.postMessage({ save: map, view }); }).finally(() => { this.kept = undefined; }); }
  /** Why a save in the store, or a city from elsewhere, could not be loaded; nothing when it could. */
  check(save: string | ArrayBuffer): Promise<string> { if (this.failed) return Promise.resolve(this.failed); return new Promise(done => { this.checks.push(done); this.port.postMessage({ check: save }); }); }
  /** Times 1x; 0 pauses. */
  speed(times: number): void { if (times === this.fast) return; this.fast = times; this.port.postMessage({ speed: times }); }
  /** What its clock shows, in hours since the first day began. */
  get hours(): number { return (this.now.day - 1) * 24 + this.now.minute / 60; }
  /** Sets how far between the two states this frame is, and where its camera stands. */
  frame(x: number, y: number, z: number): void { const { eye } = this; eye[0] = x; eye[1] = y; eye[2] = z; this.share = this.gap ? Math.min((this.time() - this.came) / this.gap, 1) : 1; }

  /** Asks the simulation by the name of the game's own function. */
  ask<T>(...question: readonly unknown[]): Promise<T> { return this.put(question, false); }
  /** The same for what may change the city. */
  order<T>(...question: readonly unknown[]): Promise<T> { return this.put(question, true); }
  private put<T>(question: readonly unknown[], order: boolean): Promise<T> {
    if (this.failed) return Promise.reject(new Error(this.failed));
    if (order) { this.whole = false; this.ordered++; this.orders++; }
    return new Promise((done, fail) => { this.asked.push(answer => { if (order) this.ordered--; if (answer) { try { done(JSON.parse(answer)); } catch (e) { fail(e); } } else fail(new Error(this.failed || `The simulation cannot say: ${question[0]}`)); }); this.port.postMessage({ ask: JSON.stringify(question), order }); });
  }
  /** The first piece, the land; the rest of the city needs it. */
  async land(): Promise<Uint32Array> {
    while (!this.pieces.length) { if (this.failed) throw new Error(this.failed); await new Promise(done => setTimeout(done, 10)); }
    return this.next()!.words;
  }
  /** The next piece to put in place. The worker makes another for it. */
  next(): Piece | undefined { const piece = this.pieces.shift(); if (piece) this.port.postMessage({ took: this.eye }); return piece; }

  private take(block: ArrayBuffer): void {
    const { before, cars, people } = this, now = this.time();
    before.bytes.set(new Uint8Array(block)); this.port.postMessage({ block, eye: this.eye }, [block]);
    // What the simulation calls a look, the page knows as one of its models.
    const { kind, count } = before.cars; for (let i = 0; i < count; i++) kind[i] = this.looks[kind[i]!]!;
    const figures = before.people; for (let i = 0; i < figures.count; i++) figures.kind[i]! &= 3;
    this.before = this.now; this.now = before;
    cars.before = cars.now; cars.now = before.cars; people.before = people.now; people.now = before.people;
    // The next one will take as long as this one did; after a pause that says nothing.
    this.gap = this.count++ ? Math.min(now - this.came, 250) : 0; this.came = now;
  }
}
export function startSim(): Sim {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), sim = new Sim(worker as Port);
  // What it catches itself it tells; this is a browser that cannot run it at all.
  worker.onerror = e => { console.error(e.message); sim.stop('The simulation could not start. Update your browser and try again.'); };
  worker.onmessageerror = () => sim.stop('The simulation could not be read');
  return sim;
}
