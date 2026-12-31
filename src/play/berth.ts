// SPDX-License-Identifier: GPL-3.0-or-later
/** Where a jet ski is put on the water. */
export interface Berth { x: number; z: number; heading: number }
/** The depth that floats it, metres; the open water wanted around it, past where reeds end, or else just room; how far it is looked for, and in what steps. */
const DEEP = 0.8, ROOMS = [32, 3], FAR = 400, STEP = 8, SIDES = 8;

/** The nearest water that floats it, facing out from there, or the way one looks where that is right here. */
export function waterBy(depth: (x: number, z: number) => number, x: number, z: number, yaw: number): Berth | undefined {
  const floats = (a: number, b: number, room: number) => { for (let i = 0; i < SIDES; i++) { const t = Math.PI * 2 * i / SIDES; if (!(depth(a + Math.cos(t) * room, b + Math.sin(t) * room) > DEEP)) return false; } return depth(a, b) > DEEP; };
  for (const room of ROOMS) for (let away = 0; away <= FAR; away += STEP) for (let i = 0, ways = Math.max(Math.round(away * Math.PI * 2 / STEP), 1); i < ways; i++) {
    const turn = Math.PI * 2 * i / ways, dx = Math.cos(turn) * away, dz = Math.sin(turn) * away; if (floats(x + dx, z + dz, room)) return { x: x + dx, z: z + dz, heading: away ? Math.atan2(-dx, -dz) : yaw };
  }
  return undefined;
}
