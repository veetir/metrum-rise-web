// SPDX-License-Identifier: GPL-3.0-or-later
/** What there is to hear of a place. Knows nothing of playing it. */
import { NUMBERS, squareAt, TREES, type Stands } from '../world/plants.ts';

export const smooth = (a: number, b: number, v: number) => { const t = Math.min(Math.max((v - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
/** 1 up to `a` metres and 0 from `b`, evenly in the distance's logarithm. */
const fades = (a: number, b: number, far: number) => 1 - smooth(Math.log(a), Math.log(b), Math.log(Math.max(far, 0.001)));
/** Trees in a square of 32 m that make it forest, and the square metres of ground that a building fills. */
const FOREST = 8, REACH = 35, FILLS = 2500;
export const PLACES = ['ambience.forest.birds', 'ambience.trees.near', 'ambience.open.near', 'ambience.water.near', 'ambience.shore.near', 'ambience.city.near'] as const;
export type Levels = Record<typeof PLACES[number], number> & { /** The share of the ground that is forest. */ woods: number };

/** What rain is heard by: its loops, and the single drops close by with how many a second each brings at a full level (`rain_sounds.gd`). */
const RAIN = 'weather.rain.', BEDS = ['far', 'ground', 'leaves', 'roof'].map(n => RAIN + n), DROPS = [['ground_drop', 4.5], ['leaves_drop', 2.25], ['roof_drop', 5]] as const;
export type Shelter = 'open' | 'car' | 'under' | 'high';
interface Player { hold(id: string, level: number, pitch?: number, ease?: number): void; play(id: string, level?: number): void }
/** Where the ear is, `up` metres over the ground. */
export const shelter = (up: number, inCar: boolean): Shelter => up < -1 ? 'under' : up > 160 ? 'high' : inCar ? 'car' : 'open';
/** How loud the four loops are in a downpour, under this share of trees. */
export const rainAt = (where: Shelter, trees: number, to = [0, 0, 0, 0]): number[] => {
  to[0] = where === 'open' ? 0.92 - 0.32 * trees : where === 'car' ? 0.48 - 0.18 * trees : where === 'under' ? 0.16 : 0.035;
  to[1] = where === 'open' ? 1.15 - 0.92 * trees : 0; to[2] = where === 'open' ? 1.24 * trees : where === 'car' ? 0.38 * trees : 0; to[3] = where === 'car' ? 1.24 - 0.24 * trees : 0; return to;
};

export class RainHeard {
  private readonly levels = [0, 0, 0, 0]; private readonly to = [0, 0, 0, 0]; private wait = 0; private readonly player: Player;
  constructor(player: Player) { this.player = player; }
  /** `amount`: 0 dry, 1 a downpour. The last of a shower dies away slowly. */
  hear(seconds: number, amount: number, where: Shelter, trees: number, paused: boolean): void {
    const { levels, to, player } = this, blend = 1 - Math.exp(-(paused ? 14 : amount > 0 ? 6 : 2.1) * seconds); rainAt(where, trees, to);
    if (amount <= 0 && levels.every(l => l === 0)) return;
    for (let i = 0; i < 4; i++) { const goal = paused ? 0 : to[i]! * amount; levels[i]! += (goal - levels[i]!) * blend; if (levels[i]! < 0.002 && goal < 0.002) levels[i] = 0; player.hold(BEDS[i]!, levels[i]! ** 1.5, 1, 0.03); }
    const near = levels[1]! + levels[2]! + levels[3]!; if (paused || near < 0.01) { this.wait = 0; return; }
    let all = 0; for (let i = 0; i < 3; i++) all += DROPS[i]![1] * levels[i + 1]!;
    this.wait -= seconds * all; if (this.wait > 0) return;
    this.wait = 0.18 - 0.82 * Math.log(Math.max(Math.random(), 1e-4)); let pick = Math.random() * all, i = 0; while (i < 2 && (pick -= DROPS[i]![1] * levels[i + 1]!) > 0) i++;
    player.play(RAIN + DROPS[i]![0], Math.min(1, near ** 0.32) * (0.44 + Math.random() * 0.56));
  }
}

/** How loud each layer is round `x`, `z`, for an eye `far` metres off and a sun `high` degrees up. */
export function around(x: number, z: number, far: number, high: number, rain: number, stands: Stands, houses: readonly { x: number; z: number }[], wet: (x: number, z: number) => boolean): Levels {
  const half = Math.min(Math.max(far * 0.75, 100), 512), step = half / 4;
  let woods = 0, water = 0;
  for (let i = -4; i < 4; i++) for (let j = -4; j < 4; j++) {
    const px = x + (i + 0.5) * step, pz = z + (j + 0.5) * step;
    if (wet(px, pz)) { water++; continue; }
    const s = stands.get(squareAt(px, pz));
    let n = 0; if (s) for (let k = 0; k < s.length; k += NUMBERS) if ((s[k + 5]! & 63) < TREES.length) n++;
    woods += Math.min(n / FOREST, 1);
  }
  woods /= 64; water /= 64;
  let shore = Infinity;
  for (let k = 0; k < 24; k++) for (let r = 0; r < REACH + far * 0.6 && r < shore; r += 4) if (wet(x + Math.cos(k * Math.PI / 12) * r, z + Math.sin(k * Math.PI / 12) * r)) shore = r;
  const near = fades(100, 1500, far), lake = smooth(0.55, 0.95, water);
  let built = 0; for (const h of houses) if (Math.abs(h.x - x) <= half && Math.abs(h.z - z) <= half) built++;
  built = Math.min(built * FILLS / (4 * half * half), 1);
  return {
    woods,
    'ambience.forest.birds': Math.sqrt(woods) * near * smooth(-4, 3, high) * (1 - Math.min(rain * 2, 1)),
    'ambience.trees.near': Math.sqrt(Math.min(woods / 0.25, 1)) * near,
    'ambience.open.near': Math.max(1 - woods - water - built, 0) * near,
    'ambience.water.near': lake * near,
    'ambience.shore.near': shore === Infinity ? 0 : (1 - Math.min(shore / (REACH + far * 0.6), 1)) ** 2 * (1 - lake) * near,
    'ambience.city.near': Math.sqrt(built) * near,
  };
}
