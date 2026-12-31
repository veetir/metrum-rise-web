// SPDX-License-Identifier: GPL-3.0-or-later
/** Invented buildings and people for the cards' page and tests. */
import type { AgentInspection, BuildingInfo } from '../../src/ui/cards/source.ts';

export const HOME: BuildingInfo = {
  zone_type: 'residential', asset_display_name: 'House 1', level: 1, adult_count: 1, child_count: 1, elder_count: 0, household_count: 1, household_capacity: 1, household_ages: [[34, 6]],
  happiness: 44, happiness_direction: -1, happiness_causes: [['no_work', -18], ['services_near', 6], ['smoke', -4]], services_served: 4, services_bought: 6, happiness_to_rise: 60,
  household_stock_total: 2.7, household_stock_days_avg: 1.4, household_stock_days_min: 1.4, household_replenishment_state: 'Waiting for shopper', household_replenishment_active: 1,
  household_budget_avg: 340, household_budget_total: 340, household_power_arrears: 0, electricity_consumption_kwh: 9.6, electricity_local_kwh: 9.6, electricity_imported_kwh: 0, electricity_cost: 1, parking_valid_places: 1,
};
export const FLATS: BuildingInfo = {
  zone_type: 'residential', asset_display_name: 'Lamelli 8', level: 1, adult_count: 38, child_count: 16, elder_count: 6, household_count: 28, household_capacity: 72,
  household_stock_total: 492, household_stock_days_avg: 4.2, household_stock_days_min: 1.1, household_replenishment_state: 'Mixed', household_replenishment_active: 3,
  household_budget_avg: 410, household_budget_total: 11480, household_budget_min: 35, electricity_consumption_kwh: 265, electricity_local_kwh: 200, electricity_imported_kwh: 65, electricity_cost: 40,
  parking_valid_places: 24, parking_rejected: ['No way in from the road', 'No way in from the road'], garbage_bins: 4, garbage_full: 4, garbage_days: 5,
};
export const FACTORY: BuildingInfo = {
  zone_type: 'industrial', asset_display_name: 'Food Processing Factory 1', level: 1, worker_count: 9, worker_capacity: 10, business_active_worker_capacity: 10, business_summary: true, business_status: 'Running', business_production_ratio: 0.9,
  business_profit_today: 620, business_profit_yesterday: 1180, operating_budget: 12600, electricity_consumption_kwh: 29.2, electricity_local_kwh: 9.2, electricity_imported_kwh: 20, electricity_cost: 6, parking_valid_places: 6, dock_usable: 1, dock_bays: 2,
  inventory: [{ name: 'grain', unit: 'kg', amount: 60, daily_input_units: 200 }, { name: 'machinery', unit: 'kg', amount: 5.2, daily_input_units: 2 }, { name: 'packaged_food', unit: 'kg', amount: 1380 }],
};
export const SITE: BuildingInfo = { zone_type: 'commercial', asset_display_name: 'Grocery Store 1', level: 1, under_construction: true, construction_remaining_hours: 9, construction_progress: 0.62, parking_valid_places: 17 };
export const RUIN: BuildingInfo = { ...FACTORY, asset_display_name: 'Machinery Factory 1', broken: true, is_deserted: true, worker_count: 0, garbage_bins: 1, garbage_full: 0, garbage_days: -1 };
/** All that the browser version knows by itself. */
export const BARE: BuildingInfo = { zone_type: 'residential', asset_display_name: 'House 3 Left', parking_valid_places: 1 };
export const BUILDINGS = { HOME, FLATS, FACTORY, SITE, RUIN, BARE };

const house = { id: 21, name: 'House 21', kind: 'residential' }, plant = { id: 5, name: 'Food Processing Factory 1', kind: 'industrial' }, kiosk = { id: 9, name: 'Grocery Kiosk 1', kind: 'commercial' };
export const AINO: AgentInspection = { render_id: 1, name: 'Aino', mode: 'walking', state: 'travelling', age: 34, education: 1, home: house, work: plant, destination: kiosk, path_index: 3, path_length: 9, remaining_m: 513 };
export const EERO: AgentInspection = { ...AINO, render_id: 2, name: 'Eero', mode: 'car', destination: plant, path_index: 6, path_length: 10, remaining_m: 1832 };
export const JARI: AgentInspection = { ...AINO, render_id: 3, name: 'Jari', state: 'in a building', inside: house, trouble: 'no_way', trouble_place: 'Grocery Store 1', remaining_m: 0 };
export const LORRY: AgentInspection = { render_id: 4, name: '', mode: 'car', state: 'travelling', carrier: 'lorry', destination: kiosk, path_index: 4, path_length: 9, remaining_m: 921 };
export const PEOPLE = { AINO, EERO, JARI, LORRY };
