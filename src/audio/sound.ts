// SPDX-License-Identifier: GPL-3.0-or-later
/** Plays the game's sounds by name. Browsers keep quiet until the first press; all is made while the city loads, for making it stops the picture for a quarter of a second. */
import { file } from '../files.ts';
interface Event { count: number; db: number; detune: number; loop: boolean; rest: number }
interface Loop { source: AudioBufferSourceNode; gain: GainNode }
interface Voice extends Loop { id: string; side: StereoPannerNode }
const strength = (db: number) => 10 ** (db / 20);

/** Wind never stops, and on small speakers it is all there is to hear: so many decibels quieter than the game has it. */
const WINDS: Record<string, number> = { 'ambience.open.near': 14, 'ambience.trees.near': 14, 'world.drive.wind': 10, 'world.drive.wind_rush': 10, 'world.drive.trees_pass': 10, 'world.drive.scooter_wind': 10, 'world.drive.heli_rush': 10 };

export class Sound {
  private readonly context = new AudioContext(); private readonly out = this.context.createGain(); private pressed = false; private table: Record<string, Event> = {};
  private readonly buffers = new Map<string, Promise<AudioBuffer>>(); private readonly loops = new Map<string, Loop | undefined>();
  private readonly ready = new Map<string, AudioBuffer>(); private readonly voices: (Voice | undefined)[] = [];
  private readonly last = new Map<string, { at: number; which: number }>();
  /** 0 to 1. */
  private level = 1;
  get on(): boolean { return this.level > 0; }
  private readonly failed: (why: unknown) => void;

  constructor(failed: (why: unknown) => void) {
    this.failed = failed;
    const wake = () => { this.pressed = true; this.follow(); };
    addEventListener('pointerdown', wake, { capture: true }); addEventListener('keydown', wake, { capture: true });
    document.addEventListener('visibilitychange', () => this.follow());
    const { context: c, out } = this, limit = c.createDynamicsCompressor();
    limit.threshold.value = -6; limit.ratio.value = 12; limit.attack.value = 0.003;
    out.connect(limit).connect(c.destination);
    fetch('/sounds/sounds.json').then(r => r.json()).then(async (table: Record<string, Event>) => {
      for (const id in WINDS) table[id]!.db -= WINDS[id]!;
      this.table = table;
      // The short ones are wanted at once when they are wanted; a long one waits for its place.
      await Promise.all(Object.entries(table).flatMap(([id, e]) => (e.loop ? [] : Array.from({ length: e.count }, (_, i) => this.load(id, i)))));
    }).catch(this.failed);
  }
  /** Sounds only after a press, in view and turned on. */
  private follow(): void {
    const { context: c } = this; void (this.pressed && this.on && !document.hidden ? c.resume() : c.suspend());
  }
  private load(id: string, i: number): Promise<AudioBuffer> {
    const name = `${id}.${i}`; let b = this.buffers.get(name);
    if (!b) { const path = `/sounds/${name}.ogg`; b = (this.table[id]!.loop ? fetch(path).then(r => { if (!r.ok) throw new Error(`Sound ${name} is missing`); return r.arrayBuffer(); }) : file(path)).then(a => this.context.decodeAudioData(a)); this.buffers.set(name, b); }
    return b;
  }
  set volume(level: number) { this.level = level; this.out.gain.setTargetAtTime(level, this.context.currentTime, 0.02); this.follow(); }

  /** Plays a sound once, from the left at `side` -1 to the right at 1; never the same recording twice in a row. */
  play(id: string, level = 1, side = 0, seconds?: number, db?: number): void {
    const e = this.table[id], c = this.context;
    if (!e || !this.pressed || !this.on || level <= 0) return;
    const before = this.last.get(id);
    if (before && c.currentTime - before.at < e.rest) return;
    const which = before && e.count > 1 ? (before.which + 1 + Math.floor(Math.random() * (e.count - 1))) % e.count : Math.floor(Math.random() * e.count);
    this.last.set(id, { at: c.currentTime, which });
    this.load(id, which).then(buffer => {
      const s = c.createBufferSource(), g = c.createGain(); s.buffer = buffer; s.detune.value = (Math.random() * 2 - 1) * e.detune * 100; g.gain.value = strength(db ?? e.db) * level;
      s.connect(g); if (side) { const p = c.createStereoPanner(); p.pan.value = side; g.connect(p).connect(this.out); } else g.connect(this.out); s.loop = !!seconds; s.start(); if (seconds) s.stop(c.currentTime + seconds);
    }).catch(this.failed);
  }
  /** Keeps a loop of its own for one of several that sound alike; at level 0 it is let go. Each starts somewhere else in the recording. */
  voice(slot: number, id: string, level: number, pitch: number, side: number): void {
    const e = this.table[id], c = this.context; let v = this.voices[slot];
    if (v && (v.id !== id || level <= 0)) { v.source.stop(); v.side.disconnect(); v = this.voices[slot] = undefined; }
    if (!e || level <= 0) return;
    if (v) { v.gain.gain.setTargetAtTime(level * strength(e.db), c.currentTime, 0.04); v.source.playbackRate.setTargetAtTime(pitch, c.currentTime, 0.05); v.side.pan.setTargetAtTime(side, c.currentTime, 0.05); return; }
    if (c.state !== 'running') return;
    const buffer = this.ready.get(id); if (!buffer) { this.load(id, 0).then(b => { this.ready.set(id, b); }).catch(this.failed); return; }
    const source = c.createBufferSource(), gain = c.createGain(), pan = c.createStereoPanner(); source.buffer = buffer; source.loop = true; source.playbackRate.value = pitch; gain.gain.value = 0; pan.pan.value = side;
    source.connect(gain).connect(pan).connect(this.out); source.start(0, Math.random() * buffer.duration); this.voices[slot] = { id, source, gain, side: pan };
  }
  /** Fetches loops ahead of need. */
  prepare(ids: readonly string[]): void { for (const id of ids) if (this.table[id]) this.load(id, 0).catch(this.failed); }
  /** Keeps a loop at this level and pitch, gliding there over about `ease` seconds. */
  hold(id: string, level: number, pitch = 1, ease = 0.1): void {
    const e = this.table[id], c = this.context;
    if (!e) return;
    const l = this.loops.get(id);
    if (l) { l.gain.gain.setTargetAtTime(level * strength(e.db), c.currentTime, ease); l.source.playbackRate.setTargetAtTime(pitch, c.currentTime, 0.05); return; }
    if (level < 0.01 || this.loops.has(id)) return;
    this.loops.set(id, undefined);
    this.load(id, 0).then(buffer => {
      const source = c.createBufferSource(), gain = c.createGain(); source.buffer = buffer; source.loop = true; gain.gain.value = 0;
      source.connect(gain).connect(this.out); source.start(); this.loops.set(id, { source, gain });
    }).catch(this.failed);
  }
}
