// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The border between the economy window and the simulation. Names and units are those of the game's
 * `economy_api.rs`, whose answers fit here unchanged (counts as plain numbers, `PackedInt64Array` as an array of them).
 * Money is in dollars, power in kWh, fuel in kg, shares from 0 to 1. The window makes up no figure of its own.
 */

/** One closed day of the city's books. */
export interface BudgetDay {
  day_index: number; income: number; expenses: number; net: number;
  /** After the day closed. */
  treasury: number;
  /** The four taxes together; `property_tax` is the three on homes, shops and industry. */
  tax_income: number; income_tax: number; household_vat: number; business_profit_tax: number; property_tax: number;
  residential_property_tax: number; commercial_property_tax: number; industrial_property_tax: number;
  utility_service_revenue: number;
  /** The four below it together. */
  benefits: number; unemployment_benefits: number; pensions: number; child_support: number; food_aid: number;
  city_wages: number;
  /** Below zero when more was paid back than bought. */
  fuel_input_purchases: number;
  imports_owa: number; construction_service_costs: number;
  /** `power_consumed` came from the city's own plants, `power_unmet` from outside. */
  power_produced: number; power_consumed: number; power_unmet: number; power_coverage: number;
  coal_inventory: number; coal_consumed: number;
  /** The net also holds what the plants paid for their own power. */
  electricity_fuel_cost: number; electricity_wage_cost: number; electricity_revenue: number; electricity_net: number; electricity_consumption_cost: number;
}

export interface PolicyControl {
  id: string; label: string; group: 'Taxes' | 'Transfers'; unit: 'currency_per_day' | 'percent' | 'days' | 'days_or_closed' | 'multiplier';
  value: number; min: number; max: number; step: number;
  /** The field of a day that it changes. */
  impact_field: keyof BudgetDay; impact_label: string; impact_kind: 'revenue' | 'expense';
}

export interface ServiceStatus { id: string; name: string; funding: number; coverage: number; produced: number; consumed: number; unmet: number; active: boolean; status: 'shortage' | 'stable' | 'inactive' }

export interface EconomyOverview {
  current_day: number;
  /** Now, not at the last closed day. */
  treasury: number;
  /** Closed days, the newest last. */
  history: readonly BudgetDay[]; latest: BudgetDay;
  policy: Readonly<Record<string, number>>; fiscal_policy: Readonly<Record<string, number>>;
  fiscal_policy_controls: readonly PolicyControl[]; services: readonly ServiceStatus[];
}

/** The people in homes now, and what changed on the last closed day. */
export interface PopulationOverview {
  children: number; adults: number; elders: number; mean_age: number;
  born: number; died: number; buried_in_city: number; buried_outside: number; arrived: number; departed: number; came_of_age: number; retired: number;
  households: number; on_food_aid: number;
  /** By the last finished hour; null in a city without families. */ happiness: number | null; unhappy_percent: number | null; left_in_ten_days: number | null;
}

/** By schooling: none, secondary, university. */
export type BySchooling = readonly [number, number, number];
export interface EducationOverview {
  school_places: number; pupils: number;
  /** Children aged 7 to 17. */
  school_age: number;
  university_places: number; students: number;
  /** Turned away yesterday. */
  university_refused: number;
  adults: BySchooling; open_jobs: BySchooling; jobless: BySchooling;
  /** Of the open jobs, those no adult without a job has the schooling for. */
  unfillable_jobs: BySchooling;
}
export interface SchoolingWarnings { children: number; jobs: number }

/** What the window asks and sends. Every answer may come a moment later; one that fails rejects. */
export interface EconomySource {
  get_economy_overview(): Promise<EconomyOverview>;
  /** These two read every resident: asked for only while their page is open. */
  get_population_overview(): Promise<PopulationOverview>;
  get_education_overview(): Promise<EducationOverview>;
  get_schooling_warnings(): Promise<SchoolingWarnings>;
  /** `electricity`, from 0 to 1; false when it was refused. */
  set_economy_service_funding(service_id: string, funding: number): Promise<boolean>;
  /** A control's `id`, in its own unit; false when it was refused. */
  set_economy_policy_value(policy_id: string, value: number): Promise<boolean>;
}
