// SPDX-License-Identifier: GPL-3.0-or-later
import type { CityNews } from '../../src/ui/phone/source.ts';
/** An invented town where nothing is wrong, and what can go wrong in it. */
export const TOWN: CityNews = {
  money: 248300, people: 1284, dead: [], streets: [], waste_station: false, jams: [], stranded: { walkers: 0, waiting_for_home: 0, junctions: [] }, burials: { no_grave: 0, not_fetched: 0 }, schooling: { children: 0, jobs: 0 },
  growth: {
    residential: { bar: .62, figures: { housing_needed: 31, vacant_homes: 4, free_lots: 9, candidates: 7, selected: 0, queued: 1, constructing: 2 }, notes: [] },
    commercial: { bar: .2, figures: { shops_needed: 2, job_slots: 12, free_lots: 1, candidates: 1 }, notes: ['1 lot is too small for any shop'] }, industrial: { bar: 0, figures: {}, notes: ['Waiting for the first count'] },
  },
};
const at = { x: 0, z: 0 }, dead = (name: string, home_key: string) => ({ name, home_key, at });
export const WRONGS: Readonly<Record<string, Partial<CityNews>>> = {
  death: { dead: [dead('Aino', '12')] }, deaths: { dead: [dead('Aino', '12'), dead('Eino', '40')] }, bins: { streets: [{ buildings: 9, days: 6, at }, { buildings: 5, days: 2, at }, { buildings: 3, days: 1, at }] },
  jam: { jams: [at, at] }, stranded: { stranded: { walkers: 7, waiting_for_home: 1, junctions: [at] } }, homeless: { stranded: { walkers: 0, waiting_for_home: 3, junctions: [] } },
  closing: { closing: { count: 1, name: 'Corner shop', at, cause: 'workers', workers: 2, jobs: 8 } }, cut_off: { cut_off: { count: 150, at } }, loss: { loss: { day: 1240, cost: 'roads' } }, graves: { burials: { no_grave: 2, not_fetched: 1 } }, schooling: { schooling: { children: 18, jobs: 6 } },
  lots: { growth: { ...TOWN.growth, residential: { bar: 1, figures: { housing_needed: 31, vacant_homes: 0, free_lots: 0 }, notes: ['Homes are wanted but no lot is free'] } } }, shop: { shop: { good: 'health_essentials', density: 'low' } },
};
