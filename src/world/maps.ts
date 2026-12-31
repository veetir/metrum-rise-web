// SPDX-License-Identifier: GPL-3.0-or-later
/** The maps one can play. Each has its files in `public/world/ID/` and its picture for the menu in `public/ui/maps`. The first is the usual one. */
export interface MapEntry { readonly id: string; readonly name: string; readonly km: number }
export const MAPS: readonly MapEntry[] = [
  { id: 'lakeside', name: 'Lakeside', km: 2 },
  { id: 'ridge', name: 'Ridge', km: 4 },
  { id: 'kuopio', name: 'Kuopio', km: 18.4 },
];
