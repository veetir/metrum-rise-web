// SPDX-License-Identifier: GPL-3.0-or-later
/** What the player has set, kept in the browser. */
export const SHARPNESS = { fast: 1296, normal: 1728, sharp: 2592 } as const;
export interface Settings { volume: number; sharpness: keyof typeof SHARPNESS; rate: boolean }
const KEEP = 'metrum.settings', USUAL: Settings = { volume: 1, sharpness: 'normal', rate: true };

/** Reads what was kept; anything that makes no sense in it is as usual. */
export function settingsFrom(text: string | null): Settings {
  let kept: Partial<Record<keyof Settings, unknown>> = {};
  try { kept = JSON.parse(text ?? '{}') ?? {}; } catch {}
  const { volume, sharpness, rate } = kept;
  return {
    volume: typeof volume === 'number' && volume >= 0 && volume <= 1 ? volume : USUAL.volume,
    sharpness: typeof sharpness === 'string' && Object.hasOwn(SHARPNESS, sharpness) ? sharpness as Settings['sharpness'] : USUAL.sharpness,
    rate: typeof rate === 'boolean' ? rate : USUAL.rate,
  };
}
export const loadSettings = (): Settings => settingsFrom(localStorage.getItem(KEEP));
export const keepSettings = (s: Settings): void => { try { localStorage.setItem(KEEP, JSON.stringify(s)); } catch {} };
