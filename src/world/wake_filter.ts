// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * |k| of a wave on a grid, as the game's water_wake_waves.glsl has it: three passes along x and then along y, each given from its middle
 * outward, with a sign, and a share of the middle cell itself. For cells of half a metre.
 */
export const TAPS = [[-1.985550, 0.105511, -0.005320], [0.184205, 0.572615, 0.001771], [0.042093, -0.007077, -0.135736], [-0.009346, 0.038758, -0.042440], [0.009421, -0.002245, -0.032332], [-0.003746, 0.009892, -0.012790], [0.003381, -0.001561, -0.010768], [-0.001637, 0.003565, -0.004254], [0.001270, -0.000780, -0.003604]];
export const SIGNS = [1, -1, -1] as const, MIDDLE = -0.344342;

/** What the filter makes of a wave with these radians a cell along x and y. */
export function response(x: number, y: number): number {
  let sum = MIDDLE;
  for (let pass = 0; pass < 3; pass++) {
    const along = (k: number) => TAPS.reduce((a, t, i) => a + t[pass]! * (i ? 2 * Math.cos(k * i) : 1), 0);
    sum += SIGNS[pass]! * along(x) * along(y);
  }
  return sum;
}
