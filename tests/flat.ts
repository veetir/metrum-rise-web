// SPDX-License-Identifier: GPL-3.0-or-later
import type { City, Near, Solid } from '../src/drive/city.ts';
import type { Yard } from '../src/drive/yard_bins.ts';
export const NO_BINS: Yard = { at: () => [], find: () => undefined, push: () => false, clear: () => {}, hold: () => {}, empty: () => {}, open: () => {} };
/** Level ground with whatever a test puts on it: walls as x, z, x, z, things and cars. */
export const flat = (m: { walls?: number[][]; solids?: Solid[]; cars?: Near[]; bins?: Yard } = {}): City => ({
  half: 2000, ready: () => {}, height: () => 0, ground: () => 'road', trees: () => 0, water: () => -Infinity, walls: () => new Float32Array((m.walls ?? []).flatMap(w => [...w, 0])), solids: () => m.solids ?? [], clear: () => 1, bins: m.bins ?? NO_BINS, cars: () => m.cars ?? [],
}) as unknown as City;
export const parked = (x: number, z: number, wide = 2, long = 4, speed = 0): Near => ({ id: 1, made: 'metal', x, z, y: 0, reach: Math.hypot(wide, long) / 2, points: new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1].map((v, i) => (i % 2 ? z + v * long / 2 : x + v * wide / 2))), tall: 0, heading: 0, vx: 0, vz: speed, long, wide, high: 1.5 });
