// SPDX-License-Identifier: GPL-3.0-or-later
/** Invented towns for looking at the economy window and for its tests. The game never shows them. */
import type { BudgetDay, BySchooling, EconomyOverview, EconomySource, EducationOverview, PolicyControl, PopulationOverview } from '../../src/ui/economy/source.ts';

export interface Sample { name: string; economy: EconomyOverview; population: PopulationOverview; education: EducationOverview; children: number }

interface Town {
  /** Closed days, the last one's number, and the treasury after it. */
  days: number; last: number; treasury: number;
  people: PopulationOverview; jobless: number; homes: number; shops: number; plants: number;
  /** Dollars a day an adult earns, and what a person spends. */
  wage: number; spends: number;
  /** kWh a day a person uses, and what the city's plants can make. */
  uses: number; makes: number; funding: number; staff: number; builds: number; rates: Partial<Record<string, number>>;
  /** Changes a day before it is summed up. */
  turn?: (day: BudgetDay, back: number) => void;
}

const PRICE = 0.24, OUTSIDE = 1.5;
type Setting = [string, string, PolicyControl['group'], PolicyControl['unit'], number, number, number, number, keyof BudgetDay, string];
// The game's own policies, ranges and first values.
const POLICIES: Setting[] = [
  ['unemployment_benefit', 'Unemployment benefit', 'Transfers', 'currency_per_day', 35, 0, 200, 1, 'unemployment_benefits', 'Unemployment'],
  ['unemployment_max_days', 'Unemployment duration', 'Transfers', 'days', 30, 0, 365, 1, 'unemployment_benefits', 'Unemployment'],
  ['pension', 'Pension', 'Transfers', 'currency_per_day', 35, 0, 200, 1, 'pensions', 'Pensions'],
  ['child_support', 'Child support', 'Transfers', 'currency_per_day', 30, 0, 200, 1, 'child_support', 'Child Support'],
  ['food_aid_days', 'Food aid', 'Transfers', 'days_or_closed', 3, 0, 7, 1, 'food_aid', 'Food Aid'],
  ['income_tax', 'Income tax', 'Taxes', 'percent', 0.12, 0, 0.75, 0.01, 'income_tax', 'Income Tax'],
  ['household_vat', 'Household VAT', 'Taxes', 'percent', 0.08, 0, 0.5, 0.01, 'household_vat', 'Household VAT'],
  ['business_profit_tax', 'Business profit tax', 'Taxes', 'percent', 0.1, 0, 0.75, 0.01, 'business_profit_tax', 'Business Profit Tax'],
  ['residential_property_tax_per_home_per_day', 'Residential property tax', 'Taxes', 'currency_per_day', 2, 0, 500, 1, 'residential_property_tax', 'Residential Property Tax'],
  ['commercial_property_tax_per_building_per_day', 'Commercial property tax', 'Taxes', 'currency_per_day', 25, 0, 500, 1, 'commercial_property_tax', 'Commercial Property Tax'],
  ['industrial_property_tax_per_building_per_day', 'Industrial property tax', 'Taxes', 'currency_per_day', 35, 0, 500, 1, 'industrial_property_tax', 'Industrial Property Tax'],
  ['property_tax_level_multiplier', 'Property level multiplier', 'Taxes', 'multiplier', 1.75, 1, 5, 0.05, 'property_tax', 'Property Tax'],
];
const EMPTY: BudgetDay = { day_index: 0, income: 0, expenses: 0, net: 0, treasury: 0, tax_income: 0, income_tax: 0, household_vat: 0, business_profit_tax: 0, property_tax: 0, residential_property_tax: 0, commercial_property_tax: 0, industrial_property_tax: 0,
  utility_service_revenue: 0, benefits: 0, unemployment_benefits: 0, pensions: 0, child_support: 0, food_aid: 0, city_wages: 0, fuel_input_purchases: 0, imports_owa: 0, construction_service_costs: 0, power_produced: 0, power_consumed: 0, power_unmet: 0, power_coverage: 0,
  coal_inventory: 0, coal_consumed: 0, electricity_fuel_cost: 0, electricity_wage_cost: 0, electricity_revenue: 0, electricity_net: 0, electricity_consumption_cost: 0 };

// The same towns every time.
const chance = (day: number, what: number) => { const x = Math.sin(day * 12.9898 + what * 78.233) * 43758.5453; return x - Math.floor(x); };

function closed(town: Town, back: number): BudgetDay {
  const day = town.last - back, size = 1 - 0.012 * Math.min(back, 40), some = (value: number, what: number, spread = 0.1) => Math.round(value * size * (1 + spread * (chance(day, what) - 0.5)));
  const rate = (id: string) => town.rates[id] ?? POLICIES.find(p => p[0] === id)![4], { people } = town, all = people.children + people.adults + people.elders;
  const d = { ...EMPTY, day_index: day }, levels = 1 + (rate('property_tax_level_multiplier') - 1) * 0.4;
  d.income_tax = some((people.adults - town.jobless) * town.wage * rate('income_tax'), 1); d.household_vat = some(all * town.spends * rate('household_vat'), 2, 0.2); d.business_profit_tax = some((town.shops + town.plants) * 620 * rate('business_profit_tax'), 3, 0.5);
  d.residential_property_tax = some(town.homes * rate('residential_property_tax_per_home_per_day') * levels, 4, 0); d.commercial_property_tax = some(town.shops * rate('commercial_property_tax_per_building_per_day') * levels, 5, 0); d.industrial_property_tax = some(town.plants * rate('industrial_property_tax_per_building_per_day') * levels, 6, 0);
  d.unemployment_benefits = Math.round(town.jobless * size) * rate('unemployment_benefit'); d.pensions = Math.round(people.elders * size) * rate('pension'); d.child_support = Math.round(people.children * size) * rate('child_support'); d.food_aid = Math.round(people.on_food_aid * size) * 5 * rate('food_aid_days');
  const use = some(all * town.uses, 7, 0.15); d.power_consumed = Math.min(use, Math.round(town.makes * town.funding * (0.96 + 0.04 * chance(day, 8)))); d.power_unmet = use - d.power_consumed; d.power_produced = Math.round(d.power_consumed * 1.04); d.power_coverage = use ? d.power_consumed / use : 0;
  d.coal_consumed = Math.round(d.power_produced * 0.42); d.coal_inventory = Math.round(town.makes * (1.6 + chance(day, 9)));
  d.electricity_fuel_cost = Math.round(d.coal_consumed * 0.2); d.electricity_wage_cost = some(town.makes * 0.035, 10, 0.02); d.electricity_revenue = Math.round(d.power_consumed * PRICE);
  const own = Math.round(d.power_produced * 0.012 * PRICE), bill = Math.round(d.electricity_revenue * 0.05); d.electricity_consumption_cost = Math.round(PRICE * (d.power_consumed + d.power_unmet * OUTSIDE));
  d.utility_service_revenue = d.electricity_revenue - bill; d.city_wages = d.electricity_wage_cost + some(town.staff * 130, 11, 0.04); d.fuel_input_purchases = d.electricity_fuel_cost + some(town.staff * 9, 12, 0.3); d.imports_owa = Math.round(d.power_unmet * 0.06 * PRICE * OUTSIDE);
  d.construction_service_costs = bill + some(town.builds, 13, 0.4) + (chance(day, 14) > 0.86 ? some(town.builds * 7, 15, 0.8) : 0);
  town.turn?.(d, back);
  d.electricity_net = d.electricity_revenue - d.electricity_fuel_cost - d.electricity_wage_cost - own;
  d.property_tax = d.residential_property_tax + d.commercial_property_tax + d.industrial_property_tax; d.tax_income = d.income_tax + d.household_vat + d.business_profit_tax + d.property_tax; d.benefits = d.unemployment_benefits + d.pensions + d.child_support + d.food_aid;
  d.income = d.tax_income + d.utility_service_revenue; d.expenses = d.benefits + d.city_wages + d.fuel_input_purchases + d.imports_owa + d.construction_service_costs; d.net = d.income - d.expenses;
  return d;
}

function economy(town: Town): EconomyOverview {
  const history = Array.from({ length: town.days }, (_, i) => closed(town, town.days - 1 - i));
  for (let i = history.length - 1, left = town.treasury; i >= 0; i--) { history[i]!.treasury = left; left -= history[i]!.net; }
  const latest = history.at(-1) ?? { ...EMPTY, day_index: town.last, treasury: town.treasury }, { power_produced: produced, power_consumed: consumed, power_unmet: unmet, power_coverage: coverage } = latest;
  const fiscal_policy_controls = POLICIES.map(([id, label, group, unit, value, min, max, step, impact_field, impact_label]): PolicyControl => ({ id, label, group, unit, value: town.rates[id] ?? value, min, max, step, impact_field, impact_label, impact_kind: group === 'Taxes' ? 'revenue' : 'expense' }));
  return { current_day: town.last + (town.days ? 1 : 0), treasury: town.treasury, history, latest, policy: { electricity: town.funding }, fiscal_policy: Object.fromEntries(fiscal_policy_controls.map(c => [c.id, c.value])), fiscal_policy_controls,
    services: [{ id: 'electricity', name: 'Electricity', funding: town.funding, coverage, produced, consumed, unmet, active: produced > 0 && consumed > 0, status: unmet > 0.01 ? 'shortage' : produced > 0.01 ? 'stable' : 'inactive' }] };
}

const people = (children: number, adults: number, elders: number, mean_age: number, [arrived, born, departed, died]: number[], buried_in_city: number, came_of_age: number, retired: number, households: number, on_food_aid: number, [happiness, unhappy_percent, left_in_ten_days]: (number | null)[]): PopulationOverview =>
  ({ children, adults, elders, mean_age, arrived: arrived!, born: born!, departed: departed!, died: died!, buried_in_city, buried_outside: died! - buried_in_city, came_of_age, retired, households, on_food_aid, happiness: happiness!, unhappy_percent: unhappy_percent!, left_in_ten_days: left_in_ten_days! });
const learning = ([school_places, pupils, school_age]: number[], [university_places, students, university_refused]: number[], adults: BySchooling, jobless: BySchooling, open_jobs: BySchooling, unfillable_jobs: BySchooling): EducationOverview =>
  ({ school_places: school_places!, pupils: pupils!, school_age: school_age!, university_places: university_places!, students: students!, university_refused: university_refused!, adults, jobless, open_jobs, unfillable_jobs });

const town = people(214, 1910, 187, 41.2, [9, 4, 5, 3], 3, 2, 1, 1012, 18, [64, 7, 3]), fresh = people(6, 18, 0, 30.6, [0, 0, 0, 0], 0, 0, 0, 11, 0, [null, null, null]), poor = people(720, 1980, 240, 33.8, [4, 9, 61, 12], 0, 7, 3, 1130, 212, [31, 58, 74]), city = people(18400, 68900, 12700, 39.4, [412, 188, 236, 141], 118, 96, 84, 41230, 1874, [58, 12, 310]);
export const SAMPLES: readonly Sample[] = [
  { name: 'Town', population: town, children: 0, education: learning([150, 149, 149], [520, 59, 0], [1291, 68, 551], [31, 4, 0], [12, 5, 3], [0, 1, 3]),
    economy: economy({ days: 30, last: 34, treasury: 182799, people: town, jobless: 35, homes: 940, shops: 41, plants: 18, wage: 96, spends: 52, uses: 13, makes: 30200, funding: 1, staff: 92, builds: 5200, rates: {} }) },
  { name: 'New town', population: fresh, children: 0, education: learning([0, 0, 4], [0, 0, 0], [13, 4, 1], [2, 0, 0], [3, 1, 0], [0, 1, 0]),
    economy: economy({ days: 0, last: 0, treasury: 500000, people: fresh, jobless: 2, homes: 11, shops: 1, plants: 0, wage: 0, spends: 0, uses: 0, makes: 0, funding: 1, staff: 0, builds: 0, rates: {} }) },
  { name: 'Town in trouble', population: poor, children: 168, education: learning([300, 300, 468], [0, 0, 7], [1620, 290, 70], [410, 22, 1], [35, 88, 41], [0, 66, 40]),
    economy: economy({ days: 19, last: 61, treasury: -48213, people: poor, jobless: 433, homes: 1090, shops: 22, plants: 9, wage: 88, spends: 38, uses: 14, makes: 33000, funding: 0.55, staff: 88, builds: 4100, rates: { income_tax: 0.09, food_aid_days: 1, unemployment_max_days: 1 },
      turn: (d, back) => { if (back === 0) { d.electricity_fuel_cost -= 19400; d.fuel_input_purchases -= 19400; } } }) },
  { name: 'Big city', population: city, children: 213, education: learning([12400, 12400, 12613], [6200, 5874, 0], [24310, 31270, 13320], [1204, 611, 88], [2310, 1940, 702], [0, 1329, 614]),
    economy: economy({ days: 180, last: 912, treasury: 412386204, people: city, jobless: 1903, homes: 39800, shops: 1460, plants: 512, wage: 214, spends: 88, uses: 17, makes: 1690000, funding: 0.95, staff: 11400, builds: 780000, rates: { income_tax: 0.34, household_vat: 0.21, business_profit_tax: 0.28, residential_property_tax_per_home_per_day: 14, commercial_property_tax_per_building_per_day: 180, industrial_property_tax_per_building_per_day: 260, pension: 64, unemployment_benefit: 58, unemployment_max_days: 365, property_tax_level_multiplier: 2.35 } }) },
];

/** A sample as the simulation would answer: `late` milliseconds later, taking changes or refusing them. */
export function answering(sample: Sample, late = 0, refuse = false): EconomySource {
  let { economy } = sample;
  const after = <T>(what: () => T) => new Promise<T>(done => setTimeout(() => done(structuredClone(what())), late));
  const change = (next: () => EconomyOverview) => after(() => { if (!refuse) economy = next(); return !refuse; });
  return {
    get_economy_overview: () => { const now = economy; return after(() => now); }, get_population_overview: () => after(() => sample.population), get_education_overview: () => after(() => sample.education),
    get_schooling_warnings: () => after(() => ({ children: sample.children, jobs: sample.education.unfillable_jobs.reduce((a, b) => a + b, 0) })),
    set_economy_service_funding: (_, funding) => change(() => ({ ...economy, services: economy.services.map(s => ({ ...s, funding })) })),
    set_economy_policy_value: (id, value) => change(() => ({ ...economy, fiscal_policy_controls: economy.fiscal_policy_controls.map(c => (c.id === id ? { ...c, value } : c)) })),
  };
}
