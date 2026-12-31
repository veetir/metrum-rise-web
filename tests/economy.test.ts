// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as F from '../src/ui/economy/figures.ts';
import type { BudgetDay, PolicyControl } from '../src/ui/economy/source.ts';
import { moment, Wish } from '../src/ui/economy/wish.ts';
import { SAMPLES } from './pages/economy_samples.ts';

// The game's own test days: economy_machinery_test.gd.
const week = Array.from({ length: 7 }, (_, i) => ({ day_index: 10 + i, income: 1000, expenses: 1500, net: -500, tax_income: 900, utility_service_revenue: 100, construction_service_costs: 200, city_wages: 900, benefits: 447, fuel_input_purchases: -40, imports_owa: 0,
  power_consumed: 60, power_unmet: 40, electricity_revenue: 90, electricity_fuel_cost: 30, electricity_wage_cost: 20, electricity_net: 30 }) as unknown as BudgetDay);

test('numbers read as in the game', () => {
  assert.deepEqual([-2500.4, -0.4, 0.5, 182799, -1e8].map(F.money), ['−$2,500', '$0', '$1', '$182,799', '−$100,000,000']);
  assert.deepEqual([400, -300, 0, -0.2].map(F.signedMoney), ['+$400', '−$300', '$0', '$0']); assert.deepEqual([3, -1250, 0].map(F.signedCount), ['+3', '−1,250', '0']);
  assert.deepEqual([280, -280, -0.1].map(F.expense), ['$280', '+$280', '$0']);
  assert.deepEqual([-25000, 1500, 0, 2.5e8, 1.2e9, 0.5].map(F.shortMoney), ['−$25k', '$1.5k', '$0', '$250M', '$1.2bn', '$0.5']); assert.deepEqual([6000, 30, 1.5e6].map(F.shortEnergy), ['6 MWh', '30 kWh', '1.5 GWh']);
  const say = ([value, unit]: [number, PolicyControl['unit']]) => F.policyValue(value, unit);
  assert.deepEqual(([[0.29, 'percent'], [1.5, 'multiplier'], [1, 'days'], [3, 'days_or_closed'], [0, 'days_or_closed'], [0, 'days'], [35, 'currency_per_day']] as [number, PolicyControl['unit']][]).map(say), ['29%', '×1.50', '1 day', '3 days', 'Closed', '0 days', '$35']);
});
test("a range's figures are those of the game", () => {
  assert.equal(F.sum(week, 'net'), -3500); assert.equal(F.sum([], 'net'), 0); assert.deepEqual(F.largestFirst(week), ['city_wages', 'benefits', 'construction_service_costs', 'imports_owa', 'fuel_input_purchases']);
  assert.equal(F.largest(week), 6300); assert.equal(F.largest([]), 1); assert.equal(F.ownUse(week), 70);
  assert.deepEqual([F.ownShare(60, 40), F.ownShare(9999, 1), F.ownShare(10, 0), F.ownShare(0, 5), F.ownShare(0, 0)], [60, 99, 100, 0, undefined]);
});
test('an axis ends on round numbers and holds every value', () => {
  assert.deepEqual([0, 41000, 1190, 1000, 9.5].map(F.roundUp), [0, 50000, 1200, 1000, 10]);
  const days = [1, 2];
  assert.deepEqual(F.ticks({ days, up: [['', [900, 0]]], down: [['', [1400, -50]]] }), [1000, 0, -1500]); assert.deepEqual(F.ticks({ days, up: [['', [30, 0]], ['', [15, 0]]] }), [50, 25, 0]);
  assert.deepEqual(F.ticks({ days, up: [['', [0, 0]]], down: [['', [0, 0]]] }), [1, 0]); assert.deepEqual(F.ticks({ days, up: [['', [0, 0]]], down: [['', [90, 0]]] }), [0, -100]);
  for (const line of [[5, 5], [0, 0], [-3, 8], [6100, 6900]]) { const [top, bottom] = F.ticks({ days, line }) as [number, number]; assert.ok(top > bottom && top >= Math.max(...line) && bottom <= Math.min(...line), String(line)); }
  assert.deepEqual([4, 5, 6].map(d => F.named([4, 5, 6, 7, 8, 9, 10, 11], d - 4)), [false, true, false]); assert.ok(F.named([4], 0));
});

test('the samples add up', () => {
  const sums: [keyof BudgetDay, (keyof BudgetDay)[]][] = [['tax_income', ['income_tax', 'household_vat', 'business_profit_tax', 'property_tax']], ['property_tax', ['residential_property_tax', 'commercial_property_tax', 'industrial_property_tax']],
    ['benefits', ['unemployment_benefits', 'pensions', 'child_support', 'food_aid']], ['income', F.INCOME.map(p => p[0])], ['expenses', F.EXPENSES.map(p => p[0])]];
  for (const { name, economy, population: p, education: e } of SAMPLES) {
    economy.history.forEach((day, i) => {
      for (const [all, parts] of sums) assert.equal(day[all], parts.reduce((a, f) => a + day[f], 0), `${name} ${day.day_index} ${all}`);
      assert.equal(day.net, day.income - day.expenses); const before = economy.history[i - 1]; if (before) { assert.equal(day.treasury, before.treasury + day.net, name); assert.equal(day.day_index, before.day_index + 1); }
      assert.ok(F.ownUse([day]) >= 0 && day.power_produced >= day.power_consumed && day.electricity_wage_cost <= day.city_wages, name);
    });
    assert.equal(economy.treasury, economy.latest.treasury); assert.equal(p.buried_in_city + p.buried_outside, p.died); assert.equal(e.adults.reduce((a, b) => a + b), p.adults, name); assert.ok(e.pupils <= Math.min(e.school_places, e.school_age) && e.school_age <= p.children && e.students <= e.university_places, name);
    // An adult takes the highest open job the schooling allows, as schooling.rs has it.
    const left = [...e.open_jobs]; for (let level = 2; level >= 0; level--) for (let job = level, free = e.jobless[level]!; job >= 0; job--) { const taken = Math.min(free, left[job]!); left[job]! -= taken; free -= taken; }
    left[0] = 0; assert.deepEqual([...e.unfillable_jobs], left, name);
  }
  const [town, fresh, poor, city] = SAMPLES as [typeof SAMPLES[0], typeof SAMPLES[0], typeof SAMPLES[0], typeof SAMPLES[0]];
  assert.equal(town.economy.history.length, 30); assert.equal(fresh.economy.history.length, 0); assert.ok(poor.economy.treasury < 0 && poor.economy.latest.power_unmet > 0 && F.sum(poor.economy.history.slice(-7), 'fuel_input_purchases') < 0);
  assert.equal(city.population.children + city.population.adults + city.population.elders, 100000); assert.ok(F.sum(city.economy.history.slice(-30), 'income') > 1e8);
});

/** A slider whose answers come when the test says so. */
function slider() {
  const sent: number[] = [], said: string[] = [], shown: number[] = [], waiting: ((ok: boolean | Error) => void)[] = [];
  const wish = new Wish(value => { sent.push(value); return new Promise((done, fail) => waiting.push(ok => (ok instanceof Error ? fail(ok) : done(ok)))); }, value => shown.push(value), why => said.push(why));
  wish.follow(10, moment());
  return { wish, sent, said, shown, answer: async (ok: boolean | Error) => { waiting.shift()!(ok); for (let i = 0; i < 6; i++) await null; } };
}
test('a held slider stays where the player put it', () => {
  const { wish, shown } = slider(); wish.held = true; wish.follow(12, moment()); assert.deepEqual(shown, [10]); wish.held = false; wish.follow(12, moment()); assert.equal(wish.shown, 12);
});
test('an answer on its way does not move a slider back', async () => {
  const { wish, shown, answer } = slider(), early = moment();
  wish.set(20); wish.follow(10, moment()); assert.equal(wish.shown, 20);
  await answer(true); wish.follow(10, early); assert.equal(wish.shown, 20, 'asked for before the change'); wish.follow(19, moment()); assert.deepEqual(shown, [10, 20, 19]);
});
test('only the newest of many changes waits to be sent', async () => {
  const { wish, sent, answer } = slider(); for (const v of [11, 12, 13, 14]) wish.set(v);
  assert.deepEqual(sent, [11]); await answer(true); assert.deepEqual(sent, [11, 14]); await answer(true); assert.equal(wish.shown, 14); assert.equal(sent.length, 2);
});
test('a refused change goes back to the last one taken and says why', async () => {
  const { wish, said, answer } = slider(); wish.set(11); await answer(true); wish.set(12); await answer(false); assert.equal(wish.shown, 11); assert.equal(said.length, 1);
  wish.set(13); wish.set(14); await answer(false); assert.equal(wish.shown, 14); assert.equal(said.length, 1, 'a newer one is still being tried');
  await answer(new Error('gone')); assert.equal(wish.shown, 11); assert.equal(said.length, 2); assert.notEqual(said[0], said[1]);
});
