// SPDX-License-Identifier: GPL-3.0-or-later
/** What the driven car is heard doing: loops mixed by its revs, its tyres and its ground, and single sounds for what happens to it. */
import type { DrivenCar } from './car.ts';
import type { City, Ground } from './city.ts';
import type { EScooter } from './e_scooter.ts';
import { clamp, lerp, smoothstep } from './sums.ts';
import type { Tools } from './tools.ts';

/** The part of the player of sounds that is used here. */
export interface Speaker { hold(id: string, level: number, pitch?: number, ease?: number): void; play(id: string, level?: number, side?: number, seconds?: number, db?: number): void; prepare(ids: readonly string[]): void }

const REVS = { car: [950, 2000, 3300, 4900, 6800], truck: [600, 1050, 1600, 2300] } as const, TYRES = [['tyres_slow', 10], ['tyres_mid', 22], ['tyres_fast', 42]] as const;
const ROLLS = ['dirt', 'grass', 'forest', 'rock', 'sand', 'mire'] as const;
type Bed = (typeof ROLLS)[number] | 'gravel' | 'paved';
const BEDS: Readonly<Partial<Record<Ground, Bed>>> = {
  road: 'paved', gravel: 'gravel', meadow: 'grass', mesic_forest: 'forest', herb_rich_forest: 'forest', dry_heath_forest: 'forest', rocky_forest: 'rock', beach: 'sand', lakeshore: 'sand', spruce_mire: 'mire', pine_mire: 'mire', open_mire: 'mire',
};
const OTHERS = ['screech', 'brake_skid', 'scrub', 'gravel_roll', 'gravel_slide', 'soft_slide', 'sand_slide', 'water_drive', 'wind', 'scrape', 'wind_rush', 'trees_pass', 'body_rattle', 'body_scrape_soft', 'body_scrape_hard'] as const;
/** What the special vehicles sound like; how long the siren turns fast after the horn, and what is left of it under that. */
const WORK = ['air_horn', 'siren', 'siren_fast', 'sweeper_fan', 'sweeper_brush'] as const, SIREN_FAST = 2.5, UNDER_HORN = 0.45, /** The least pitch of the scooter's motor. */ SLOWEST = 0.12;
/** How fast a loop reaches its level, as the time of the glide in seconds; and the share of the woods' trees that is a forest. */
const GLIDE = 1 / 14, FOREST = 40, STONES = 1.6, WADE = [0.03, 0.22] as const, CRASH = 7, KNOCK = 2.5, FENCE_REST = 0.5, LOUD = 16;
const name = (id: string) => `world.drive.${id}`;
const LONG: Record<string, string> = {};

/** Loops that sound while something is driven or flown. */
export class Loops {
  private readonly speaker: Speaker; private readonly held = new Map<string, { level: number; pitch: number }>();
  constructor(speaker: Speaker) { this.speaker = speaker; }
  end(): void { for (const [id, { pitch }] of this.held) this.hold(id, 0, pitch); }
  protected ask(ids: readonly string[]): void { this.speaker.prepare(ids.map(name)); }
  protected play(id: string, level: number): void { this.speaker.play(name(id), level); }
  /** Passes on only what changed enough to be heard. */
  protected hold(id: string, level: number, pitch: number, least = 0.4): void {
    level = clamp(level, 0, 1); pitch = clamp(pitch, least, 2.2);
    let h = this.held.get(id); if (!h) { if (level < 0.01) return; this.held.set(id, h = { level: 0, pitch: 0 }); }
    if (Math.abs(h.level - level) < 0.004 && (level > 0 || h.level === 0) && (Math.abs(h.pitch - pitch) < 0.003 || level === 0)) return;
    h.level = level; h.pitch = pitch; this.speaker.hold(LONG[id] ??= name(id), level, pitch, GLIDE);
  }
  /** What is hit is heard by what it is made of, in `levels` strengths. */
  protected struck(made: string, by: number, levels: number): void { const level = by <= KNOCK ? 1 : by <= CRASH ? 2 : 3; this.play(`${made}_${Math.min(level, levels)}`, clamp(by / [KNOCK, CRASH, LOUD][level - 1]!, 0.5, 1)); }
}

export class Ears extends Loops {
  /** How fast a car wash's brushes turn around the car, 0 to 1. */ washing = 0; private readonly city: City; private bed: Bed = 'paved'; private deep = 0; private scraped = 0; private fence = 0; private changes = 0; private looked = 0; private fast = 0;
  constructor(speaker: Speaker, city: City) { super(speaker); this.city = city; }

  /** Asks for the loops ahead of need. */
  begin(): void {
    this.ask([...Object.entries(REVS).flatMap(([kind, revs]) => revs.flatMap(r => [`${kind}_on.${r}`, `${kind}_off.${r}`])), ...TYRES.map(t => t[0]), ...ROLLS, ...OTHERS, 'car_horn', 'truck_horn', ...WORK]);
  }

  /** What happened to the car, and how hard, mostly in m/s. */
  hear(what: string, by: number): void {
    if (what === 'scrape') { this.scraped = clamp(by / 15, 0, 1); return; }
    if (what.startsWith('body_')) { this.play(what, by); return; }
    if (what === 'bank') this.play('ditch', clamp(by / CRASH, 0.15, 1));
    else if (what === 'kerb') this.play(by > 8 ? 'kerb_firm' : 'kerb_soft', clamp((by - 4) / 12 * 0.5 + 0.5, 0.15, 1));
    else if (by <= 0.8) return;
    else if (what === 'sign') this.struck('sign', by, 2);
    else if (what === 'bin') this.play('knock', clamp(by / CRASH, 0.5, 1));
    else if (what === 'hedge') this.play('hedge', clamp(by / 10, 0.25, 1));
    else if (what === 'fence') { if (this.fence <= 0) this.struck('fence', by, 2); this.fence = FENCE_REST; }
    else if (what === 'hit_metal' || what === 'hit_heavy') {
      if (by > CRASH) this.play(what === 'hit_heavy' ? 'crash_heavy' : 'crash', clamp(by / LOUD, 0.5, 1)); else if (by > KNOCK) this.play('knock', clamp(by / CRASH, 0.5, 1)); else this.play('bump', clamp(by / KNOCK, 0.4, 1));
    } else this.struck(what.slice(4), by, 3);
  }

  follow(seconds: number, car: DrivenCar, horn: boolean, tools: Tools): void {
    const { gears, frame } = car, pace = Math.abs(car.speed);
    this.fence -= seconds; this.looked -= seconds;
    if (this.looked <= 0) {
      this.looked = 0.12; this.bed = car.gravel ? 'gravel' : BEDS[car.ground] ?? 'dirt';
      const deep = Math.max(this.city.water(car.x, car.z) - car.y, 0); if (deep > WADE[0] && this.deep <= WADE[0] && pace > 1) this.play('water_in', clamp(pace / 10, 0.2, 1)); this.deep = deep;
    }
    if (gears.changes !== this.changes) { this.changes = gears.changes; this.play('shift', 1); }
    const kind = tools.brushes ? undefined : car.truck ? 'truck' : 'car', loud = lerp(0.55, 1, gears.rpm / gears.red), pull = gears.load * Math.PI / 2;
    for (const k of ['car', 'truck'] as const) { this.revs(k, 0, gears.rpm, k === kind ? loud * Math.sin(pull) : 0); this.revs(k, 1, gears.rpm, k === kind ? loud * Math.cos(pull) : 0); }
    this.work(seconds, pace, horn, tools);

    const { bed } = this, paved = bed === 'paved' ? 1 : 0, gravel = bed === 'gravel' ? 1 : 0, { skid } = car, across = Math.min(car.across, skid);
    const hard = smoothstep(0.75, 1, Math.abs(car.turning) / 1.9) * smoothstep(10, 20, pace), braking = car.braking ? smoothstep(3, 14, pace) : 0, launch = gears.gear === 1 && pace > 0.3 ? gears.load * (1 - smoothstep(1, 5, pace)) : 0;
    // Sideways the rubber howls; dragged straight on by the brakes it only grinds.
    this.hold('screech', across * paved, 0.86 + 0.2 * clamp(pace / 30, 0, 1)); this.hold('brake_skid', (skid - across) * paved, 0.86 + 0.2 * clamp(pace / 30, 0, 1));
    this.hold('scrub', Math.max(hard * 0.55, braking * 0.8, launch * 0.7) * (1 - skid * 0.6) * paved, 0.85 + pace / 90);
    const wet = smoothstep(WADE[0], WADE[1], this.deep), rough = (1 - paved) * clamp(pace / 14 + skid * 0.5, 0, 1) * (1 - wet), ploughed = skid * (1 - paved) * (1 - wet) * (1 - gravel);
    for (const r of ROLLS) this.hold(r, r === bed ? rough * lerp(1, 0.35, skid) : 0, 0.85 + pace / 80);
    this.hold('sand_slide', bed === 'sand' ? ploughed : 0, 0.85 + pace / 90); this.hold('soft_slide', bed === 'sand' ? 0 : ploughed, 0.85 + pace / 90); this.hold('water_drive', wet * clamp(pace / 5, 0, 1), 0.85 + pace / 40);
    this.hold('gravel_roll', gravel * clamp(pace / 16, 0, 1) ** 0.7, 0.8 + pace / 70); this.hold('gravel_slide', gravel * skid, 0.85 + pace / 90);
    for (let i = 0; i < TYRES.length; i++) {
      const [id, at] = TYRES[i]!, near = pace < at ? TYRES[i - 1]?.[1] : TYRES[i + 1]?.[1], share = near === undefined ? 1 : clamp((pace - near) / (at - near), 0, 1);
      this.hold(id, clamp((pace - 1) / 7, 0, 1) * Math.sin(share * Math.PI / 2) * paved, clamp(pace / at, 0.8, 1.25));
    }
    const fast = clamp((pace - 8) / 37, 0, 1);
    this.hold('wind', 0.045 * clamp(pace / 50, 0, 1) ** 1.6, 0.7 + pace / 80); this.hold('wind_rush', fast ** 1.3, 0.88 + pace / 220); this.hold('trees_pass', fast > 0 ? Math.sqrt(Math.min(this.city.trees(car.x, car.z) / FOREST, 1)) * fast : 0, 0.88 + pace / 220);
    this.hold('scrape', this.scraped, 0.8 + pace / 60); this.scraped = 0;
    const stone = paved || bed === 'rock'; this.hold('body_scrape_soft', stone ? 0 : frame.rub, 0.85 + pace / 60); this.hold('body_scrape_hard', stone ? frame.rub : 0, 0.85 + pace / 60);
    const shaken = (1 - paved) * clamp(pace / 16, 0, 1); this.hold('body_rattle', shaken * shaken, 0.9 + pace / 100);
    if (Math.random() < shaken * gravel * STONES * seconds) this.play('body_stones', 0.3 + Math.random() * 0.7);
    this.hold('car_horn', horn && !car.truck && !tools.siren ? 1 : 0, 1); this.hold('truck_horn', horn && car.truck ? 1 : 0, 1);
  }
  /** A sweeper's own motor and its brushes; a siren, which turns fast for a while with a blast of the horn. */
  private work(seconds: number, pace: number, horn: boolean, { brushes, siren, on, turning, sweeping }: Tools): void {
    const moving = clamp(pace / 11, 0, 1); this.hold('sweeper_fan', brushes ? 0.6 + 0.2 * moving + 0.2 * turning : 0, 0.94 + 0.12 * moving + 0.03 * turning); if (this.washing > 0) this.hold('sweeper_brush', 0.7 * this.washing, 0.8); else this.hold('sweeper_brush', sweeping ? turning * (0.8 + 0.2 * clamp(pace / 4, 0, 1)) : 0, 0.92 + 0.03 * pace);
    this.fast = siren && horn ? SIREN_FAST : Math.max(this.fast - seconds, 0); const level = siren && on ? (horn ? UNDER_HORN : 1) : 0; this.hold('air_horn', siren && horn ? 1 : 0, 1); this.hold('siren', this.fast > 0 ? 0 : level, 1); this.hold('siren_fast', this.fast > 0 ? level : 0, 1);
  }

  /** The two loops around the revs, at equal power. */
  private revs(kind: 'car' | 'truck', load: 0 | 1, rpm: number, level: number): void {
    const all = REVS[kind], n = all.length;
    for (let i = 0; i < n; i++) {
      const at = all[i]!, side = rpm <= at ? all[i - 1] : all[i + 1], share = side === undefined ? 1 : clamp((rpm - side) / (at - side), 0, 1);
      this.hold(NAMES[kind][load][i]!, level * Math.sin(share * Math.PI / 2), rpm / at);
    }
  }
}
/** The e-scooter: its motor both ways, its small wheels, and the air past the rider's ears. */
export class RideEars extends Loops {
  private sliding = false; private rang = false;
  prepare(): void { this.ask(['hub', 'regen', 'small_roll', 'scooter_wind', 'small_scrub', 'small_kerb', 'bell']); }
  kerb(high: number): void { this.play('small_kerb', clamp(high / 0.16, 0, 1)); }
  sign(by: number): void { if (by > 0.8) this.struck('sign', by, 2); }
  fell(): void { this.play('small_kerb', 1); this.play('small_scrub', 0.63); }
  follow({ speed, slide, down, airborne }: EScooter, pull: number, bell: boolean): void {
    // In the air the wheels are not heard rolling, and on its side it is silent.
    if (down || airborne) speed = 0; const pace = Math.abs(speed), moving = smoothstep(0.1, 2.4, pace), pitch = pace / (Math.PI * 2 * 0.135 * 8);
    this.hold('hub', moving * Math.max(pull, 0), pitch, SLOWEST); this.hold('regen', speed > 0 ? moving * Math.max(-pull, 0) : 0, pitch, SLOWEST); this.hold('small_roll', moving * Math.min(pace / 10, 1), 0.67 + pace * 0.047); this.hold('scooter_wind', clamp(pace / 7, 0, 1) ** 1.8, 0.9 + pace / 70);
    if (!this.sliding && Math.abs(slide) > 0.12 && pace > 1.2) { this.sliding = true; this.play('small_scrub', Math.min(pace / 7, 1)); } else if (Math.abs(slide) < 0.04) this.sliding = false;
    if (bell && !this.rang) this.play('bell', 1); this.rang = bell;
  }
}
const NAMES = Object.fromEntries(Object.entries(REVS).map(([kind, revs]) => [kind, ['on', 'off'].map(load => revs.map(r => `${kind}_${load}.${r}`))])) as Record<'car' | 'truck', [string[], string[]]>;
