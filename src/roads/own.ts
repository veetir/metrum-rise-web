// SPDX-License-Identifier: GPL-3.0-or-later
/** The player's own road types: how one is put together, what the simulation says of it, and where the browser keeps them. */
import { KINDS, type Kind, type KindId, type OwnId, type Part, type RoadId } from './kinds.ts';

export type Style = 1 | 2 | 3;
/** Metres each style of median may be wide, and the width it starts with, as in the game. */
export const MEDIANS: Readonly<Record<Style, { name: string; least: number; most: number; first: number }>> = { 1: { name: 'Painted', least: 0.5, most: 2, first: 1 }, 2: { name: 'Grass', least: 2, most: 12, first: 3 }, 3: { name: 'Paving', least: 1, most: 3, first: 2 } };
export const SPEEDS = [20, 30, 40, 50, 60, 70, 80, 100, 120] as const;
/** Lanes one way at most, and how wide sidewalks and paths are; cycling needs the last of these. */
export const LANES = 4, WALK = { least: 2, most: 4 }, PATH = { least: 1.5, most: 5 }, STEP = 0.5, CYCLING = 3.5;

/** One side of a road: no sidewalk has no width. */
export interface Side { wide: number; cycling: boolean; parking: boolean }
/** Seen the way it is drawn: the lanes that come towards are on the left. */
export interface Plan { left: Side; back: number; median: { style: Style; wide: number } | undefined; on: number; right: Side }
export interface OwnType { id: OwnId; name: string; /** A way for walking alone has no lanes. */ path?: { wide: number; cycling: boolean }; road?: Plan; speed: number; zoning: boolean; lights: boolean; /** Lanes for turning, before junctions. */ turns?: { left: boolean; right: boolean } }
/** What the simulation says of a type. */
export interface Verdict { /** Why it cannot be built. */ why: string | null; /** What is wrong with its name. */ misnamed: string | null; called: string | null; widths: number[]; wide: number; price: number | null; upkeep: number | null }

type Told = { kind: 'walk' | 'path'; wide: number; cycling: boolean } | { kind: 'parking' } | { kind: 'lane'; ahead: boolean } | { kind: 'median'; style: Style; wide: number };
/** Its parts from left to right, as the simulation takes them. */
export function partsOf({ path, road }: Pick<OwnType, 'path' | 'road'>): Told[] {
  if (path) return [{ kind: 'path', ...path }];
  if (!road) return [];
  const { left, right, median } = road, walk = ({ wide, cycling }: Side): Told[] => (wide ? [{ kind: 'walk', wide, cycling }] : []), parking = (s: Side): Told[] => (s.parking ? [{ kind: 'parking' }] : []);
  const lanes = (n: number, ahead: boolean) => Array.from({ length: n }, (): Told => ({ kind: 'lane', ahead }));
  return [...walk(left), ...parking(left), ...lanes(road.back, false), ...(median ? [{ kind: 'median' as const, ...median }] : []), ...lanes(road.on, true), ...parking(right), ...walk(right)];
}
/** What the simulation is told of a type. */
export const telling = (t: OwnType) => ({ id: t.id, name: t.name, parts: partsOf(t), speed: t.speed, zoning: t.zoning, lights: t.lights, ...t.turns });

/** A type as the menu, its pictures and the cards have the game's own. */
export function kindOf(t: OwnType, { widths, wide, price }: Pick<Verdict, 'widths' | 'wide' | 'price'>): Kind {
  const told = partsOf(t), parts = told.map((p, i): Part => {
    const part = { wide: widths[i] ?? 0 };
    // Cycling is on the lanes' side of a sidewalk, and on the right of a path.
    if (p.kind === 'walk' || p.kind === 'path') return p.cycling ? { ...part, kind: 'split', ahead: i === 0, ...(p.kind === 'walk' ? { kerbed: true } : {}) } : { ...part, kind: p.kind };
    return p.kind === 'lane' ? { ...part, kind: 'lane', ahead: p.ahead } : p.kind === 'median' ? { ...part, kind: 'median', style: p.style } : { ...part, kind: 'parking' };
  });
  const paved = t.path ? wide : told.reduce((sum, p, i) => sum + (p.kind === 'walk' ? 0 : widths[i] ?? 0), 0), lanes = [t.road?.on ?? 0, t.road?.back ?? 0] as const;
  return { name: t.name, half: paved / 2, walk: Math.max(wide - paved, 0) / 2, shoulder: 0, gravel: false, paint: 0, least: 16, lanes, price: price ?? 0, parts };
}

const KEEP = 'metrum.roads', side = (wide: number): Side => ({ wide, cycling: false, parking: false });
/** A new type to start from: like `from`, one of the game's or the player's. */
export function begun(id: OwnId, path: boolean, from: RoadId = 'street'): OwnType {
  const plain = { id, name: '', speed: 50, zoning: true, lights: true };
  if (path) return { ...plain, path: { wide: CYCLING, cycling: true }, zoning: false };
  const own = types.find(t => t.id === from && t.road); if (own) return { ...structuredClone(own), ...{ id, name: '' } };
  const k: Kind = from in KINDS && KINDS[from as KindId].lanes[0] ? KINDS[from as KindId] : KINDS.street;
  return { ...plain, road: { left: side(k.walk), back: k.lanes[1], median: undefined, on: k.lanes[0], right: side(k.walk) } };
}

let types: OwnType[] = [], kinds = new Map<OwnId, Kind>();
export const owned = (): readonly OwnType[] => types;
/** A road type by its name in the menu; nothing for one of the player's that is no more. */
export const kindBy = (id: RoadId): Kind | undefined => (id in KINDS ? KINDS[id as KindId] : kinds.get(id as OwnId));
/** Every type there is to build with. */
export const roadIds = (): RoadId[] => [...(Object.keys(KINDS) as KindId[]), ...kinds.keys()];
export const freeId = (): OwnId => `own:${types.reduce((most, t) => Math.max(most, Number(t.id.slice(4)) || 0), 0) + 1}`;

const isType = (t: OwnType): boolean => /^own:\d+$/.test(t?.id) && typeof t.name === 'string' && Boolean(t.path ?? (t.road?.left && t.road.right));
export function keptTypes(text: string | null): OwnType[] { try { const all = JSON.parse(text ?? '[]') as OwnType[]; return Array.isArray(all) ? all.filter(isType) : []; } catch { return []; } }
export const load = (): OwnType[] => keptTypes(localStorage.getItem(KEEP));
/** Takes `next` for all the types there are, with what the simulation said of each. */
export function hold(next: readonly OwnType[], verdicts: readonly Verdict[]): void {
  types = [...next]; kinds = new Map(types.flatMap((t, i) => { const v = verdicts[i]; return v && v.why === null ? [[t.id, kindOf(t, v)] as const] : []; }));
}
/** Keeps them in the browser; false when it has no room. */
export function keep(all: readonly OwnType[]): boolean { try { localStorage.setItem(KEEP, JSON.stringify(all)); return true; } catch { return false; } }
