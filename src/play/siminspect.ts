// SPDX-License-Identifier: GPL-3.0-or-later
/** Cards filled by the simulation: a click opens that of the person, the car, the building or the road under the pointer. */
import * as THREE from 'three/webgpu';
import { hit, offLot, type Building } from '../buildings/site.ts';
import { tellBuilding } from '../ui/cards/building.ts';
import { Card } from '../ui/cards/card.ts';
import { JunctionCard } from '../ui/cards/junction_card.ts';
import { RoadCard } from '../ui/cards/road_card.ts';
import { PersonCard } from '../ui/cards/person_card.ts';
import type { AgentInspection, BuildingInfo, PlaceInfo } from '../ui/cards/source.ts';
import { CLASS_OF } from '../ui/catalogue.ts';
import type { Sim } from '../sim/sim.ts';
import type { Overlook } from './overlook.ts';
import { HANDHELD } from '../ui/handheld.ts';
import { middle } from './lanes.ts';
import { SimJunction, type Meeting } from './simjunction.ts';
import { lookOf, SimRoad, type Told } from './simroad.ts';
import type { At } from './tape.ts';
import type { LandLight } from '../render/land_light.ts';
import type { SimCity } from './simcity.ts';
import type { Tape } from './tape.ts';

/** Seconds between two questions about an open card, and how near a click must be to somebody, as in the game: a share of the distance, within bounds. */
const EVERY = 0.5, NEAR = 0.015, LEAST = 3, MOST = 15;
/** Pixels round a lane's arrow that a click or a thumb may be off, and the least a lane is wide on the screen when its junction is chosen; metres of a lane; seconds the card finds its place beside the junction as the view comes nearer. */
const REACH = HANDHELD ? 30 : 18, BROAD = HANDHELD ? 30 : 22, LANE = 3.5, SETTLES = 0.8;
type Spot = readonly [number, number];
type Agent = Omit<AgentInspection, 'name'> & { at: readonly [number, number, number] };
/** The simulation's words for what the page has other colours for. */
const ZONES: Record<string, BuildingInfo['zone_type']> = { residential: 'residential', commercial: 'commercial', office: 'commercial', mixed: 'commercial', industrial: 'industrial', industry: 'industrial' };

export class SimInspector {
  private card: Card | undefined; private person: { card: PersonCard; id: number; follows: boolean } | undefined; private building: Building | undefined; private road: { card: RoadCard; of: SimRoad } | undefined; private junction: SimJunction | undefined;
  /** Only roads are clicked. */ roads = false; /** The player wants to change a field: its building's number and its corners. */ change: (id: number, corners: readonly Spot[]) => void = () => {};
  /** What the player did, for its sound. */ deed: (sound: string) => void = () => {};
  private since = 0; private asking = false; private readonly place = new THREE.Vector3(); private readonly goal = new THREE.Vector3(); private readonly spot = new THREE.Vector3(); private readonly lane = new THREE.Vector3(); private besideX = 0; private besideY = 0; private settles = 0;
  private readonly sim: Sim; private readonly city: SimCity; private readonly view: Overlook; private readonly tape: Tape; private readonly camera: THREE.PerspectiveCamera; private readonly light: LandLight;
  constructor(sim: Sim, city: SimCity, view: Overlook, tape: Tape, camera: THREE.PerspectiveCamera, light: LandLight) { this.sim = sim; this.city = city; this.view = view; this.tape = tape; this.camera = camera; this.light = light; }

  /** Opens the card of what is at a point of the screen, -1 to 1 both ways; the same building again, or bare ground, closes it. */
  async click(x: number, y: number): Promise<void> {
    if (this.junction?.tap(this.seen, ...pixels(x, y), REACH)) return;
    const on = this.view.pick(x, y), { buildings } = this.city, ray = this.view.ray(x, y), wall = this.roads ? undefined : hit(buildings, ...ray, 0.6), was = this.building, edge = this.road?.of.road.edge, node = this.junction?.meeting.junction; this.close();
    if (!wall && on && !this.roads) {
      const near = Math.min(Math.max(on.distanceTo(this.camera.position) * NEAR, LEAST), MOST), id = await this.sim.ask<number | null>('pick_debug_agent', on.x, on.z, near);
      if (id !== null) { this.openPerson(id); return; }
    }
    const at: Spot = [((x + 1) / 2) * innerWidth, ((1 - y) / 2) * innerHeight], road = wall ? null : await this.sim.ask<Told | Meeting | null>('edge_at', ...ray[0], ...ray[1]);
    if (road && 'junction' in road) { if (road.junction !== node) this.openJunction(road, on); return; }
    if (road) { if (road.edge !== edge) this.openRoad(road, at, on); return; }
    if (this.roads) return;
    const b = wall ?? (on && buildings.find(o => offLot(o, on.x, on.z) === 0));
    if (b && b.uid !== was?.uid) await this.openBuilding(b, at);
  }
  close(): void { this.card?.close(); }
  /** The pointer is over a point of the screen, or has left it. True when a click there would do something to a lane. */
  hover(to: readonly [number, number] | undefined): boolean { return Boolean(this.junction && (to ? this.junction.over(this.seen, ...pixels(...to), REACH) : this.junction.over(this.seen, NaN, NaN, 0))); }
  /** Where a place is on the screen, in pixels. */
  private readonly seen = ([x, z, y]: At): readonly [number, number] | undefined => { const p = this.lane.set(x, y ?? this.view.pivot.y, z).project(this.camera); return p.z < 1 ? pixels(p.x, p.y) : undefined; };
  /** Pixels of a metre at the place looked at. */
  private get fine(): number { return innerHeight / (2 * this.view.far * Math.tan(this.camera.fov * Math.PI / 360)); }

  private standing(x: number, z: number): Building | undefined { return this.city.buildings.find(o => Math.hypot(o.x - x, o.z - z) < 1); }
  /** Opens the card of the building whose middle is there. */
  async openAt(x: number, z: number): Promise<void> { const b = this.standing(x, z); if (!b || b.uid === this.building?.uid) return; this.close(); const p = this.seen([b.x, b.z, b.level]); if (p) await this.openBuilding(b, p); }

  private async openBuilding(b: Building, [px, py]: Spot): Promise<void> {
    const info = await this.ask(b); if (!info || this.card) return;
    this.building = b; this.place.set(b.x, b.level, b.z); this.since = 0;
    const card = this.card = new Card('Building', 292, () => this.closed()); card.tell(tellBuilding(info));
    if (info.field_polygon) card.press(info.forest_summary ? 'Edit area' : 'Edit field', () => void this.edit(b));
    this.light.show(info.land ?? []);
    card.moved = () => this.keep(); this.project();
    // Beside its lot, which is lit, not over it.
    let left = px, right = px; for (const [x, z] of info.land?.[0] ?? []) { const p = this.seen([x, z, b.level]); if (p) { left = Math.min(left, p[0]); right = Math.max(right, p[0]); } }
    card.beside(right, py, left); this.keep();
  }
  private openRoad(told: Told, [px, py]: Spot, on: THREE.Vector3 | undefined): void {
    if (this.card) return;
    const of = new SimRoad(this.sim, this.tape, told), card = new RoadCard(lookOf(told), of.against(this.view.yaw), of, () => this.closed());
    of.told = road => card.show(road); of.deed = this.deed; this.road = { card, of }; this.card = card.card; if (on) this.place.copy(on); else this.place.set(told.line[0]![0], this.view.pivot.y, told.line[0]![1]); this.since = 0;
    this.card.moved = () => this.keep(); this.project(); this.card.beside(px, py); this.keep();
  }
  /** The junction's card beside its lanes. */
  private aside(): void {
    let left = innerWidth, right = 0, top = innerHeight; for (const lane of this.junction!.meeting.lanes) { const p = this.seen(middle(lane)); if (p) { left = Math.min(left, p[0]); right = Math.max(right, p[0]); top = Math.min(top, p[1]); } }
    this.card!.beside(right + REACH, top, left - REACH); this.keep();
  }
  private openJunction(meeting: Meeting, on: THREE.Vector3 | undefined): void {
    if (this.card) return;
    const of = this.junction = new SimJunction(this.sim, this.tape, meeting), card = new JunctionCard(meeting, of, () => this.closed());
    of.told = look => card.show(look); of.deed = this.deed; this.card = card.card; this.place.set(meeting.at[0], on?.y ?? this.view.pivot.y, meeting.at[1]); this.since = 0;
    if (this.fine * LANE < BROAD || HANDHELD) {
      // A small screen has the junction on the left and its card on the right.
      const { view } = this, far = Math.min(view.far, view.far * this.fine * LANE / BROAD), aside = HANDHELD ? this.card.wide / 2 / this.fine * far / view.far : 0;
      view.near(this.goal.set(this.place.x + Math.cos(view.yaw) * aside, this.place.y, this.place.z - Math.sin(view.yaw) * aside), far);
    }
    this.settles = SETTLES; this.card.moved = () => { this.settles = 0; this.keep(); }; this.project(); this.aside();
  }
  /** The land as it is now, not as it was when the card opened. */
  private async edit(b: Building): Promise<void> { const info = await this.ask(b); this.close(); if (info?.field_polygon) this.change(info.building_id!, info.field_polygon); }
  private async ask(b: Building): Promise<BuildingInfo | null> {
    const info = await this.sim.ask<(Omit<BuildingInfo, 'zone_type'> & { zone_type: string }) | null>('get_building_info_at', b.x, b.z);
    return info && { ...info, zone_type: ZONES[info.zone_type] ?? CLASS_OF[b.type] ?? 'government' };
  }
  private openPerson(id: number): void {
    const card = new PersonCard(to => void this.go(to), () => { if (this.person) this.person.follows = card.following = true; }, () => this.closed());
    this.person = { card, id, follows: true }; card.following = true; this.card = card.card; this.since = EVERY; this.goal.copy(this.view.pivot);
  }
  private async go(to: PlaceInfo): Promise<void> {
    const { at } = to as PlaceInfo & { at: Spot }, b = this.standing(...at); if (!b) return;
    this.close(); this.view.pivot.set(b.x, b.level, b.z); await this.openBuilding(b, [innerWidth / 2, innerHeight / 2]);
  }
  private closed(): void { this.card = this.person = this.building = this.road = this.junction = undefined; this.tape.clear(); this.light.hide(); }

  private async refresh(): Promise<void> {
    const { person, building, road, junction } = this;
    if (person) {
      const a = await this.sim.ask<Agent | null>('get_agent_inspection', person.id); if (this.person !== person) return;
      if (!a) { this.close(); return; }
      this.goal.set(...a.at); person.card.show({ ...a, name: MODE[a.mode] ?? 'Resident' });
    } else if (building) {
      const now = this.city.buildings.find(b => b.uid === building.uid), info = now && await this.ask(now); if (this.building !== building) return;
      if (info) this.card!.tell(tellBuilding(info)); else this.close();
    } else if (road && !await road.of.refresh() && this.road === road) this.close();
    else if (junction && !await junction.refresh() && this.junction === junction) this.close();
  }

  private project(): boolean {
    const { spot, camera } = this; camera.updateMatrixWorld(); spot.copy(this.place).project(camera);
    const seen = Math.abs(spot.x) <= 1 && Math.abs(spot.y) <= 1 && spot.z < 1; spot.x = ((spot.x + 1) / 2) * innerWidth; spot.y = ((1 - spot.y) / 2) * innerHeight; return seen;
  }
  private keep(): void { const [x, y] = this.card!.at; this.besideX = x - this.spot.x; this.besideY = y - this.spot.y; }

  /** Follows the camera and the city, once a frame. `moved`: the player steers the camera. */
  update(seconds: number, moved: boolean): void {
    const { card, person } = this; if (!card) return;
    if ((this.since += seconds) >= EVERY && !this.asking) { this.since = 0; this.asking = true; this.refresh().catch((e: unknown) => { console.error(e); this.close(); }).finally(() => { this.asking = false; }); }
    if (person) { if (moved) person.follows = person.card.following = false; if (person.follows) this.view.pivot.lerp(this.goal, 1 - Math.exp(-3 * seconds)); return; }
    this.junction?.scale(Math.min(Math.max(24 / (this.fine * LANE), 1), 1.5));
    if (this.road) this.road.card.seen = this.road.of.against(this.view.yaw);
    if (!this.project()) return this.close();
    if (this.junction && this.settles > 0) { this.settles = moved ? 0 : this.settles - seconds; this.aside(); return; }
    card.stand(this.spot.x + this.besideX, this.spot.y + this.besideY);
  }
}
const pixels = (x: number, y: number): [number, number] => [((x + 1) / 2) * innerWidth, ((1 - y) / 2) * innerHeight];
const MODE: Record<string, string> = { car: 'Driver', bike: 'Cyclist' };
