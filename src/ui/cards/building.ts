// SPDX-License-Identifier: GPL-3.0-or-later
/** What a building's card says of it, in the game's words. A row is there only when its figures are. */
import { money, signedCount, signedMoney } from '../economy/figures.ts';
import type { BuildingInfo } from './source.ts';
import { count, CROWD, days, energy, SHELF, short, weight, type Cells, type Ink, type Part, type Telling } from './telling.ts';

/** Food for fewer days than this is marked at home, and an input at work. */
const HOME_LOW = 2, INPUT_LOW = 1;
const INKS: Partial<Record<BuildingInfo['zone_type'], Ink>> = { residential: 'housing', commercial: 'commercial', industrial: 'industrial' };
const KINDS: Partial<Record<BuildingInfo['zone_type'], string>> = { government: 'Public works', healthcare: 'Health', parks: 'Sport and parks', parking: 'Parking', transit: 'Transport' };
const SHOPPING: Record<string, string> = { 'Needs restock': 'Needs a shopping trip', 'Waiting for shopper': 'Waiting for shopper', 'Shopping to store': 'Shopper on the way to the store', 'Shopping returning': 'Shopper on the way home', 'Unresolved shortage': 'Shopping failed' };

const named = (id: string) => { const words = id.replaceAll('_', ' ').toLowerCase(); return id === 'household_supplies' ? 'Groceries' : words.charAt(0).toUpperCase() + words.slice(1); };

export function tellBuilding(b: BuildingInfo): Telling {
  const level = b.level ? `Level ${b.level}` : '', kind = landed(b) || (KINDS[b.zone_type] ?? '');
  const parts = notices(b), empty = !(b.adult_count || b.child_count || b.elder_count || b.worker_count);
  // A site being built holds nobody and nothing yet.
  if (!(b.under_construction && empty)) parts.push(...people(b), ...happiness(b), ...goods(b), ...site(b), ...garbage(b), ...facts(b));
  return { title: b.asset_display_name, subtitle: kind && level ? `${kind}, ${level.toLowerCase()}` : kind + level, ink: INKS[b.zone_type] ?? 'service', parts };
}

const landed = (b: BuildingInfo) => (b.extractor_resource ? `${named(b.extractor_resource)} pit` : b.field_resource === 'logs' ? 'Forestry' : b.field_resource ? 'Farm' : '');

/** Out of use altogether: what it lacks is then no news, so its rows are not marked. */
const dead = (b: BuildingInfo) => Boolean(b.broken || b.economy_broken || b.is_deserted);

function notices(b: BuildingInfo): Part[] {
  const out: Part[] = [], warn = (notice: string) => out.push({ notice, tone: 'warn' });
  if (b.broken) out.push({ notice: 'Its asset pack is missing', tone: 'broken' });
  if (b.economy_broken) out.push({ notice: 'Its economy profile is missing', tone: 'broken' });
  if (b.is_deserted) warn('Deserted');
  if (b.pending_redevelopment) warn(`Rezoned, rebuilt in ${count(b.rezone_grace_days ?? 0, 'day')}`);
  if (b.under_construction) { const share = b.construction_progress ?? 0; out.push({ row: 'Under construction', value: `${count(b.construction_remaining_hours ?? 0, 'hour')} left`, marks: { share }, side: `${Math.round(share * 100)}%` }); }
  if (dead(b)) return out;
  if (b.budget_distress || b.business_status === 'Distressed') warn('Out of money');
  if (b.business_status === 'Storage full') warn('Storage full');
  return out;
}

function people(b: BuildingInfo): Part[] {
  if (b.zone_type === 'residential') {
    if (b.adult_count === undefined) return [];
    const { adult_count: adults, child_count: children = 0, elder_count: elders = 0, household_capacity: homes = 0, household_ages: ages = [] } = b, all = adults + children + elders;
    const more = (b.household_count ?? 0) - ages.length, tip = ages.length ? ['Ages by home', ...ages.map(a => a.join(', ')), ...(more > 0 ? [`and ${more} more`] : [])].join('\n') : '';
    const out: Part[] = [{ row: 'Residents', value: all.toLocaleString('en-US'), ...(all > 0 && all <= CROWD && { marks: { people: [adults, children, elders, 0] } }), ...(homes > 1 && { sideLabel: 'Homes', side: `${b.household_count ?? 0} of ${homes}` }), ...(tip && { tip }) }];
    if (all > CROWD) out.push({ cells: [['Adults', String(adults)], ['Children', String(children)], ['Elders', String(elders)]], ruled: false });
    return out;
  }
  const { worker_count: workers = 0, worker_capacity: jobs = 0 } = b, open = b.business_active_worker_capacity ?? jobs;
  if ((dead(b) && !workers) || (jobs <= 0 && workers <= 0)) return [];
  const short = !dead(b) && open > 0 && workers * 2 < open, none = Math.max(open - workers, 0);
  const note = open < jobs ? `${open} of ${jobs} jobs open${b.business_status === 'Demand-limited' ? ', low demand' : ''}` : '';
  return [{ row: 'Workers', value: open > 0 ? `${workers} of ${open}` : String(workers), ...(workers + none > 0 && workers + none <= CROWD && { marks: { people: [workers, 0, 0, none] } }),
    ...(b.business_production_ratio !== undefined && { sideLabel: 'Output', side: `${Math.round(b.business_production_ratio * 100)}%` }), ...(short && { tone: 'warn' }), ...(note && { note }) }];
}

/** The causes of happiness by the simulation's keys. */
const FELT: Record<string, string> = {
  no_food: 'No food at home', food_aid: 'Lives on food aid', savings_low: 'Savings nearly gone', savings_good: 'Money saved', power_unpaid: 'Unpaid power bill', no_work: 'No work', some_without_work: 'One adult without work',
  little_support: 'Little support from the city', trip_short: 'Short trip to work', trip_long: 'Long trip to work', trip_very_long: 'Very long trip to work', store_near: 'Grocery store near', store_far: 'Grocery store far', no_store: 'No grocery store',
  no_school_place: 'No school place', services_near: 'Services near', smoke: 'Smoke', noise: 'Noise', no_home: 'No home', garbage_left: 'Garbage not collected', dirty_streets: 'Dirty streets', dead_outside: 'Dead not buried in the city',
};

/** How happy its households are and why, the largest cause first. */
function happiness(b: BuildingInfo): Part[] {
  if (b.happiness === undefined) return [];
  const side = ['Falling', '', 'Rising'][(b.happiness_direction ?? 0) + 1], near = b.services_bought === undefined ? '' : ` (${b.services_served} of ${b.services_bought})`;
  return [{ row: 'Happiness', value: String(b.happiness), ...(side && { side }) }, ...(b.happiness_causes ?? []).map(([key, points]) => ({ line: (FELT[key] ?? key) + (key === 'services_near' ? near : ''), value: signedCount(points) })),
    ...(b.happiness_to_rise === undefined ? [] : [{ line: `Needs happiness ${b.happiness_to_rise} to improve`, value: '' }])];
}

/** A household's food, then a business's stocks: what it uses by the days left, the rest by weight. */
function goods(b: BuildingInfo): Part[] {
  const out: Part[] = [], homes = b.household_count ?? 0, off = dead(b);
  if (homes > 0 && b.household_stock_days_avg !== undefined) {
    const left = b.household_stock_days_avg, state = b.household_replenishment_state ?? '', shopping = state === 'Mixed' ? `${count(b.household_replenishment_active ?? 0, 'home')} restocking` : SHOPPING[state];
    const note = [homes > 1 && `Lowest household ${days(b.household_stock_days_min ?? 0).toLowerCase()}`, shopping].filter(Boolean).join('\n');
    out.push({ row: homes > 1 ? 'Supplies, average' : 'Groceries', value: days(left), marks: { stock: 'household_supplies', days: left, full: SHELF }, side: weight(b.household_stock_total ?? 0, 'kg'), ...(left < HOME_LOW && !off && { tone: 'warn' }), ...(note && { note }) });
  }
  const used = off ? [] : (b.inventory ?? []).flatMap(s => (s.daily_input_units ? [{ ...s, a_day: s.daily_input_units, left: s.amount / s.daily_input_units }] : []));
  // The simulation says when inputs hold the business up; the one that runs out first is then marked too.
  const lowest = b.business_status === 'Needs inputs' ? Math.min(...used.map(s => s.left)) : -1;
  for (const s of used) out.push({ row: named(s.name), value: days(s.left), marks: { stock: s.name, days: s.left }, side: weight(s.amount, s.unit), tip: `Uses ${weight(s.a_day, s.unit)} a day`, ...((s.left < INPUT_LOW || s.left === lowest) && { tone: 'warn' }) });
  for (const s of b.inventory ?? []) if ((off || !s.daily_input_units) && s.amount > 0) out.push({ line: named(s.name), value: weight(s.amount, s.unit) });
  return out;
}

/** What is left in a pit, or a farm's field or forest. */
function site(b: BuildingInfo): Part[] {
  const area = (m2 = 0) => `${Math.round(m2).toLocaleString('en-US')} m²`;
  if (b.extractor_resource) {
    if (!b.extractor_has_site) return [{ notice: 'No pit', tone: 'warn' }];
    const { extractor_total_reserve_units: total = 0, extractor_available_reserve_units: left = 0 } = b;
    return [{ row: 'Left in the pit', value: weight(left, 'kg'), marks: { share: total > 0 ? left / total : 0 }, side: `of ${weight(total, 'kg')}`, ...(left <= 0 && !dead(b) && { tone: 'warn' }) }, { line: 'Pit area', value: area(b.extractor_area_m2) }];
  }
  if (!b.field_resource) return [];
  if (!b.field_has_site) return [{ notice: 'No field', tone: 'warn' }];
  const { forest_summary: forest, log_pile: pile } = b;
  return [{ line: forest ? 'Forest area' : `${named(b.field_resource)} field`, value: area(b.field_area_m2) }, ...(forest ? [{ line: 'Yield', value: forest }] : []), ...(pile ? [{ line: 'Log pile', value: pile }] : [])];
}

function garbage(b: BuildingInfo): Part[] {
  if (b.garbage_bins === undefined) return [];
  if (b.garbage_spilled) return [{ row: 'Garbage', value: 'Bin knocked over', tone: 'warn' }];
  const since = b.garbage_days ?? -1;
  return [{ row: 'Garbage', value: `${b.garbage_full ?? 0} of ${b.garbage_bins} bins full`, ...(since >= 0 && { tone: 'warn' }), ...(since > 0 && { note: `Not emptied for ${count(since, 'day')}` }) }];
}

function facts(b: BuildingInfo): Part[] {
  const out: Part[] = [], home = b.zone_type === 'residential', homes = b.household_count ?? 0, cells: [string, string, string?][] = [];
  // Only what is a dollar as printed.
  if (Math.round(b.household_power_arrears ?? 0) > 0) out.push({ line: 'Unpaid power bills', value: money(b.household_power_arrears!), tone: 'warn' });
  // Of several households the mean, and the poorest, which the mean hides.
  if (homes > 1 && b.household_budget_avg !== undefined) out.push({ line: 'Money per household', value: money(b.household_budget_avg), tip: `${money(b.household_budget_total ?? 0)} in all homes` }, { line: 'Poorest household', value: money(b.household_budget_min ?? 0) });
  if (b.business_summary) cells.push(['Today', signedMoney(b.business_profit_today ?? 0)], ['Yesterday', signedMoney(b.business_profit_yesterday ?? 0)]);
  if (!home && b.operating_budget !== undefined) cells.push(['In the bank', money(b.operating_budget)]);
  if (homes === 1 && b.household_budget_avg !== undefined) cells.push(['Money', money(b.household_budget_avg)]);
  if (b.electricity_consumption_kwh !== undefined) cells.push(['Power', energy(b.electricity_consumption_kwh), `Used yesterday for ${money(b.electricity_cost ?? 0)}\n${energy(b.electricity_local_kwh ?? 0)} local, ${energy(b.electricity_imported_kwh ?? 0)} imported`]);
  if (b.parking_valid_places !== undefined) cells.push(['Parking', short(b.parking_valid_places)]);
  if (b.dock_bays !== undefined) { const usable = b.dock_usable ?? b.dock_bays; cells.push(['Loading bays', usable === b.dock_bays ? String(usable) : `${usable} of ${b.dock_bays}`]); }
  if (cells.length) out.push({ cells, ruled: true, ...(home && { wide: [1.35, 1, 0.75] }) } satisfies Cells);
  for (const [what, why] of [['parking places', b.parking_rejected], ['loading bays', b.dock_rejected]] as const) if (why?.length) out.push({ line: `Unusable ${what}`, value: String(why.length), tip: why.join('\n') });
  return out;
}
