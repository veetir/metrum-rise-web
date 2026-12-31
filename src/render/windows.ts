// SPDX-License-Identifier: GPL-3.0-or-later
/** Which piece of the land each layer of the shadow map shows: sharp round what is looked at, coarser outward, a wide reach last. */
export type P3 = readonly [number, number, number];
import { HANDHELD } from '../ui/handheld.ts';
export const LAYERS = 4, PX = HANDHELD ? 1024 : 3072;
/** Half of what the last layer shows, and the least the first does, metres. */
export const ALL = 1460, LEAST = 48;
/** Metres the map reaches towards the sun and away from it. */
export const DEEP = 2000;
/** Room for what stands on the ground: metres above it, and more of them where the whole land's rise and fall is seen. */
const STANDS = 40, RISES = 70;
/** The land may slide this share of a window's half before it is drawn again. */
const SLIDE = 0.15;

const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Right and up as seen from the sun, which stands at `way`. */
export function facing(way: P3): { right: P3; up: P3 } {
  const long = Math.hypot(way[0], way[2]), right: P3 = [way[2] / long, 0, -way[0] / long];
  return { right, up: [way[1] * right[2], way[2] * right[0] - way[0] * right[2], -way[1] * right[0]] };
}

/** Where the eye rests, and how far off that is: on the ground ahead, never much farther than the eye is high. */
export function rests(eye: P3, look: P3, ground: (x: number, z: number) => number): { at: P3; far: number } {
  const high = Math.max(eye[1] - ground(eye[0], eye[2]), 0), far = Math.min(look[1] < 0 ? high / -look[1] : Infinity, Math.max(high * 1.2, 35));
  const x = eye[0] + look[0] * far, z = eye[2] + look[2] * far, y = ground(x, z);
  return { at: [x, y, z], far: Math.hypot(x - eye[0], y - eye[1], z - eye[2]) };
}

/** Half the width of each layer for something seen from `far`. It stays what it was for small changes. */
export function halves(far: number, before?: readonly number[]): readonly number[] {
  const want = Math.min(Math.max(far * 0.8, LEAST), ALL / 3), had = before?.[0];
  if (before && had && want < had * 1.3 && want > had / 1.3) return before;
  const step = (ALL / want) ** (1 / (LAYERS - 1));
  return Array.from({ length: LAYERS }, (_, i) => want * step ** i);
}

/** A layer's piece in metres, as the sun sees it. */
export interface Window { readonly x: number; readonly y: number; readonly wide: number; readonly tall: number }
/** The window round `at`. It moves by whole dots only, so that still shadows keep still. */
export function windowAt(at: P3, half: number, way: P3): Window {
  const { right, up } = facing(way), flat = Math.sqrt(1 - way[1] * way[1]), whole = half >= ALL;
  // A low sun sees the land edge-on.
  const wide = half, tall = half * way[1] + (whole ? RISES : STANDS) * flat, x = dot(at, right), y = dot(at, up) + (whole ? 0 : STANDS / 3 * flat), dx = 2 * wide / PX, dy = 2 * tall / PX;
  return { x: Math.round(x / dx) * dx, y: Math.round(y / dy) * dy, wide, tall };
}
/** Whether what is looked at has slid too far from where the window was drawn for. */
export const slid = (at: P3, drawn: P3, half: number): boolean => Math.hypot(at[0] - drawn[0], at[1] - drawn[1], at[2] - drawn[2]) > half * SLIDE;
/** Tells what may throw a shadow into a window: a ball at x, y, z of radius r. */
export function throws(w: Window, way: P3): (x: number, y: number, z: number, r: number) => boolean {
  const { right, up } = facing(way);
  return (x, y, z, r) => Math.abs(x * right[0] + z * right[2] - w.x) < w.wide + r && Math.abs(x * up[0] + y * up[1] + z * up[2] - w.y) < w.tall + r;
}

/** Room round a vehicle for doors that swing out, metres. */
export const ROOM = 1.1;
/** Half the patch's sides and its middle, on the ground in the vehicle's own directions: under all of it, and as far as its shadow falls. `sun` is the way to the sun there. */
export function covers(wide: number, high: number, long: number, sun: { x: number; y: number; z: number }): { x: number; z: number; w: number; l: number } {
  const x = -sun.x / sun.y * (high + 0.3) / 2, z = -sun.z / sun.y * (high + 0.3) / 2;
  return { x, z, w: wide / 2 + ROOM + Math.abs(x), l: long / 2 + ROOM + Math.abs(z) };
}
