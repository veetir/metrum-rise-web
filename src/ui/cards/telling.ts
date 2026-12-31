// SPDX-License-Identifier: GPL-3.0-or-later
/** What a card says, before anything is drawn: its title, the colour of its labels, and its rows from top to bottom. */
export type Tone = 'warn' | 'broken';
/** The colour of the labels. */
export type Ink = 'housing' | 'commercial' | 'industrial' | 'service';
/** Things to count: days of a stock, people (adults, children, elders, open places), or a bar filled to a share. */
export type Marks = { stock: string; days: number; full?: number } | { people: readonly [number, number, number, number] } | { share: number };
export interface Row { row: string; value: string; marks?: Marks; side?: string; sideLabel?: string; note?: string; tip?: string; tone?: Tone }
export interface Line { line: string; value: string; tip?: string; tone?: Tone }
export interface Notice { notice: string; tone: Tone }
/** Small facts, three to a line: label, value and what the pointer brings up. `ruled` sets them apart from what is above. */
export interface Cells { cells: readonly (readonly [string, string, string?])[]; wide?: readonly [number, number, number]; ruled: boolean }
export type Part = Row | Line | Notice | Cells;
export interface Telling { title: string; subtitle: string; ink: Ink; parts: Part[] }

/** Days of a stock drawn at most, and people. */
export const SHELF = 7, CROWD = 12;

/** One decimal below a hundred, and none when it is zero. */
export function short(value: number): string {
  const tenth = Math.round(value * 10) / 10;
  return Math.abs(value) >= 99.95 || Number.isInteger(tenth) ? Math.round(value).toLocaleString('en-US') : tenth.toFixed(1);
}
export const weight = (value: number, unit: string) => (unit === 'kg' && Math.abs(value) >= 1000 ? `${short(value / 1000)} t` : `${short(value)} ${unit}`.trim());
export const energy = (kwh: number) => (Math.abs(kwh) >= 1000 ? `${short(kwh / 1000)} MWh` : `${short(kwh)} kWh`);
export const metres = (value: number) => (value < 995 ? `${Math.round(value / 10) * 10} m` : `${(value / 1000).toFixed(1)} km`);
export const count = (n: number, one: string) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;
export function days(value: number): string {
  const hours = Math.round(value * 24);
  if (hours <= 0) return 'None';
  if (hours < 24) return count(hours, 'hour');
  const text = value >= 9.95 ? String(Math.round(value)) : short(value);
  return `${text} ${text === '1' ? 'day' : 'days'}`;
}
