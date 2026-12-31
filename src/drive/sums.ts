// SPDX-License-Identifier: GPL-3.0-or-later
/** The small sums that everything driven shares. */
export const clamp = (v: number, low: number, high: number) => (v < low ? low : v > high ? high : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const towards = (v: number, to: number, by: number) => (Math.abs(to - v) <= by ? to : v + Math.sign(to - v) * by);
/** An angle from -PI to PI. */
export const wrap = (a: number) => a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));
/** The turn from one angle to another, the short way. */
export const turned = (from: number, to: number) => wrap(to - from);
export const lerpTurn = (from: number, to: number, t: number) => from + turned(from, to) * t;
/** The share made up in a time at a rate, the same at any frame rate. */
export const eased = (rate: number, seconds: number) => 1 - Math.exp(-rate * seconds);
