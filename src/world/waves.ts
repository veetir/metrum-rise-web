// SPDX-License-Identifier: GPL-3.0-or-later
/** The lake's long waves: one list for the hull and for the drawn water. */
export const WAVES = [
  // direction x, z, length m, height m
  [0.91, 0.42, 9.5, 0.040], [0.64, 0.77, 6.3, 0.026], [0.99, -0.10, 4.4, 0.016], [0.35, 0.94, 3.1, 0.009],
].map(([x, z, length, height]) => {
  const k = (2 * Math.PI) / length!;
  return { x: x! * k, z: z! * k, speed: Math.sqrt(9.81 * k), height: height! };
});

/** Height of the waves over still water, metres. */
export function waveHeight(x: number, z: number, time: number): number {
  let y = 0;
  for (const w of WAVES) y += w.height * Math.sin(w.x * x + w.z * z - w.speed * time);
  return y;
}
