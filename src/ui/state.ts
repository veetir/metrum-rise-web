// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What the bottom menu has open and what is picked, without any drawing.
 *
 * A category opens on its panel with nothing picked. Picking leaves the strip; "Show all" or the category again brings
 * the panel back with the pick still in hand; the category once more, or the cross, closes the menu. Esc and a right
 * click put down the pick and bring the panel back; Esc again closes it.
 */
export type Category = 'roads' | 'zoning' | 'buildings' | 'terrain';
export type Entry = Category | 'bulldoze';

export interface Open { readonly category?: Category; /** The panel, not the strip. */ readonly full: boolean; readonly picked?: string; readonly bulldoze: boolean }
export const CLOSED: Open = { full: false, bulldoze: false };

/** A click on the bar, or its key. */
export function press(s: Open, id: Entry): Open {
  if (id === 'bulldoze') return s.bulldoze ? CLOSED : { full: false, bulldoze: true };
  if (s.category !== id) return { category: id, full: true, bulldoze: false };
  return s.full ? CLOSED : { ...s, full: true };
}
export const pick = (category: Category, key: string): Open => ({ category, picked: key, full: false, bulldoze: false });
/** A tool's own key: takes it up, or puts it away with the menu when it is in hand. */
export const toggle = (s: Open, category: Category, key: string): Open => (s.picked === key ? CLOSED : pick(category, key));
export const showAll = (s: Open): Open => (s.category ? { ...s, full: true } : s);
/** Esc or a right click: the pick is put down, then the panel closes. */
export const back = (s: Open): Open => (s.picked && s.category ? { category: s.category, full: true, bulldoze: false } : CLOSED);
