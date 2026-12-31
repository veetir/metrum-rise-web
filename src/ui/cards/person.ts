// SPDX-License-Identifier: GPL-3.0-or-later
/** What the card of a person or a lorry says: how they travel or where they are, the trip, what is wrong, and their home and work. */
import type { AgentInspection, PlaceInfo } from './source.ts';
import { metres, type Ink } from './telling.ts';

const TRAVEL: Record<string, readonly [string, string]> = { walking: ['On foot', 'trip_foot'], car: ['By car', 'trip_car'], bike: ['By bike', 'trip_bike'], 'bus passenger': ['By bus', 'trip_bus'], 'train passenger': ['By train', 'trip_train'] };
/** By the reason the simulation gives; `%s` is the building. */
const TROUBLES: Record<string, string> = {
  stranded: 'No way home', walks_home: 'Gave up, walking home', no_way: 'No way to %s', no_walk_from_bay: 'No path from the car park', no_free_bay: 'No free parking place',
  no_way_out: 'No way out to the road', no_way_out_of_city: 'No road out of the city', no_way_to_home: 'No road to their new home', no_way_from_dock: 'No road from the loading bay', lost: 'Lost their way',
};
const SCHOOLING = ['None', 'Secondary', 'University'];
const ENDS: Record<string, readonly [string, Ink]> = { residential: ['place_home', 'housing'], commercial: ['place_shop', 'commercial'] };

export interface PersonTelling {
  title: string; subtitle: string;
  /** `mark` stands on the line, `end` at its right end in the colour of the place. */
  trip?: { to: PlaceInfo; left: string; mark: string; end: string; ink: Ink };
  trouble: string; places: [string, PlaceInfo][]; lines: [string, string][];
}

export function tellPerson(a: AgentInspection): PersonTelling {
  const lorry = Boolean(a.carrier), inside = a.state === 'in a building', { destination: to } = a, [mode, mark] = lorry ? ['', 'trip_lorry'] : TRAVEL[a.mode] ?? ['', 'trip_foot'];
  const at = inside && a.inside ? (a.inside.id === a.home?.id ? 'At home' : a.inside.id === a.work?.id ? 'At work' : `At ${a.inside.name}`) : '';
  const out: PersonTelling = {
    title: lorry ? (a.carrier === 'hearse' ? 'Hearse' : 'Lorry') : a.name,
    subtitle: inside ? at : lorry ? (a.carrier === 'hearse' ? 'To the cemetery' : 'Delivery') : a.state === 'moving into the city' ? 'Moving in' : mode,
    trouble: (a.trouble && TROUBLES[a.trouble]?.replace('%s', a.trouble_place || 'there')) || '',
    places: lorry ? [] : ([['Home', a.home], ['Work', a.work], ['School', a.school]] as const).flatMap(([name, p]) => (p ? [[name, p] as [string, PlaceInfo]] : [])), lines: [],
  };
  if (!inside && to) { const [end, ink] = ENDS[to.kind] ?? ['place_work', 'industrial']; out.trip = { to, left: a.remaining_m > 0 ? metres(a.remaining_m) : '', mark, end, ink }; }
  if (!lorry && (a.age ?? -1) >= 0) out.lines.push(['Age', String(a.age)]);
  if (!lorry && (a.education ?? -1) >= 0) out.lines.push(['Schooling', SCHOOLING[a.education!]!]);
  return out;
}

/** How much of the way is behind them. Nobody knows where a trip began, so its length is judged once, and the line never goes back. */
export class Way {
  share = 0;
  private of = ''; private long = 0;
  follow(a: AgentInspection): number {
    const of = `${a.render_id} ${a.destination?.id}`, left = a.remaining_m;
    if (of !== this.of) { this.share = 0; if (left > 0) { this.of = of; this.long = left / (1 - Math.min(a.path_index / Math.max(a.path_length, 1), 0.95)); } }
    if (left > 0) this.share = Math.max(this.share, Math.min(Math.max(1 - left / this.long, 0), 1));
    return this.share;
  }
}
