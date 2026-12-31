// SPDX-License-Identifier: GPL-3.0-or-later
/** What the economy window works out from the simulation's answers: words for numbers, sums, order and the charts' axes. */
import type { BudgetDay, PolicyControl } from './source.ts';

type Field = keyof BudgetDay;

/** Halves go away from zero. */
const whole = (value: number) => Math.sign(value) * Math.round(Math.abs(value));
export const thousands = (value: number) => String(Math.abs(whole(value))).replace(/\B(?=(\d{3})+$)/g, ',');
export const money = (value: number) => `${whole(value) < 0 ? '−' : ''}$${thousands(value)}`;
export const signedMoney = (value: number) => (whole(value) > 0 ? '+' : '') + money(value);
export const signedCount = (value: number) => (whole(value) > 0 ? '+' : whole(value) < 0 ? '−' : '') + thousands(value);
export const amount = (value: number, unit: string) => `${thousands(value)} ${unit}`;
/** An expense paid back stands with a plus. */
export const expense = (value: number) => (whole(value) < 0 ? '+' : '') + money(Math.abs(value));
const trimmed = (value: number, places: number) => String(Number(value.toFixed(places)));
/** Money on an axis: $25k. */
export function shortMoney(value: number): string {
  const size = Math.abs(value), [unit, letter] = ([[1e9, 'bn'], [1e6, 'M'], [1e3, 'k']] as const).find(u => size >= u[0]) ?? [1, ''];
  return `${value < 0 ? '−' : ''}$${trimmed(size / unit, 1)}${letter}`;
}
/** Energy on an axis: 6 MWh. */
export const shortEnergy = (kwh: number) => (kwh >= 1e6 ? `${trimmed(kwh / 1e6, 2)} GWh` : kwh >= 1e3 ? `${trimmed(kwh / 1e3, 2)} MWh` : `${trimmed(kwh, 1)} kWh`);
export function policyValue(value: number, unit: PolicyControl['unit']): string {
  if (unit === 'percent') return `${whole(value * 100)}%`;
  if (unit === 'multiplier') return `×${value.toFixed(2)}`;
  if (unit === 'currency_per_day') return money(value);
  return unit === 'days_or_closed' && whole(value) === 0 ? 'Closed' : `${whole(value)} day${whole(value) === 1 ? '' : 's'}`;
}

export const sum = (days: readonly BudgetDay[], field: Field) => days.reduce((all, day) => all + day[field], 0);
export const series = (days: readonly BudgetDay[], field: Field) => days.map(day => day[field]);

/** The parts of the budget: field, name, and what is in it. */
export type Part = readonly [Field, string, (readonly [Field, string])[]?];
export const INCOME: readonly Part[] = [
  ['tax_income', 'Taxes', [['income_tax', 'Income tax'], ['household_vat', 'VAT'], ['property_tax', 'Property tax'], ['business_profit_tax', 'Business profit tax']]],
  ['utility_service_revenue', 'Services']];
export const EXPENSES: readonly Part[] = [
  ['construction_service_costs', 'Construction and upkeep'], ['city_wages', 'City wages'],
  ['benefits', 'Benefits', [['pensions', 'Pensions'], ['child_support', 'Child support'], ['unemployment_benefits', 'Unemployment'], ['food_aid', 'Food aid']]],
  ['fuel_input_purchases', 'Fuel and supplies'], ['imports_owa', 'Power from outside']];
/** The expenses' fields, the largest first. */
export const largestFirst = (days: readonly BudgetDay[]) => EXPENSES.map(([field]) => [field, sum(days, field)] as const).sort((a, b) => b[1] - a[1]).map(([field]) => field);
/** What fills a bar of the budget: all bars share one scale. */
export const largest = (days: readonly BudgetDay[]) => Math.max(1, ...[...INCOME, ...EXPENSES].map(([field]) => sum(days, field)));

/** The share the city makes itself, in whole percents: all of it only when nothing was bought. Nothing without use. */
export function ownShare(own: number, bought: number): number | undefined {
  return own + bought > 0 ? Math.min(whole((own / (own + bought)) * 100), bought > 0 ? 99 : 100) : undefined;
}
/** What the plants paid for their own power; the books keep it only inside the net. */
export const ownUse = (days: readonly BudgetDay[]) => sum(days, 'electricity_revenue') - sum(days, 'electricity_fuel_cost') - sum(days, 'electricity_wage_cost') - sum(days, 'electricity_net');

/** A chart by day: columns up from zero and down from it, each a stack, or one line. */
export interface Drawn { days: readonly number[]; up?: readonly Column[]; down?: readonly Column[]; line?: readonly number[] }
export type Column = readonly [colour: string, values: readonly number[]];

/** The next round number from `value` up. */
export function roundUp(value: number): number {
  if (value <= 0) return 0;
  const power = 10 ** Math.floor(Math.log10(value) + 1e-9);
  return Number(((([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8].find(step => step * power >= value * (1 - 1e-9)) ?? 10) * power)).toPrecision(12));
}
// The tallest of the days' stacks; what was paid back has no height.
const tallest = (columns: readonly Column[], days: number) => Math.max(0, ...Array.from({ length: days }, (_, day) => columns.reduce((all, [, values]) => all + Math.max(values[day]!, 0), 0)));
/** The values the axis names, from the top. */
export function ticks({ days, up = [], down, line }: Drawn): number[] {
  if (line) {
    const high = Math.max(...line), low = Math.min(...line), step = roundUp((high - low || Math.max(Math.abs(high), 1)) / 2), from = Math.floor(low / step) * step, to = Math.ceil(high / step) * step;
    return [to > from ? to : from + step, from];
  }
  const top = roundUp(tallest(up, days.length)), bottom = down ? roundUp(tallest(down, days.length)) : 0;
  if (!top && !bottom) return [1, 0];
  if (!down) return [top, top / 2, 0];
  return [...(top ? [top] : []), 0, ...(bottom ? [-bottom] : [])];
}
/** Few days are all named, many every fifth. */
export const named = (days: readonly number[], at: number) => days.length < 8 || days[at]! % 5 === 0;
