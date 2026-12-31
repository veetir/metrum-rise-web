// SPDX-License-Identifier: GPL-3.0-or-later
/** Everything the bottom menu lists, in the game's order and words. */
import type { MarkKind } from '../play/simmarker.ts';
import { MODELS, modelOf } from '../buildings/site.ts';
import { outer, type Kind, type RoadId } from '../roads/kinds.ts';
import { kindBy, owned } from '../roads/own.ts';
import { SHAPES, type Shape } from '../world/terrain.ts';
import type { PresetId } from '../world/plants.ts';
import { BARE, COVERED, type Paint } from '../world/types.ts';
import type { Planting } from '../play/planting.ts';
import { INK, type Use } from '../zoning/uses.ts';
import type { Category } from './state.ts';

export interface Item {
  key: string; name: string; /** Its name on the strip, where the panel's leans on a heading. */ full?: string;
  shape: 'building' | 'road' | 'small';
  road?: Kind; building?: string; /** What the land gives that it needs. */ land?: string; shapes?: Shape; plants?: Planting; zone?: Use | 'erase'; /** Roads are clicked for their cards. */ edits?: true; /** Opens the window where a road type is made. */ makes?: 'road' | 'path'; /** Set on a road with one click. */ mark?: MarkKind; /** How zoning is done, beside what is in hand. */ by?: 'street' | 'block'; cycling?: true; icon?: string; /** Drawn whole. */ picture?: string; /** Fills the tile. */ photo?: string; ground?: string;
  size?: string; price?: string; removes?: true; unnumbered?: true; cap?: string; /** Said when it is picked and cannot be used. */ note?: string;
}
export interface Group { title?: string; ink?: 'housing' | 'commercial' | 'industrial'; startsLine?: true; items: Item[] }
export interface List { id: string; title: string; icon: string; groups: Group[]; count?: number; /** The line itself is the thing to pick. */ item?: Item }
export interface Page { lists: List[]; height: number }

const money = (n: number) => `$${n.toLocaleString('en-US')}`, whole = (n: number) => String(Math.round(n * 10) / 10);

const road = (id: RoadId): Item => {
  const k = kindBy(id)!;
  return { key: `type:${id}`, name: k.name, shape: 'road', road: k, size: `${whole(outer(k) * 2 - (k.lanes[0] + k.lanes[1] ? 0 : k.shoulder * 2))} m`, price: `$${Number(k.price.toFixed(2))} / m` };
};
const roads: Item[] = (['walkway', 'street', 'avenue', 'oneway', 'oneway2', 'gravel', 'country'] as const).map(road);

const zone = (use: Use | 'erase', name: string, full: string): Item => ({ key: `value:${use}`, name, full, shape: 'small', icon: use, zone: use, ...(use === 'erase' || use === 'keep_empty' ? {} : { ground: INK[use] }) });
const by = (as: 'street' | 'block', name: string): Item => ({ key: `control:${as}`, name, shape: 'small', icon: as, unnumbered: true, by: as });

/** The buildings and their class. A lot costs $25 a square metre. */
const BUILDINGS = [['sairaala_ela', 'healthcare'], ['autopesu', 'government'], ['katuvarikko', 'government'], ['jateasema', 'government'], ['leposyke', 'parks'], ['medium_lot', 'parking'], ['small_lot', 'parking'], ['helipad', 'transit']] as const;
export const CLASS_OF: Partial<Record<string, (typeof BUILDINGS)[number][1]>> = Object.fromEntries(BUILDINGS);
const CLASSES = [['healthcare', 'Health'], ['government', 'Public works'], ['parks', 'Sport and parks'], ['parking', 'Parking'], ['transit', 'Transport']] as const;
const buildings = BUILDINGS.map(([id, kind]) => { const { name, wide, deep } = MODELS[id]!; return { kind, item: { key: `a:${id}`, name, building: id, shape: 'building', photo: `/ui/buildings/${id}.webp`, size: `${wide} × ${deep} m`, price: money(wide * deep * 25) } satisfies Item }; });

const file = (name: string) => name.toLowerCase().replaceAll(',', '').replaceAll(' ', '_');
const shape = (as: Shape): Item => ({ key: `shape:${as}`, name: as[0]!.toUpperCase() + as.slice(1), shape: 'small', icon: as, shapes: as });
const LAND: Record<string, Paint> = { 'Expose rock': { rock: BARE }, 'Cover rock': { rock: COVERED }, 'Mesic forest': { type: 0 }, 'Dry heath': { type: 2 }, 'Rocky forest': { type: 3 }, Lakeshore: { type: 7 }, Meadow: { type: 8 }, Lawn: { type: 12 }, 'Kept lawn': { type: 13 }, Beach: { type: 14 } };
const land = (name: string): Item => ({ key: `land:${file(name)}`, name, shape: 'small', picture: `/ui/land/${file(name)}.svg`, plants: { paint: LAND[name]! } });
const plants = (id: string, title: string, names: string[]): List => ({ id, title, icon: id === 'rocks' ? 'rocks_and_dead_wood' : id, groups: [{ items: names.map(name => ({ key: `plant:${file(name)}`, name, shape: 'small', picture: `/ui/plants/${file(name)}.png`, plants: file(name) === 'hedge' ? { line: 'hedge' } : { preset: file(name) as PresetId } })) }] });

const NEW: Item[] = [{ key: 'new:road', name: 'New road type', shape: 'road', icon: 'new_type', makes: 'road' }, { key: 'new:path', name: 'New walking and cycling path', shape: 'road', cycling: true, makes: 'path' }];

export const PAGES: Record<Category, Page> = {
  roads: { height: 118, lists: [
    { id: 'all', title: 'All', icon: 'roads', groups: [{ items: roads }] },
    { id: 'own', title: 'Your road types', icon: 'own_road', count: 0, groups: [{ items: NEW }] },
    { id: 'junctions', title: 'Junctions and edits', icon: 'junctions', groups: [{ items: [
      { key: 'roundabout', name: 'Roundabout', shape: 'small', icon: 'roundabout', cap: 'O', mark: 'roundabout' },
      { key: 'zebra', name: 'Zebra crossing', shape: 'small', icon: 'zebra', mark: 'zebra' },
      { key: 'edit_road', name: 'Edit roads', shape: 'small', icon: 'edit_road', cap: 'V', edits: true, note: 'Click a road to change it.' }] }] }] },
  zoning: { height: 0, lists: [{ id: 'zones', title: '', icon: 'zoning', groups: [
    { title: 'Zone by', items: [by('street', 'Street'), by('block', 'Block')] },
    { title: 'Housing', ink: 'housing', items: [zone('home_low', 'Low', 'Low Density Housing'), zone('home_medium', 'Medium', 'Medium Density Housing'), zone('home_high', 'High', 'High Density Housing')] },
    { title: 'Commercial', ink: 'commercial', items: [zone('shop_low', 'Low', 'Low Density Commercial'), zone('shop_medium', 'Medium', 'Medium Density Commercial'),
      { key: 'value:shop_high', name: 'High', full: 'High Density Commercial', shape: 'small', icon: 'shop_high', ground: '#1d46a8', note: 'There are no buildings for it yet' }] },
    { title: 'Industrial', ink: 'industrial', items: [zone('industrial', 'Factories', 'Industrial')] },
    { title: ' ', items: [zone('keep_empty', 'Keep empty', 'Keep empty'), zone('erase', 'Erase', 'Erase')] }] }] },
  buildings: { height: 252, lists: [
    { id: 'all', title: 'All', icon: 'buildings', groups: [{ items: buildings.map(b => b.item) }] },
    ...CLASSES.map(([id, title]) => ({ id, title, icon: id, groups: [{ items: buildings.filter(b => b.kind === id).map(b => b.item) }] }))] },
  terrain: { height: 212, lists: [
    { id: 'ground', title: 'Ground', icon: 'terrain', groups: [
      { title: 'Shape', items: SHAPES.map(shape) },
      { title: 'Bedrock', items: ['Expose rock', 'Cover rock'].map(land) },
      { title: 'Land type', startsLine: true, items: ['Mesic forest', 'Dry heath', 'Rocky forest', 'Lakeshore', 'Meadow', 'Lawn', 'Kept lawn', 'Beach'].map(land) }] },
    plants('trees', 'Trees', ['Pine', 'Spruce', 'Birch', 'Aspen', 'Grey alder', 'Rowan', 'Dead tree', 'Mixed forest', 'Scattered trees', 'Young forest']),
    plants('shrubs', 'Shrubs', ['Lilac', 'Spirea', 'Rugosa rose', 'Cotoneaster', 'Mountain pine', 'Juniper']),
    plants('flowers', 'Flowers', ['Peony', 'Lupine', 'Hydrangea', 'Rhododendron', 'Summer flowers']),
    plants('hedges', 'Hedges', ['Hedge']), plants('rocks', 'Rocks and dead wood', ['Rock', 'Stump', 'Fallen trunk']),
    { id: 'remove', title: 'Remove plants', icon: 'uproot', groups: [], item: { key: 'remove', name: 'Remove plants', shape: 'small', icon: 'uproot', removes: true, cap: 'E', plants: { clears: true } } }] },
};

/** A building the simulation can place; its lot is in cells of ten metres. */
export interface Stock { id: string; name: string; class: string; wide: number; deep: number; price: number; icon: string | null; pictured: boolean; resource?: string | null }
const TITLES: Readonly<Record<string, string>> = { healthcare: 'Health', police: 'Police', fire: 'Fire and rescue', education: 'Schools', power: 'Power', water: 'Water', sewage: 'Sewage', waste: 'Waste', government: 'Public works', parks: 'Sport and parks', parking: 'Parking', transit: 'Transport', field: 'Farms', extractor: 'Mines', forest: 'Forestry', none: 'Industry', cemetery: 'Cemeteries' };
const iconOf = (kind: string): string => ({ forest: 'trees', none: 'industrial', cemetery: 'parks' })[kind] ?? kind;
/** Lists what the simulation can place instead of the page's own buildings, in the game's order; one without a model here is left out. */
export function stock(all: readonly Stock[]): void {
  const order = Object.keys(TITLES), rank = (kind: string) => (order.indexOf(kind) + 1) || 99;
  const known = all.filter(s => MODELS[modelOf(s.id)]).sort((a, b) => a.name.localeCompare(b.name)), kinds = [...new Set(known.map(s => s.class))].sort((a, b) => rank(a) - rank(b));
  const of = (kind: string): Item[] => known.filter(s => s.class === kind).map(s => ({ key: `a:${s.id}`, name: s.name, building: s.id, ...(s.resource ? { land: s.resource } : {}), shape: 'building', icon: iconOf(s.class), ...(s.pictured ? { photo: `/ui/buildings/${modelOf(s.id)}.webp` } : {}), size: `${s.wide * 10} × ${s.deep * 10} m`, price: money(s.price) }));
  PAGES.buildings = { height: Math.max(known.length > 6 ? 252 : 130, (kinds.length + 1) * 24 + 12), lists: [{ id: 'all', title: 'All', icon: 'buildings', groups: [{ items: kinds.flatMap(of) }] },
    ...kinds.map(kind => ({ id: kind, title: TITLES[kind] ?? kind, icon: iconOf(kind), groups: [{ items: of(kind) }] }))] };
}

/** Lists the player's own road types as they are now. */
export function ownRoads(): void {
  const list = PAGES.roads.lists.find(l => l.id === 'own')!, all = owned(); list.count = all.length;
  list.groups = [{ items: [...all.map((t): Item => (kindBy(t.id) ? road(t.id) : { key: `type:${t.id}`, name: t.name, shape: 'road', icon: 'own_road', note: 'This road cannot be built' })), ...NEW] }];
}

export const itemsOf = (l: List): Item[] => (l.item ? [l.item] : l.groups.flatMap(g => g.items));
export function find(category: Category, key: string): Item | undefined { return PAGES[category].lists.flatMap(itemsOf).find(i => i.key === key); }
/** The list to show for a pick: the open one when it has it, else the first that does. */
export function listFor(category: Category, open: string | undefined, picked: string | undefined): string {
  const { lists } = PAGES[category], now = lists.find(l => l.id === open), has = (l: List) => itemsOf(l).some(i => i.key === picked);
  if (now && (!picked || has(now))) return now.id;
  return ((picked && lists.find(l => !l.item && has(l))) || now || lists[0]!).id;
}
