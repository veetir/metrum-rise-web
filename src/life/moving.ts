// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The border between what moves in the city and its drawing. The simulation gives positions, the drawing draws
 * them. It hands over flat arrays, one entry for each car or person, for its last two steps, and the drawing
 * blends between them. The drawing learns nothing of trips, homes or reasons, and the simulation nothing of
 * models or cameras, so the game's own simulation can take this mover's place from a worker by filling the same
 * arrays. Places are metres in the world, turns are radians, speeds metres a second of the city.
 */
export interface Step {
  /** How many entries count. */ count: number;
  /** Below `MOST`, and the same in every step for as long as one is there; then free for another. */ readonly id: Uint16Array;
  /** Car model or figure plus ride bucket. */ readonly kind: Uint8Array;
  /** x, y, z on the ground: the middle of a car, or between the feet. */ readonly place: Float32Array;
  /** 0 looks along +z and grows towards +x. */ readonly heading: Float32Array;
  readonly speed: Float32Array; /** Front wheel angle or a walker's look. */ readonly steer: Float32Array;
  /** Car flags or phase in 256ths. */ readonly flags: Uint8Array;
  /** Which of its model's colours a car has; 255 leaves that to the drawing. For people, the standing part of the phase. */ readonly paint: Uint8Array;
}
/** The step before and the newest. Who is only in one of them has just gone or come. */
export interface Pair { before: Step; now: Step }
/** What a frame shows. `share`: 0 shows the step before, 1 the newest. */
export interface Moving { readonly cars: Pair; readonly people: Pair; share: number }

export const MOST = 4096;
/** Numbers of a parked car: x, y, z, turn, how far its nose is up, make and paint. */
export const PARKED = 7;
export const FLAG = { brake: 1, left: 2, right: 4, beacon: 8 } as const;
const step = (): Step => ({ count: 0, id: new Uint16Array(MOST), kind: new Uint8Array(MOST), place: new Float32Array(MOST * 3), heading: new Float32Array(MOST), speed: new Float32Array(MOST), steer: new Float32Array(MOST), flags: new Uint8Array(MOST), paint: new Uint8Array(MOST).fill(255) });
export const pair = (): Pair => ({ before: step(), now: step() });
/** Makes the newest the one before, and gives the other to be filled. */
export function turnOver(p: Pair): Step { const s = p.before; p.before = p.now; p.now = s; s.count = 0; return s; }
