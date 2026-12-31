// SPDX-License-Identifier: GPL-3.0-or-later
/** What the helicopter is heard doing: its rotor, the air it flies through, what its wind beats below, and branches it cuts. */
import type { City, Ground } from './city.ts';
import { Loops, type Speaker } from './ears.ts';
import { AHEAD, WIND, type Helicopter } from './helicopter.ts';
import { clamp, eased, lerp, smoothstep } from './sums.ts';

const LOOPS = ['heli_rotor', 'heli_low', 'heli_rush', 'heli_cruise', 'heli_grass', 'heli_water', 'heli_ground', 'heli_trees'];
/** The ground is asked for on this ring, one point at a time. */
const WAYS = 8, RING = 6, LOOK = 0.12, FULL = 3, LOW = 14, CRUISE = 0.35, TREES_NEAR = 13, TREES = 4;
const GRASS = new Set<Ground>(['meadow', 'mesic_forest', 'herb_rich_forest', 'dry_heath_forest', 'rocky_forest', 'spruce_mire', 'pine_mire', 'open_mire', 'verge', 'yard']);
/** Each recording plus a short gap, and how long branches must be let go of; the blow for each, m/s. */
const CUT_RESTS = [0.46, 0.71, 0.96, 1.26], LET_GO = 0.32, CUTS = [3, 7, 13], CUT_FULL = 14;
/** The eye's usual distance from it, m, the nearest share of that which counts, and the fall: 16 dB for ten times as far. */
const USUAL = 17, NEAREST = 0.75, FALL = 0.8, UNDER_ROTOR = 0.04;

export class AirEars extends Loops {
  /** What is left of the birds, the water and the town under the rotor. */ hush = 1;
  private readonly city: City; private readonly ring = new Uint8Array(WAYS); private way = 0; private wait = 0; private trees = 0; private known = false; private rest = 0; private near = 1;
  constructor(speaker: Speaker, city: City) { super(speaker); this.city = city; }
  prepare(): void { this.ask([...LOOPS, 'cut_0', 'cut_1', 'cut_2', 'cut_3']); }
  override end(): void { super.end(); this.hush = 1; this.known = false; }

  cut(into: number): void {
    const touching = this.rest > 0; this.rest = Math.max(this.rest, LET_GO); if (touching) return;
    const size = CUTS.filter(c => into >= c).length; this.rest = CUT_RESTS[size]!; this.play(`cut_${size}`, clamp(into / CUT_FULL, 0.36, 1));
  }
  /** `away`: metres from the eye. */
  follow(seconds: number, h: Helicopter, away: number): void {
    this.rest = Math.max(this.rest - seconds, 0); this.near = lerp(this.near, Math.max(away / USUAL, NEAREST) ** -FALL, eased(8, seconds)); const { near, ring } = this, power = h.rotor * h.rotor * lerp(0.6, 1, h.load), fast = clamp(Math.hypot(h.vx, h.vy, h.vz) / AHEAD, 0, 1);
    this.hush = 1 - Math.min(power * 1.7, 1) * (1 - UNDER_ROTOR) * Math.min(near, 1);
    this.hold('heli_rotor', power * near, h.rotor); this.hold('heli_low', power * near * (1 - smoothstep(FULL, LOW, h.over)), h.rotor); this.hold('heli_rush', fast ** 1.6 * near, 0.85 + 0.2 * fast); this.hold('heli_cruise', power * near * smoothstep(CRUISE, 1, fast), h.rotor);
    if (h.blows <= 0) { this.known = false; this.trees = 0; ring.fill(0); } else this.look(seconds, h);
    const low = this.known ? h.blows * near * (1 - smoothstep(FULL, WIND, h.over)) : 0, pitch = 0.85 + 0.15 * h.load; let grass = 0, water = 0; for (const kind of ring) if (kind === 1) grass++; else if (kind === 2) water++;
    this.hold('heli_grass', Math.sqrt(grass / WAYS) * low, pitch); this.hold('heli_water', Math.sqrt(water / WAYS) * low, pitch); this.hold('heli_ground', Math.sqrt((WAYS - grass - water) / WAYS) * low, pitch); this.hold('heli_trees', h.blows * near * Math.sqrt(this.trees), pitch);
  }
  private look(seconds: number, h: Helicopter): void {
    this.wait -= seconds; if (this.known && this.wait > 0) return;
    this.wait = LOOK; const a = Math.PI * 2 * this.way / WAYS, kind = this.beaten(h.x + Math.cos(a) * RING, h.z + Math.sin(a) * RING, h.y); if (this.known) this.ring[this.way] = kind; else this.ring.fill(kind);
    this.known = true; this.way = (this.way + 1) % WAYS; let crowns = 0; for (const t of this.city.crowns(h.x, h.z, TREES_NEAR)) crowns += 1 - smoothstep(FULL, WIND, h.y - t.y - t.tall); this.trees = clamp(crowns / TREES, 0, 1);
  }
  /** Long grass 1, open water 2, anything bare or built on 0. */
  private beaten(x: number, z: number, y: number): number { const { city } = this; return city.water(x, z) > city.height(x, z, y + 1) ? 2 : GRASS.has(city.ground(x, z, y + 1)) ? 1 : 0; }
}
