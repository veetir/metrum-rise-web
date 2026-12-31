// SPDX-License-Identifier: GPL-3.0-or-later
/** What the game calls the people and places of a job (drive_taxi.gd). */
const MEN = 'Antti Arvo Eero Eino Esa Hannu Heikki Ilkka Jari Jukka Kalle Kari Lauri Mikko Niilo Olavi Onni Otto Pekka Petri Reijo Sami Seppo Tapio Teemu Toivo Tuomas Urho Veikko Ville'.split(' ');
const WOMEN = 'Aila Aino Anneli Eeva Elina Emilia Hanna Helmi Hilkka Iida Inkeri Irma Johanna Kaisa Katri Kerttu Laura Leena Lempi Maija Marjatta Minna Oona Pirkko Ritva Saara Sanni Tuula Venla Vieno'.split(' ');
const FOOD = ['grocery', 'kiosk', 'grill', 'pizz', 'kebab', 'restaurant', 'cafe', 'bakery', 'food'];
export const mixed = (id: number): number => { let h = id | 0; h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); return (h ^ (h >>> 16)) >>> 0; };
export const isWoman = (kind: number): boolean => kind >= 2;
/** The name someone keeps by their number. */
export const nameOf = (id: number, kind: number): string => { const names = isWoman(kind) ? WOMEN : MEN; return names[mixed(id) % names.length]!; };
/** A building's name without what tells its variants apart. */
export function placeName(place: string, home: string): string {
  if (home) return home === 'own' ? 'Home' : "A friend's home";
  return place.replace(/^Small /, '').replace(/( (Left|Right|\d+))+$/, '') || 'Across town';
}
/** The same after "to". */
export const midLine = (place: string): string => ['Home', "A friend's home", 'Across town'].includes(place) ? place.toLowerCase() : place;
export const sellsFood = (place: string): boolean => FOOD.some(w => place.toLowerCase().includes(w));
export const distance = (metres: number): string => metres < 995 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`;
