// SPDX-License-Identifier: GPL-3.0-or-later
/** The phone in the city: the simulation's one answer turned into its news, what its buttons do, and its button with the light in the top bar. */
import { find } from '../catalogue.ts';
import type { Category } from '../state.ts';
import type { CityNews, Deed, Place } from './source.ts';

type Point = readonly [x: number, y: number, z: number];
type Told<K extends keyof CityNews> = NonNullable<CityNews[K]>;
/** What `get_city_news` answers. */
export interface CityAnswer extends Pick<CityNews, 'money' | 'people' | 'growth' | 'waste_station' | 'burials' | 'schooling'> {
  /** `home_key` is text: its 64 bits do not fit a number. */
  readonly dead: readonly { readonly id: number; readonly home_key: string; readonly at: Point }[];
  readonly streets: readonly { readonly buildings: number; readonly days: number; readonly at: Point }[];
  readonly jams: readonly Point[]; readonly stranded: Omit<Told<'stranded'>, 'junctions'> & { readonly junctions: readonly Point[] };
  readonly closing: Omit<Told<'closing'>, 'at'> & { readonly at: Point } | null; readonly cut_off: { readonly count: number; readonly at: Point } | null; readonly loss: Told<'loss'> | null; readonly shop: Told<'shop'> | null;
}

const MEN = 'Antti Arvo Eero Eino Esa Hannu Heikki Ilkka Jari Jukka Kalle Kari Lauri Mikko Niilo Olavi Onni Otto Pekka Petri Reijo Sami Seppo Tapio Teemu Toivo Tuomas Urho Veikko Ville'.split(' ');
const WOMEN = 'Aila Aino Anneli Eeva Elina Emilia Hanna Helmi Hilkka Iida Inkeri Irma Johanna Kaisa Katri Kerttu Laura Leena Lempi Maija Marjatta Minna Oona Pirkko Ritva Saara Sanni Tuula Venla Vieno'.split(' ');
/** The name of whoever lived in a home: always the same one. */
export const nameOf = (home: number): string => { const names = home % 4 >= 2 ? WOMEN : MEN; return names[(Math.imul(home, 0x9e3779b1) >>> 0) % names.length]!; };

const place = ([x, , z]: Point): Place => ({ x, z });
export function newsOf({ money, people, growth, dead, streets, waste_station, jams, stranded, burials, schooling, closing, cut_off, loss, shop }: CityAnswer): CityNews {
  return {
    money, people, growth, waste_station, burials, schooling, jams: jams.map(place),
    dead: dead.map(d => ({ name: nameOf(d.id), home_key: d.home_key, at: place(d.at) })), streets: streets.map(s => ({ ...s, at: place(s.at) })),
    stranded: { ...stranded, junctions: stranded.junctions.map(place) },
    ...(closing && { closing: { ...closing, at: place(closing.at) } }), ...(cut_off && { cut_off: { ...cut_off, at: place(cut_off.at) } }), ...(loss && { loss }), ...(shop && { shop }),
  };
}

const ITEMS: Partial<Record<Deed, readonly [Category, string]>> = {
  build_footpath: ['roads', 'type:walkway'], build_waste_station: ['buildings', 'a:jateasema'], zone_homes: ['zoning', 'value:home_low'],
  zone_shops_low: ['zoning', 'value:shop_low'], zone_shops_medium: ['zoning', 'value:shop_medium'], zone_shops_high: ['zoning', 'value:shop_high'],
};
/** The vehicles that buttons of the phone put the player into. */
export const WHEELS: Partial<Record<Deed, string>> = { drive_hearse: 'hearse', drive_garbage_truck: 'garbage_truck_18t' };
/** What of the bottom menu a button of the phone takes in hand; nothing while the menu has no such thing to give. */
export function itemFor(deed: Deed): readonly [Category, string] | undefined {
  const at = ITEMS[deed], item = at && find(...at); return item && !item.note ? at : undefined;
}
