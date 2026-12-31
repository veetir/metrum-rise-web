// SPDX-License-Identifier: GPL-3.0-or-later
/** The building sites of the city: what stands on each follows the work, and its machines and vehicles go about it. */
import type * as THREE from 'three/webgpu';
import makes from '../../made/makes.json' with { type: 'json' };
import type { BuildingsView, Leaning } from '../render/buildings.ts';
import type { CarsView } from '../render/cars.ts';
import type { PeopleView } from '../render/people.ts';
import type { Shades } from '../render/shades.ts';
import type { SitesView } from '../render/sites.ts';
import type { Street } from '../render/street.ts';
import type { Building } from '../buildings/site.ts';
import type { Mouth } from '../drive/sand.ts';
import { body, crew, craneRests, cutAt, hasWalls, isRoofed, machines, plansOf, solids, still, S, vehicles, type Hire, type Place, type Plan } from './sites.ts';

/** One that is being built. `worked` of the `takes` hours were done when the simulation told so, at `told` on its clock. */
export interface Rising extends Building { worked: number; takes: number; told: number; /** Which of its plans it follows. */ form: number }
interface Site { at: Rising; place: Place; plan: Plan | undefined; /** Middle and size of the lot. */ lot: readonly number[]; top: number; share: number; tier: number; step: number; night: boolean; name: string }

/** Metres to where a site is drawn finer, and how much farther it stays so. */
const TIERS = [120, 350] as const, STAYS = 10;
/** What stands is worked out anew this often at most, in seconds, and when a site has come this share further. */
const PAUSE = 0.5, STEPS = 200;
/** Metres to which machines and people are at work, and how many sites have people. */
/** Metres from a vehicle's middle to its axles. */
const AXLE = 1.4, WORKS = 1200, CREWS = 60, CREWED = 4;
const VAN = ['panel_van_large', 'van_small_glazed'].map(name => makes.makes.findIndex(m => m.name === name)), CARS = ['estate_compact', 'hatchback_small', 'sedan_compact', 'suv_compact'].map(name => makes.makes.findIndex(m => m.name === name));
/** The lamp post's two floods, in its own directions. */
export const FLOOD = -1000, FLOODS = [-0.37, 0.37].map(x => ({ x, y: 6.2, z: 0.4, range: 26, mean: 1.1 }));

export interface SiteViews { sites: SitesView; cut: BuildingsView; cars: CarsView; people: PeopleView; shades: Shades; street: Street }

export class Sites {
  /** Hears where something that stands on a site has changed, metres. */ touched: (area: [number, number, number, number]) => void = () => {}; /** The vehicles parked on each. */ parked: Map<string, Float32Array> = new Map();
  private list: Site[] = []; private readonly plans = new Map<string, readonly Plan[]>(); private readonly asked = new Set<string>();
  private readonly views: SiteViews;
  private dirty = false; private waited = PAUSE; private swung = 0; private digs = 0; private night = false; private moving = false;
  private readonly ground: Place['ground'];
  constructor(views: SiteViews, ground: Place['ground']) { this.views = views; this.ground = ground; }

  /** All that are being built, and how wide and deep each is with its height. */
  show(all: readonly Rising[], sizeOf: (type: string) => { wide: number; deep: number; top: number }): void {
    const before = new Map(this.list.map(s => [s.at.uid, s]));
    this.list = all.map(at => {
      const had = before.get(at.uid); before.delete(at.uid); if (had && had.at.type === at.type && had.at.x === at.x && had.at.z === at.z && had.at.yaw === at.yaw) { had.at = at; return had; }
      if (had) this.leave(had);
      this.ask(at.type); const { wide, deep, top } = sizeOf(at.type), { x, z, yaw, level: y, uid } = at;
      return { at, place: { x, y, z, yaw, key: Math.imul(uid % 2 ** 32, 2654435761) >>> 0, ground: this.ground }, plan: this.plans.get(at.type)?.[at.form], lot: [0, 0, wide, deep], top, share: 0, tier: 3, step: -1, night: false, name: `site ${uid}` };
    });
    for (const gone of before.values()) this.leave(gone); this.dirty = true;
  }
  has(uid: number): boolean { return this.list.some(s => s.at.uid === uid); }
  /** Middle and half size, in the world's directions, of what stands on sites around a place. */
  *walls(x: number, z: number, reach: number): Generator<{ site: Place; box: readonly number[] }> {
    for (const { plan, place, share } of this.list) if (plan && Math.hypot(place.x - x, place.z - z) < reach + Math.hypot(plan.lot[2]!, plan.lot[3]!) / 2) for (const box of solids(plan, share)) yield { site: place, box };
  }
  /** The gate of each, in the middle of its street side. */
  *mouths(): Generator<Mouth> {
    for (const { plan, place: { x, z, yaw }, share } of this.list) { if (!plan) continue; const [left, right] = plan.sides as [number[], number[]], u = (left[0]! + right[0]!) / 2, v = left[1]! + left[3]!, c = Math.cos(yaw), s = Math.sin(yaw); yield { x: x + u * c + v * s, z: z - u * s + v * c, outX: s, outZ: c, share }; }
  }
  private ask(type: string): void {
    if (this.asked.has(type)) return; this.asked.add(type);
    fetch(`/sites/${type}.bin`).then(async r => { if (!r.ok) throw new Error(r.statusText); this.plans.set(type, plansOf(await r.arrayBuffer())); for (const s of this.list) if (s.at.type === type) { s.plan = this.plans.get(type)?.[s.at.form]; s.step = -1; } })
      .catch((e: unknown) => { this.asked.delete(type); console.error(`The building site of ${type} did not load`, e); });
  }
  private leave({ name, place, lot }: Site): void {
    const { views: { cars, street }, parked } = this, far = Math.hypot(lot[2]!, lot[3]!) / 2; cars.park(name); parked.delete(name); street.grid.put(name, NONE, true); this.touched([place.x - far, place.z - far, place.x + far, place.z + far]);
  }

  /** `hours`: the city's clock. `running`: the seconds in which the city went on. */
  step(eye: THREE.Vector3, hours: number, seconds: number, running: number): void {
    if (!this.list.length && !this.dirty) return;
    const hour = hours % 24, night = hour < 6 || hour >= 21; if (night !== this.night) { this.night = night; this.dirty = true; }
    this.waited += seconds;
    if (this.waited >= PAUSE || this.dirty) {
      for (const s of this.list) {
        const share = Math.min((s.at.worked + Math.max(hours - s.at.told, 0)) / s.at.takes, 0.999), step = Math.floor(share * STEPS), far = Math.hypot(s.place.x - eye.x, s.place.y - eye.y, s.place.z - eye.z);
        let tier = 0; while (tier < 2 && far > TIERS[tier]! + (s.tier <= tier ? STAYS : 0)) tier++;
        if (step !== s.step || tier !== s.tier) { if (step !== s.step) this.settle(s, share, step); s.tier = tier; this.dirty = true; }
      }
      if (this.dirty) this.stand(); this.waited = 0;
    }
    if (!night) this.digs += running; if (!night || !craneRests(this.swung)) this.swung += running;
    this.work(eye);
  }
  /** What a site has besides what is drawn as part of it: its vehicles, its lamp, and what is in the way. */
  private settle(s: Site, share: number, step: number): void {
    s.share = share; s.step = step; const { plan, place, name } = s, { views: { cars, street }, parked } = this; if (!plan) return; s.lot = plan.lot; s.top = plan.top;
    const at = place, c = Math.cos(at.yaw), d = Math.sin(at.yaw), stood = vehicles(plan, share, this.night), rows = new Float32Array(stood.length * 7);
    stood.forEach(({ at: [x, , z, turn], van, n }, i) => {
      const pick = (at.key >>> n * 5 & 31), wx = at.x + x! * c + z! * d, wz = at.z - x! * d + z! * c, h = at.yaw + turn!, axle = (by: number) => at.ground(wx + Math.sin(h) * by, wz + Math.cos(h) * by), nose = axle(AXLE), tail = axle(-AXLE);
      rows.set([wx, (nose + tail) / 2, wz, h, Math.atan2(nose - tail, 2 * AXLE), van ? VAN[pick % VAN.length]! : CARS[pick % CARS.length]!, van ? 0 : pick], i * 7);
    });
    cars.park(name, rows); if (rows.length) parked.set(name, rows); else parked.delete(name);
    const lamps = share < 0.92 ? plan.things.filter(t => t.is === 'lamp') : [], lit = new Float32Array(lamps.length * 16);
    lamps.forEach(({ at: [x, , z, turn] }, i) => { const g = Math.cos(at.yaw + turn!), h = Math.sin(at.yaw + turn!); lit.set([g, 0, h, at.x + x! * c + z! * d, 0, 1, 0, at.ground(at.x + x! * c + z! * d, at.z - x! * d + z! * c), -h, 0, g, at.z - x! * d + z! * c, FLOOD], i * 16); });
    street.grid.put(name, lit, true); const far = Math.hypot(plan.lot[2]!, plan.lot[3]!) / 2; this.touched([at.x - far, at.z - far, at.x + far, at.z + far]);
  }
  private stand(): void {
    this.dirty = false; const { sites, cut } = this.views, walls: Leaning[] = [];
    for (const s of this.list) {
      if (s.night !== this.night) { s.night = this.night; this.settle(s, s.share, s.step); }
      still(sites.put, s.plan, s.place, s.share, s.tier); sites.bare(s.place, s.lot, s.share, s.tier ? 3 : 1);
      if (hasWalls(s.share)) walls.push({ ...s.at, rise: isRoofed(s.share) ? 1e6 : s.at.level + cutAt(s.top, s.share), stretch: 1 });
    }
    sites.done(false); sites.bared(); cut.show(walls);
  }
  private key = 0;
  /** Ids below nought are nobody of the simulation's. */
  private readonly hire: Hire = (n, x, y, z, turn, gone, pace) => { const { key, views: { people, sites } } = this, id = -1 - (key >>> 8 & 1023) * 4 - n, h = HATS[(key >>> 5) % HATS.length]!; people.work(id, x, y, z, turn, gone, pace, (key + n) & 1); sites.put(S.hard_hat, x, y + people.tall(id), z, turn, 1, 1, 1, 0, h, 1); };
  private work(eye: THREE.Vector3): void {
    const { sites, shades } = this.views; let crews = 0, any = false;
    for (const s of this.list) {
      const { plan, place, share } = s; if (!plan || s.step < 0) continue; const far = Math.hypot(place.x - eye.x, place.y - eye.y, place.z - eye.z); if (far > WORKS) continue;
      any = true; machines(sites.put, plan, place, share, s.tier, this.digs, this.swung);
      if (far < 420) { const at = body(plan, place, share, this.digs); if (at) shades.add(at[0], at[1], at[2], at[3], 2.5 * at[4], 2.9 * at[4], 4.2 * at[4], 0, 1, -0.9, 0.5, 0.25); }
      if (far < CREWS && crews < CREWED) { crews++; this.key = place.key; crew(sites.put, this.hire, plan, place, share, this.night, this.digs); }
    }
    if (any || this.moving) sites.done(true); this.moving = any;
  }
}
const NONE = new Float32Array(0), HATS = [[0.62, 0.62, 0.57], [0.77, 0.45, 0.02], [0.05, 0.11, 0.21]] as const;
