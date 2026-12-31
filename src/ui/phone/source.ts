// SPDX-License-Identifier: GPL-3.0-or-later
/** What the phone tells, worked out from the city's figures, and when it rings. The rules are the game's (city_to_do.gd, city_ring.gd). Draws nothing. */
export interface Place { readonly x: number; readonly z: number }
export type Zone = 'residential' | 'commercial' | 'industrial';
export type Figure = 'housing_needed' | 'shops_needed' | 'jobs_needed' | 'vacant_homes' | 'job_slots' | 'free_lots' | 'candidates' | 'selected' | 'queued' | 'constructing';
/** `bar` runs from 0 to 1. Without figures nothing has been counted yet. */
export interface Growth { readonly bar: number; readonly figures: Readonly<Partial<Record<Figure, number>>>; readonly notes: readonly string[] }
/** One moment of the city, in the words of the simulation. */
export interface CityNews {
  readonly money: number; readonly people: number; readonly growth: Readonly<Record<Zone, Growth>>;
  readonly dead: readonly { readonly name: string; readonly home_key: string; readonly at: Place }[];
  /** Streets with bins too full, the worst first. */
  readonly streets: readonly { readonly buildings: number; readonly days: number; readonly at: Place }[];
  readonly waste_station: boolean;
  /** Junctions where traffic is locked, and those where people on foot cannot get on. */
  readonly jams: readonly Place[]; readonly stranded: { readonly walkers: number; readonly waiting_for_home: number; readonly junctions: readonly Place[] };
  readonly burials: { readonly no_grave: number; readonly not_fetched: number };
  readonly schooling: { readonly children: number; readonly jobs: number };
  readonly closing?: { readonly count: number; readonly name: string; readonly at: Place; readonly cause: 'workers' | 'inputs' | 'customers' | 'costs'; readonly workers: number; readonly jobs: number };
  /** Adults without a job whom no way on foot leads to jobs they could have. */ readonly cut_off?: { readonly count: number; readonly at: Place };
  readonly loss?: { readonly day: number; readonly cost: keyof typeof COSTS };
  readonly shop?: { readonly good: string; readonly density: 'low' | 'medium' | 'high' };
}
/** In the order they are listed. */
export const KINDS = ['dead', 'jam', 'stranded', 'closing', 'cut_off', 'loss', 'bins', 'graves', 'hearses', 'school', 'jobs', 'lots', 'shops'] as const;
export type Kind = typeof KINDS[number];
export type Deed = 'drive_hearse' | 'drive_garbage_truck' | 'build_waste_station' | 'build_cemetery' | 'build_school' | 'zone_homes' | 'zone_shops_low' | 'zone_shops_medium' | 'zone_shops_high' | 'open_economy' | 'build_footpath';
/** `who`: of whom it tells, where another one is news again. */
export interface Row { readonly kind: Kind; readonly title: string; readonly detail: string; readonly at?: Place; readonly who?: readonly string[]; readonly deed?: { readonly text: string; readonly does: Deed } }

const BINS_DAYS = 2, FEWEST_JOBS = 5, LONGEST_NAME = 13;
const CAUSES = { inputs: 'Short of supplies', customers: 'Too few customers', costs: 'Costs more than it earns' };
const COSTS = { electricity: 'electricity', roads: 'road upkeep', wages: 'wages', pensions: 'pensions', unemployment: 'unemployment', children: 'child benefits', food_aid: 'food aid' };
const WANTED: Readonly<Record<string, string>> = { household_supplies: 'a food shop', health_essentials: 'a pharmacy', personal_services: 'a barber', health_care: 'a health centre', car_services: 'a car service' };
export const grouped = (n: number) => Math.round(n).toLocaleString('en-US').replace('-', '−');
export const counted = (n: number, one: string, many = `${one}s`) => `${grouped(n)} ${n === 1 ? one : many}`;

/** One row for each kind of thing the player can act on, never one for each house. */
export function rowsOf(c: CityNews): Row[] {
  const { dead: [first], closing, cut_off, loss, shop, stranded, burials, schooling } = c, rows: Row[] = [], cemetery = { text: 'Build a cemetery', does: 'build_cemetery' } as const, school = { text: 'Build a school', does: 'build_school' } as const;
  if (first) rows.push({ kind: 'dead', title: `${first.name} has died`, detail: c.dead.length === 1 ? 'Waiting to be fetched' : `${c.dead.length} waiting to be fetched`, at: first.at, who: c.dead.map(d => d.home_key), deed: { text: 'Drive the hearse', does: 'drive_hearse' } });
  if (c.jams[0]) rows.push({ kind: 'jam', title: 'Traffic is stuck', detail: `At ${counted(c.jams.length, 'junction')}`, at: c.jams[0] });
  const need = stranded.waiting_for_home > 0 && `${counted(stranded.waiting_for_home, 'needs', 'need')} a home`, place = stranded.junctions[0];
  if (place) rows.push({ kind: 'stranded', title: `${stranded.walkers} can't get home`, detail: `At ${counted(stranded.junctions.length, 'junction')}${need ? `, ${need}` : ''}`, at: place });
  else if (need) rows.push({ kind: 'stranded', title: need, detail: 'Waiting on the road' });
  if (closing) {
    const why = closing.cause !== 'workers' ? CAUSES[closing.cause] : closing.workers === 0 ? 'No workers' : `Only ${closing.workers} of ${closing.jobs} workers`;
    rows.push({ kind: 'closing', at: closing.at, ...(closing.count > 1 ? { title: `${closing.count} businesses may close`, detail: `One: ${why.toLowerCase()}` } : { title: `${closing.name.length > LONGEST_NAME ? 'A business' : closing.name} may close`, detail: why }) });
  }
  if (cut_off && cut_off.count >= FEWEST_JOBS) rows.push({ kind: 'cut_off', title: `${cut_off.count} people can't get to work`, detail: 'No way there on foot', at: cut_off.at, deed: { text: 'Build a footpath', does: 'build_footpath' } });
  if (loss) rows.push({ kind: 'loss', title: `Losing $${grouped(loss.day)} a day`, detail: `Biggest cost: ${COSTS[loss.cost]}`, deed: { text: 'Open Economy', does: 'open_economy' } });
  const full = c.streets.filter(s => s.days >= BINS_DAYS);
  if (full[0]) rows.push({ kind: 'bins', title: 'Bins overflowing', detail: `${counted(full.reduce((all, s) => all + s.buildings, 0), 'building')}, up to ${full[0].days} days`, at: full[0].at,
    deed: c.waste_station ? { text: 'Drive the garbage truck', does: 'drive_garbage_truck' } : { text: 'Build a waste station', does: 'build_waste_station' } });
  if (burials.no_grave > 0) rows.push({ kind: 'graves', title: 'No free graves', detail: `${burials.no_grave} buried outside the city`, deed: cemetery });
  if (burials.not_fetched > 0) rows.push({ kind: 'hearses', title: 'Too few hearses', detail: `${burials.not_fetched} not fetched in time`, deed: cemetery });
  if (schooling.children > 0) rows.push({ kind: 'school', title: 'Too few schools', detail: `${schooling.children} without a place`, deed: school });
  if (schooling.jobs >= FEWEST_JOBS) rows.push({ kind: 'jobs', title: `${schooling.jobs} jobs stay empty`, detail: 'Nobody has the schooling', deed: school });
  const { housing_needed: wanted = 0, free_lots: lots = 1 } = c.growth.residential.figures;
  if (wanted > 0 && lots === 0) rows.push({ kind: 'lots', title: 'No free lots for homes', detail: `${counted(wanted, 'home')} wanted`, deed: { text: 'Zone homes', does: 'zone_homes' } });
  if (shop) rows.push({ kind: 'shops', title: `People want ${WANTED[shop.good] ?? 'more shops'}`, detail: 'No free lots for shops', deed: { text: 'Zone shops', does: `zone_shops_${shop.density}` } });
  return rows;
}

/** What a zone's row says under its name. */
export function zoneLine(zone: Zone, { figures: f }: Growth): string {
  const free = f.free_lots !== undefined && counted(f.free_lots, 'free lot');
  const said = zone === 'residential' ? [f.housing_needed !== undefined && `${grouped(f.housing_needed)} wanted`, f.vacant_homes !== undefined && `${grouped(f.vacant_homes)} vacant`]
    : zone === 'commercial' ? [f.shops_needed !== undefined && `${grouped(f.shops_needed)} needed`, free] : [f.jobs_needed !== undefined && `${counted(f.jobs_needed, 'job')} needed`, free];
  return said.filter(Boolean).join(', ') || 'Not counted yet';
}

/** Wishes, which can wait until the player looks. */
export const SILENT: ReadonlySet<Kind> = new Set<Kind>(['lots', 'shops']);
const APART = 60, AGAIN = 600, SETTLE = 10;
/** Says when the phone rings: for a new kind of thing, or somebody else who died, seldom enough that it never nags. Times are real seconds. */
export class Ringer {
  /** The kinds with something new when it last heard, rung for or not. */
  readonly fresh = new Set<Kind>();
  private known = new Map<Kind, readonly string[]>(); private readonly rang = new Map<Kind, number>(); private last = -Infinity; private quiet = 0;
  /** A city was loaded: what it has to do already is no news. */
  settle(now: number): void { this.known.clear(); this.fresh.clear(); this.quiet = now + SETTLE; }
  /** The kind to ring for. What comes while it may not ring is not made up for; only what comes right after another ring waits. */
  hear(rows: readonly Row[], may: boolean, now: number): Kind | undefined {
    const known = new Map<Kind, readonly string[]>(); let ringing: Kind | undefined; this.fresh.clear();
    for (const { kind, who = [] } of rows) {
      const had = this.known.get(kind), news = (!had || who.some(w => !had.includes(w))) && !SILENT.has(kind) && now >= this.quiet;
      known.set(kind, who); if (!news) continue;
      this.fresh.add(kind);
      if (!may || now - (this.rang.get(kind) ?? -Infinity) < AGAIN) continue;
      if (now - this.last < APART) { if (had) known.set(kind, had); else known.delete(kind); continue; }
      this.rang.set(kind, now); ringing ??= kind;
    }
    this.known = known; if (ringing) this.last = now; return ringing;
  }
}
