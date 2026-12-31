// SPDX-License-Identifier: GPL-3.0-or-later
/** Where fair-weather clouds stand and how high they rise: heaps of domes on one flat base, a few of them great and many small. */

/** Metres a side after which the clouds come again, and the height that is kept as 1. */
export const HEAPS_M = 24576, HEAPS_TOP = 2600;
export const HEAPS_PX = 1024;

/** Height of the cloud tops over their common base, as shares of HEAPS_TOP. */
export function heaps(seed = 11): Float32Array {
  const top = new Float32Array(HEAPS_PX * HEAPS_PX), px = HEAPS_M / HEAPS_PX;
  let s = seed; const random = () => (s = (s * 48271) % 2147483647) / 2147483647; for (let i = 0; i < 8; i++) random();
  const dome = (x: number, z: number, up: number, r: number) => {
    const n = Math.ceil(r / px), cx = Math.floor(x / px), cz = Math.floor(z / px);
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
      const dx = (cx + i + 0.5) * px - x, dz = (cz + j + 0.5) * px - z, d = r * r - dx * dx - dz * dz; if (d <= 0) continue;
      const at = ((cz + j) & (HEAPS_PX - 1)) * HEAPS_PX + ((cx + i) & (HEAPS_PX - 1)), h = Math.min((up + Math.sqrt(d)) / HEAPS_TOP, 1);
      if (h > top[at]!) top[at] = h;
    }
  };
  // They gather in loose streets, with open sky between.
  const groups = Array.from({ length: 34 }, () => [random() * HEAPS_M, random() * HEAPS_M] as const);
  for (let c = 0; c < 520; c++) {
    const wide = 225 * (1 / (1 - random() * 0.975)) ** 0.52, [gx, gz] = groups[c % groups.length]!, off = () => (random() + random() - 1) * 3600;
    const x = gx + off() * 1.5, z = gz + off(), long = 1 + random() * 0.8, turn = random() * Math.PI, tall = wide * (0.35 + 0.65 * random());
    const many = Math.round(12 + wide / 16);
    for (let k = 0; k < many; k++) {
      const a = random() * Math.PI * 2, d = Math.sqrt(random()), u = Math.cos(a) * d * long * wide, v = Math.sin(a) * d * wide, inner = 1 - d * d;
      dome(x + u * Math.cos(turn) - v * Math.sin(turn), z + u * Math.sin(turn) + v * Math.cos(turn), tall * inner * (0.2 + 0.8 * random()), wide * (0.1 + 0.3 * inner * random() + 0.12 * random()));
    }
  }
  // Its squares would show as lines on steep sides.
  const soft = new Float32Array(top.length);
  for (let pass = 0; pass < 4; pass++) { const [from, to, next] = pass % 2 ? [soft, top, HEAPS_PX] : [top, soft, 1], last = HEAPS_PX * HEAPS_PX - 1;
    for (let i = 0; i <= last; i++) { const row = next === 1 ? i & ~(HEAPS_PX - 1) : 0, a = next === 1 ? row | ((i + 1) & (HEAPS_PX - 1)) : (i + next) & last, b = next === 1 ? row | ((i - 1) & (HEAPS_PX - 1)) : (i - next) & last; to[i] = from[i]! * 0.5 + (from[a]! + from[b]!) * 0.25; } }
  return top;
}
