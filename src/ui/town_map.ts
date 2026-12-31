// SPDX-License-Identifier: GPL-3.0-or-later
/** The town as a teletext weather map: 16 by 16 squares of land, water and houses. */
export const SIDE = 16;
/** Land, water, houses and the thick of the town. */
export const INKS = ['#00ff00', '#0000ff', '#ffff00', '#ff0000'] as const;
/** Metres across: at least, at most, and how much room is left round the houses. */
const LEAST = 800, MOST = 6400, ROOM = 1.5;
/** Metres across while no house stands: the first of these with this many squares of water, or the one with the most. */
const EMPTY = [2400, 1600, 1200, LEAST, 4000, MOST], LAKE = 24;
/** Of the houses, those that set the frame; one far off does not shrink the town. */
const MOSTLY = 0.9;
/** Of the squares with houses, those that are the thick of the town, each with at least so many houses. */
const THICK = 0.1, MANY = 3;

export interface Spot { readonly x: number; readonly z: number }
/** A number of `INKS` for each square, north first; round `start` while no house stands. */
export function townMap(houses: readonly Spot[], start: Spot, wet: (x: number, z: number) => boolean): Uint8Array {
  const middle = (of: (s: Spot) => number) => { const all = houses.map(of).sort((a, b) => a - b); return all[all.length >> 1]; };
  const mx = middle(s => s.x) ?? start.x, mz = middle(s => s.z) ?? start.z, away = houses.map(s => Math.max(Math.abs(s.x - mx), Math.abs(s.z - mz))).sort((a, b) => a - b);
  const far = away.length ? [Math.min(Math.max(away[Math.floor((away.length - 1) * MOSTLY)]! * 2 * ROOM, LEAST), MOST)] : EMPTY;
  let squares = new Uint8Array(0), step = 0, west = 0, north = 0, most = -1;
  for (const across of far) {
    const seen = new Uint8Array(SIDE * SIDE), wide = across / SIDE, left = mx - across / 2, top = mz - across / 2; let lakes = 0;
    for (let k = 0; k < seen.length; k++) {
      let under = 0; for (const a of [0.2, 0.5, 0.8]) for (const b of [0.2, 0.5, 0.8]) if (wet(left + (k % SIDE + a) * wide, top + (Math.floor(k / SIDE) + b) * wide)) under++;
      seen[k] = under > 4 ? 1 : 0; lakes += seen[k]!;
    }
    if (lakes > most) { most = lakes; squares = seen; step = wide; west = left; north = top; }
    if (lakes >= LAKE) break;
  }
  const many = new Uint32Array(SIDE * SIDE), middling = (k: number) => Math.hypot(k % SIDE - SIDE / 2 + 0.5, Math.floor(k / SIDE) - SIDE / 2 + 0.5);
  for (const { x, z } of houses) { const i = Math.floor((x - west) / step), j = Math.floor((z - north) / step); if (i >= 0 && j >= 0 && i < SIDE && j < SIDE) many[j * SIDE + i]!++; }
  const lived = [...many.keys()].filter(k => many[k]).sort((a, b) => many[b]! - many[a]! || middling(a) - middling(b)), thick = Math.ceil(lived.length * THICK);
  lived.forEach((k, at) => { squares[k] = at < thick && many[k]! >= MANY ? 3 : 2; });
  return squares;
}

/** Pixels of the tab's picture for each square. */
const DOTS = 2;
/** Milliseconds between two pictures of a town that grows: one costs a few. */
const REST = 30000;
/** The browser's tab: the game's own sign, or the town that is played. */
export class Tab {
  private readonly link = document.querySelector<HTMLLinkElement>('link[rel=icon]')!;
  private readonly sign = this.link.href; private readonly title = document.title;
  private drawn: readonly Spot[] | undefined; private town = ''; private at = 0;
  /** Shows the game's sign. */
  rest(): void { this.link.href = this.sign; document.title = this.title; this.drawn = undefined; this.town = ''; }
  /** Shows the town; `houses` is another list whenever they have changed. */
  show(name: string, houses: readonly Spot[], start: Spot, wet: (x: number, z: number) => boolean): void {
    const now = performance.now(); if (houses === this.drawn || this.drawn && now - this.at < REST) return; this.drawn = houses; this.at = now;
    const squares = townMap(houses, start, wet), town = squares.join(''); if (town === this.town) return; this.town = town;
    const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!; canvas.width = canvas.height = SIDE * DOTS;
    squares.forEach((ink, k) => { pen.fillStyle = INKS[ink]!; pen.fillRect(k % SIDE * DOTS, Math.floor(k / SIDE) * DOTS, DOTS, DOTS); });
    this.link.href = canvas.toDataURL(); document.title = `${name} - ${this.title}`;
  }
}
