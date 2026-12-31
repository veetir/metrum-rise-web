// SPDX-License-Identifier: GPL-3.0-or-later
/** What light a time of day gives: the game's own day cycle (godot/scripts/core/day_cycle.gd),
 *  at latitude 62 and midsummer. Colours are linear light. North is -z, east +x. */
export type Rgb = [number, number, number];
/** Tables of the baked air, one entry a slice of sun height; `direct` one a degree. */
export interface Air { ambient: Rgb[]; horizon: Rgb[]; zenith: Rgb[]; direct: Rgb[] }

const RAD = Math.PI / 180, LAT = 62 * RAD, TILT = 23.44 * RAD, WARMTH = 0.055, HAZE = 0.75;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const rgb = (f: (c: 0 | 1 | 2) => number): Rgb => [f(0), f(1), f(2)];

export interface Light {
  /** Sun height in degrees, and the way to it. */
  height: number; sun: Rgb; slice: number;
  /** What the sun and the sky give a surface. */
  key: Rgb; fill: Rgb;
  /** The drawn sky: gain on the baked air, the blue of twilight, and the haze of a low sun. */
  gain: Rgb; twilight: Rgb; haze: number;
  disc: Rgb; discDeg: number; haloDeg: number; halo: number;
  cloudShade: Rgb; cloudLit: Rgb;
  exposure: number; dull: number;
  moon: Rgb; moonlight: number;
}

/** `hour` after noon turns the sky westward. */
const turned = (hour: number) => (hour - 12) * 15 * RAD;
export function sunAt(hour: number): Rgb {
  const h = turned(hour), up = Math.sin(LAT) * Math.sin(TILT) + Math.cos(LAT) * Math.cos(TILT) * Math.cos(h);
  return [-Math.cos(TILT) * Math.sin(h), up, -(Math.cos(LAT) * Math.sin(TILT) - Math.sin(LAT) * Math.cos(TILT) * Math.cos(h))];
}
/** A waxing moon, always eleven days old, on the sun's own path through the stars. */
function moonAt(hour: number): Rgb {
  const h = turned(hour), long = Math.PI / 2 + (Math.PI * 2 * 11) / 29.530589, x = Math.cos(long), y = Math.cos(TILT) * Math.sin(long), z = Math.sin(TILT) * Math.sin(long);
  // The sun has right ascension zero in the turning frame.
  const a = y, b = -x, c = Math.cos(h), s = Math.sin(h), east = -s * a + c * b, south = c * a + s * b;
  return [east, Math.cos(LAT) * south + Math.sin(LAT) * z, Math.sin(LAT) * south - Math.cos(LAT) * z];
}

const DULL_AT = [-16, -8, -4, -1.2, 0, 2.5, 6, 14], DULL = [0.65, 0.61, 0.5, 0.33, 0.21, 0.1, 0.02, 0], DISC = [0, 0, 0, 0.22, 0.55, 1.05, 1.25, 1.38];
function along(stops: readonly number[], values: readonly number[], x: number): number {
  let i = 0; while (i < stops.length - 2 && x > stops[i + 1]!) i++;
  return mix(values[i]!, values[i + 1]!, Math.min(Math.max((x - stops[i]!) / (stops[i + 1]! - stops[i]!), 0), 1));
}

export function lightAt(hour: number, air: Air): Light {
  const sun = sunAt(hour), height = Math.asin(sun[1]) / RAD, slice = Math.min(Math.max(height < 12 ? (height + 16) * 4 : height + 100, 0), 151.99);
  const read = (t: Rgb[], at: number, c: 0 | 1 | 2) => { const i = Math.min(Math.floor(at), t.length - 2); return mix(t[i]![c], t[i + 1]![c], at - i); };
  const civil = smooth(-13, -5, height) * (1 - smooth(-4, 4, height)), after = smooth(-3.5, 0.5, height) * (1 - smooth(2, 7, height)), low = smooth(-3.5, 0, height) * (1 - smooth(7, 15, height));
  const depth = (0.036 * HAZE * low) / Math.max(sun[1], 0.035), haze = 1 - Math.exp(-depth), day = smooth(-2, 8, height);
  const strength = 18 * (1 + 0.7 * (1 - smooth(-5, 16, height))) * (1 - 0.26 * smooth(13, 20, height) * (1 - smooth(20, 32, height))) * mix(0.95, 0.75, day);
  const golden = smooth(0, 9, height) * (1 - smooth(12, 26, height)), full: Rgb = [0.74 + 0.26 * civil, 1.02 + 0.18 * civil, 2.15], warm: Rgb = [0.39, 0.39, 0.48];
  const gain = rgb(c => mix(full[c], warm[c], golden) * strength), dusk: Rgb = [0.002 + 0.21 * civil, 0.004 + 0.38 * civil, 0.01 + 0.77 * civil];
  const spread: Rgb = [10.5, 7.1, 3.1], least: Rgb = [0.009, 0.013, 0.023], rakes: Rgb = [0.104, 0.073, 0.034], glow: Rgb = [0.058, 0.042, 0.037];
  const rake = smooth(0, 6, height) * (1 - smooth(10, 18, height)), diffuse = rgb(c => read(air.ambient, slice, c) * spread[c] + least[c] + dusk[c] * 0.165);
  const straight = rgb(c => read(air.direct, Math.max(height, 0), c) * (1 - c * WARMTH)), thin: Rgb = [0.4, 1, 1.6];
  const beam = rgb(c => straight[c] * Math.exp(-thin[c] * depth * (1 - 0.7 * after))), direct = rgb(c => straight[c] * Math.exp(-thin[c] * depth)), amber: Rgb = [1, 0.42, 0.14], disc: Rgb = [1, 0.62, 0.25];
  const tint = rgb(c => mix(beam[c] / Math.max(beam[0], 0.001), amber[c], 0.6 * after));
  const scale = (smooth(0, 2.5, height) * beam[0]) / 0.95, energy = scale * 1.56 * (1 + 0.45 * rake + 0.6 * after + 0.5 * (1 - smooth(0.5, 3.5, height))) * mix(1, 0.87, scale);
  const shade: Rgb = [0.2, 0.16, 0.21], under: Rgb = [0.55, 0.17, 0.075], cloudShade = rgb(c => mix(diffuse[c] * 6 + dusk[c] * 0.18, shade[c], haze * after)), sinking = 1 - smooth(0, 18, height);
  return {
    height, sun, slice, gain, twilight: dusk, haze,
    key: rgb(c => tint[c] * energy), fill: rgb(c => (diffuse[c] + rakes[c] * rake + glow[c] * after) * mix(1.55, 1.6, day) * (1 + 0.49 * scale)),
    disc: rgb(c => mix(tint[c], disc[c], after) * along(DULL_AT, DISC, height) * (1 + 8 * low)), discDeg: mix(0.62, 1.05, sinking), haloDeg: mix(7.5, 15, sinking), halo: mix(0.2, 0.55, sinking),
    cloudShade, cloudLit: rgb(c => cloudShade[c] + direct[c] * 3.2 * smooth(-3.5, 0.5, height) + under[c] * after * haze),
    exposure: mix(0.92, 1.15, day), dull: along(DULL_AT, DULL, height),
    moon: moonAt(hour), moonlight: 0.85 * mix(0.35, 1, 1 - smooth(-7, -1, height)),
  };
}
