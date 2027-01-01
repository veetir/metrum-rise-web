// SPDX-License-Identifier: GPL-3.0-or-later
import { smoothstep as ease } from '../drive/sums.ts';

// Reproduce the shader's float rounding before taking digits past those used for clothes.
const fract = (x: number) => x - Math.floor(x);
export function opening(look: number, rain: number): number {
  const digits = Math.fround(look * 1512);
  if (rain <= 0 || fract(digits) > 0.72) return 0;
  const from = 0.02 + 0.14 * fract(Math.fround(digits * 5));
  return ease(from, from + 0.03, rain);
}

export const clothOf = (look: number) => Math.floor(fract(Math.fround(Math.fround(look * 1512) * 40)) * 10);
