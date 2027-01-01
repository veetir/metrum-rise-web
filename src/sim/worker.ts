// SPDX-License-Identifier: GPL-3.0-or-later
/** Runs the game's own simulation (WebAssembly) off the page's thread. `sim.ts` is its other end. */
import { Pace } from './pace.ts';
import { KINDS, type Piece } from './pieces.ts';
import { keep, kept } from './shelf.ts';
import { STATE_BYTES } from './state.ts';

/** Where the camera is: the simulation gives those the game draws from there. */
export type Eye = readonly [number, number, number];
/** A folder of `public/sim` with a city in it, or a map: the player's city there, or a new one. */
export type From = { folder: string } | { map: string };
export type Order = { load: From; ahead: number } | { /** Keeps the city as the player's on this map. */ save: string; view: readonly number[] } | { /** A save in the store, or a city from elsewhere: whether it could be loaded. */ check: string | ArrayBuffer } | { speed: number } | { block: ArrayBuffer; eye: Eye } | { /** The page has put a piece in place. */ took: Eye } | { /** Answered in the order they were asked. */ ask: string; /** It may change the city. */ order: boolean };
/** A block is a `State`; a text says why there is none; `whole` says that no piece is left to send. */
export type Answer = ArrayBuffer | string | Piece | { whole: true } | { /** The share of the simulation that has arrived. */ arrived: number } | { /** Why the city was not kept; nothing when it was. */ saved: string } | { /** Why the player's city could not be loaded; a new one was, and the old one is still in the store. */ refused: string } | { /** Why a save could not be loaded; nothing when it could. */ checked: string } | { /** JSON; none when it could not be answered. */ answer: string };
interface Module {
  memory: WebAssembly.Memory; room(bytes: number): number; load(save: number, saveBytes: number, packs: number, packsBytes: number): number; check(save: number, saveBytes: number): number;
  speed(times: number): void; look(...eye: Eye): void; step(frames: number): void; state(): number; piece(): number;
  ask(question: number, bytes: number): number; answer(): number; save(): number; saved(): number;
}

/** Frames between two states, and the longest a run of late frames keeps orders waiting. */
const EVERY = 2, STRETCH = 30;
/** Pieces on their way to the page at most, and the longest that making some keeps the next frame waiting. */
const AHEAD = 24, MAKING = 8;
let loading = AHEAD;
const room = () => ahead < (speed ? AHEAD : loading);
const page = self as unknown as { postMessage(answer: Answer, hand?: Transferable[]): void; onmessage: ((e: MessageEvent<Order>) => void) | null };
const free: ArrayBuffer[] = Array.from({ length: 3 }, () => new ArrayBuffer(STATE_BYTES));
let ahead = 0, more = false;
let module: Module | undefined, why = '', speed = 0, since = 0, timer = 0, pace = new Pace(0), state = new Uint8Array(0);

/** An address above 2 GB leaves the module as a negative number. */
const place = (at: number): number => at >>> 0;

function send(): void {
  const block = free.pop(); if (!block || !module) return;
  const at = place(module.state());
  // Growing memory moves it, and the view with it.
  if (state.buffer !== module.memory.buffer || state.byteOffset !== at) state = new Uint8Array(module.memory.buffer, at, STATE_BYTES);
  new Uint8Array(block).set(state); since = 0; page.postMessage(block, [block]);
}

/** Sends the pieces of the city that are new or changed, a few at a time. */
function pieces(): void {
  // What is left until the next frame of the simulation is free for it.
  const idle = speed ? pace.wait(performance.now()) : 0;
  for (const from = performance.now(); more && room() && performance.now() - from < Math.max(MAKING, idle);) {
    const at = place(module!.piece()); if (!at) { more = false; page.postMessage({ whole: true }); return; }
    const { buffer } = module!.memory, [kind, x, z, count, words] = new Int32Array(buffer, at, 5) as unknown as [number, number, number, number, number], own = new Uint32Array(buffer, place(words), count).slice();
    ahead++; page.postMessage({ kind: KINDS[kind]!, x, z, words: own }, [own.buffer]);
  }
}

function ask(question: string): string {
  if (!module) return '';
  const text = new TextEncoder().encode(question), room = place(module.room(text.length)); new Uint8Array(module.memory.buffer, room, text.length).set(text);
  const bytes = module.ask(room, text.length); return new TextDecoder().decode(new Uint8Array(module.memory.buffer, place(module.answer()), bytes));
}

function run(): void {
  clearTimeout(timer);
  const from = performance.now(); let now = from;
  while (speed && now - from < STRETCH && pace.due(now)) { module!.step(1); since++; more = true; now = performance.now(); }
  if (since >= EVERY) send();
  pieces();
  if (more && room()) resume();
  else if (speed) timer = setTimeout(guarded, pace.wait(performance.now())) as unknown as number;
}
// A chain of timers sleeps four milliseconds between batches even with a zero delay.
const { port1, port2 } = new MessageChannel();
let queued = false;
function resume(): void { if (!queued) { queued = true; port2.postMessage(0); } }
port1.onmessage = () => { queued = false; if (module && more && room()) guarded(); };
/** A fault of the simulation ends it, and the page is told in its words. */
function guarded(): void { try { run(); } catch (e) { speed = 0; module = undefined; page.postMessage(why || String(e)); } }

async function save(map: string, view: readonly number[]): Promise<void> {
  if (!module) return;
  why = ''; const bytes = module.save(); if (!bytes) throw new Error(why);
  const city = new Uint8Array(module.memory.buffer, place(module.saved()), bytes).slice().buffer, now = new DataView(module.memory.buffer, place(module.state()));
  await keep({ map, day: now.getUint32(16, true), residents: now.getUint32(20, true), at: Date.now(), view }, city);
}

/** Puts a file where the module reads it. */
const give = (made: Module, file: ArrayBuffer): number => { const room = place(made.room(file.byteLength)); new Uint8Array(made.memory.buffer, room, file.byteLength).set(new Uint8Array(file)); return room; };

async function check(save: string | ArrayBuffer): Promise<string> {
  const city = typeof save === 'string' ? await kept(save) : save; if (!city || !module) throw new Error('There is no such city.');
  return module.check(give(module, city), city.byteLength) ? '' : why;
}

/** The simulation's bytes once unpacked, about: a packed answer does not tell. */
const LONG = 27.5e6;
/** The same answer, telling the page how much of it is there. */
function told(answer: Response): Response {
  let bytes = 0, said = 0;
  const count = new TransformStream<Uint8Array, Uint8Array>({ transform(part, on) { bytes += part.byteLength; const share = Math.min(bytes / LONG, 1); if (share - said >= 0.01) page.postMessage({ arrived: said = share }); on.enqueue(part); } });
  return new Response(answer.body!.pipeThrough(count), { headers: { 'content-type': 'application/wasm' } });
}

async function load(from: From): Promise<void> {
  const own = 'map' in from ? await kept(from.map) : undefined, fresh = () => get('map' in from ? `worlds/${from.map}.tables` : `${from.folder}/city.tables`).then(a => a.arrayBuffer());
  const get = async (file: string) => { const answer = await fetch(`/sim/${file}`); if (!answer.ok) throw new Error(`The city's file ${file} did not load (${answer.status}).`); return answer; };
  const [{ instance }, save, packs] = await Promise.all([
    WebAssembly.instantiateStreaming(get('metrum.wasm').then(told), { page: { say: (text: number, bytes: number) => { why = new TextDecoder().decode(new Uint8Array(made.memory.buffer, place(text), bytes)); } } }),
    own ?? fresh(), get('packs.json').then(a => a.arrayBuffer())]);
  const made = instance.exports as unknown as Module;
  let city = save;
  if (own && !made.check(give(made, own), own.byteLength)) { page.postMessage({ refused: why }); city = await fresh(); }
  if (!made.load(give(made, city), city.byteLength, give(made, packs), packs.byteLength)) throw new Error(why);
  module = made; made.speed(speed); more = true; send(); pace = new Pace(performance.now()); guarded();
}

page.onmessage = ({ data }) => {
  if ('block' in data) { free.push(data.block); module?.look(...data.eye); }
  else if ('took' in data) { ahead--; module?.look(...data.took); if (module && more && room()) resume(); }
  else if ('ask' in data) { page.postMessage({ answer: ask(data.ask) }); if (data.order && module) { more = true; send(); guarded(); } }
  else if ('save' in data) save(data.save, data.view).then(() => page.postMessage({ saved: '' }), (e: unknown) => page.postMessage({ saved: e instanceof Error ? e.message : String(e) }));
  else if ('check' in data) check(data.check).then(checked => page.postMessage({ checked }), (e: unknown) => page.postMessage({ checked: String(e) }));
  else if ('load' in data) { loading = data.ahead; load(data.load).catch((e: unknown) => page.postMessage(why || (e instanceof Error ? e.message : String(e)))); }
  else { const stood = !speed; speed = data.speed; module?.speed(speed); if (module && stood && speed) { pace = new Pace(performance.now()); guarded(); } }
};
