// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The border between the cards and the simulation. Names and units are those of the game's `get_building_info_at`,
 * `get_agent_inspection` and `get_agent_route_lines`. A card shows a row only for what it was given.
 */

export interface Stock { name: string; unit: string; amount: number; /** Used a day; left out for what is only kept. */ daily_input_units?: number }

/** One building. Money is in dollars, power in kWh, shares from 0 to 1. */
export interface BuildingInfo {
  asset_display_name: string;
  /** Any but the first three has the colour of a city service. */
  zone_type: 'residential' | 'commercial' | 'industrial' | 'government' | 'healthcare' | 'parks' | 'parking' | 'transit';
  level?: number;

  broken?: boolean; economy_broken?: boolean; is_deserted?: boolean;
  pending_redevelopment?: boolean; rezone_grace_days?: number;
  under_construction?: boolean; construction_remaining_hours?: number; construction_progress?: number;
  budget_distress?: boolean; business_status?: string;

  adult_count?: number; child_count?: number; elder_count?: number;
  household_count?: number; household_capacity?: number;
  /** The members of up to twelve households, the oldest first. */
  household_ages?: readonly (readonly number[])[];
  /** How happy its households are, 0 to 100, where that goes (-1, 0, 1), and the largest causes as [key, points]; of several households the means. */
  happiness?: number; happiness_direction?: number; happiness_causes?: readonly (readonly [string, number])[];
  /** Of an only household. */ services_served?: number; services_bought?: number;
  /** The happiness it lacks to rise a level. */ happiness_to_rise?: number;
  household_stock_total?: number; household_stock_days_avg?: number; household_stock_days_min?: number;
  household_replenishment_state?: string; household_replenishment_active?: number;
  household_budget_avg?: number; household_budget_total?: number; household_budget_min?: number; household_power_arrears?: number;

  worker_count?: number; worker_capacity?: number; business_active_worker_capacity?: number; business_production_ratio?: number;
  /** The figures of a day's trade are there. */
  business_summary?: boolean; business_profit_today?: number; business_profit_yesterday?: number; operating_budget?: number;
  inventory?: readonly Stock[];

  electricity_consumption_kwh?: number; electricity_local_kwh?: number; electricity_imported_kwh?: number; electricity_cost?: number;
  parking_valid_places?: number; parking_rejected?: readonly string[];
  dock_bays?: number; dock_usable?: number; dock_rejected?: readonly string[];
  /** `garbage_days`: since it lies beside the bins, -1 when none does. */
  /** A mine's or a peat works' pit, in kg. */
  extractor_resource?: string; extractor_has_site?: boolean; extractor_area_m2?: number; extractor_total_reserve_units?: number; extractor_available_reserve_units?: number;
  /** A farm's field or a log landing's forest; its corners, and the building's lasting number to change it by. */
  field_resource?: string; field_has_site?: boolean; field_area_m2?: number; field_polygon?: readonly (readonly [number, number])[]; /** The outlines of all the land it holds. */ land?: readonly (readonly (readonly [number, number])[])[]; building_id?: number; forest_summary?: string; log_pile?: string;
  garbage_bins?: number; garbage_full?: number; garbage_days?: number; garbage_spilled?: boolean;
}

/** A building somebody lives in, works in or goes to. */
export interface PlaceInfo { id: number; name: string; kind: string }

export interface AgentInspection {
  render_id: number;
  /** Their first name; a vehicle has its own words. */
  name: string;
  mode: string; state: string;
  /** What a lorry is; left out for people. */
  carrier?: string;
  /** Whole years, -1 when it is not known. */
  age?: number;
  /** 0 none, 1 secondary, 2 university, -1 when it is not known. */
  education?: number;
  home?: PlaceInfo; work?: PlaceInfo; school?: PlaceInfo; destination?: PlaceInfo; inside?: PlaceInfo;
  path_index: number; path_length: number;
  /** Metres left of the way, from the route's lines. */
  remaining_m: number;
  /** What keeps them from their trip, and the building it is about. */
  trouble?: string; trouble_place?: string;
}
