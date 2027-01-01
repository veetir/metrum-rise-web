// SPDX-License-Identifier: GPL-3.0-or-later
/** A drive from the click on a road to its end: controls, car, eye, gauge, menu and sounds. */
import type * as THREE from 'three/webgpu';
import { held } from '../play/fly';
import { DrivenView, LAMP, paintsOf } from '../render/driven';
import { PEOPLE, type Figure } from '../render/figure';
import { CABIN, HELICOPTER, type HelicopterView } from '../render/helicopter_view';
import type { Shades } from '../render/shades';
import type { Model } from '../render/cars';
import { time } from '../render/light';
import type { CityCars } from './city_cars';
import { CityPeople, GASPS } from './city_people';
import type { PeopleView } from '../render/people';
import { CarMenu } from './car_menu';
import { DrivenCar } from './car';
import type { City, Near, Player } from './city';
import './drive.css';
import { AirEars } from './air_ears';
import { AirEye } from './air_eye';
import type { Duty } from './duty';
import { Ears, type Speaker } from './ears';
import { Eye } from './eye';
import { Helicopter, type Command } from './helicopter';
import { Gauge } from './gauge';
import type { EScooterView } from '../render/e_scooter_view';
import { ease, OnFoot } from './on_foot';
import { OnScooter, SCOOTER, SIZE, STEP_ON } from './on_scooter';
import { PAD, Pads } from './pads';
import { padsNow } from './screen_pad';
import { DOORS, type Stood } from './seat';
import { clamp, lerp, lerpTurn, smoothstep } from './sums';
import { Tools } from './tools';
import { Dirt, STREET } from './dirt';
import { Pressed } from './pressed';
import { Traces } from './traces';
import { SiteSand, type Mouth } from './sand';
import { touch } from './touch';
import { Wash } from './wash';
import { RADIUS, WADE } from './walker';

const NAMES: Readonly<Record<string, string>> = {
  estate_compact: 'Compact Estate', rigid_box_18t: 'Rigid Box Truck',
  ambulanssi_ela: 'Ambulance', katuharja: 'Street sweeper', garbage_truck_18t: 'Garbage truck', hearse: 'Hearse',
};
/** Cars are looked for this far around; the mouse turns the view this much a pixel; blinks a second. */
const CARS = 30, LOOK = 0.0026, BLINK = 1.5, /** A second, and the view then. */ WATCH = 2.2, WATCHED = 66, KEPT = 'metrum-drive-car';
/** One gets in from this near, stands this far beside a car, and the view goes over in this many seconds. */
const GET_IN = 1.6, BESIDE = 0.5, VIEW_EASE = 0.7;
/** The helicopter as the traffic meets it: half its length, half its width flown and left standing, how far its middle is behind the cabin's; nobody is in its way from this height. */
const AIR_LONG = 6.2, AIR_CLEAR = 3.5, AIR_WIDE = 1.5, AIR_TAIL = 1.6, AIR_HIGH = 6, HELD_DOWN = 0.4;
/** The last row of the list, which the page draws and steers itself. */
const JET_SKI = { name: 'Jet ski', paints: [] }, TOLD = 2500;
const key = (...codes: string[]) => codes.some(c => held.has(c));

export class Drive {
  readonly car: DrivenCar; readonly eye: Eye; readonly pads = new Pads(); readonly foot: OnFoot; on = false; /** What the player goes by. */ by: 'car' | 'foot' | 'air' | 'scooter' = 'car'; readonly tools = new Tools(); readonly riding: OnScooter; private readonly scooterLeft = standing(); private fitted = -1;
  /** The car and the helicopter stand where the player left them; they are as solid as others. */ private waiting = false; private airWaits = false; private readonly left = standing(); private readonly airLeft = standing(); /** What the door in use belongs to. */ private into: 'car' | 'air' = 'car';
  readonly air: Helicopter; readonly airEye: AirEye; private readonly airView: HelicopterView; private readonly airEars: AirEars; private airPaint = 0; private heldDown = 0; private readonly line = document.createElement('div'); private readonly command: Command = { ahead: 0, turn: 0, aside: 0, climb: 0 }; private readonly flown: Player = { x: 0, y: 0, z: 0, heading: 0, long: AIR_LONG, wide: AIR_WIDE, speed: 0, siren: false };
  private readonly around: Near[] = []; /** The jobs of the car. */ readonly duty: Duty; readonly traces: Traces; readonly plants = new Pressed(); readonly dirt = new Dirt(localStorage); readonly wash: Wash; readonly sand: SiteSand; /** How far the view has gone over to watching the wash. */ private watching = 0; private readonly from = { x: 0, y: 0, z: 0 }; private readonly seen = { x: 0, y: 0, z: 0 };
  private readonly walks: Player = { x: 0, y: 0, z: 0, heading: 0, long: 0.3, wide: 0.3, speed: 0, siren: false }; private readonly players: Player[] = []; private readonly stood: Stood = { x: 0, y: 0, z: 0, heading: 0, wide: 1, long: 1 };
  private gettingOut = false; private easing = 0; private readonly before = [0, 0, 0, 0, 0, 0]; private readonly canvas: HTMLElement; private readonly speaker: Speaker;
  private readonly city: City; private readonly models: readonly Model[]; private readonly view: DrivenView; private readonly ears: Ears; private readonly gauge = new Gauge(); private readonly menu: CarMenu; private readonly names: readonly string[]; private readonly box = document.createElement('div');
  private readonly player: Player = { x: 0, y: 0, z: 0, heading: 0, long: 0, wide: 0, speed: 0, siren: false };
  private camera!: THREE.PerspectiveCamera; private signal = 0; private blink = 0; private waits = false; private readonly leave: () => void; private ready = false;
  /** The list is up and nothing chosen yet, or the player is on the jet ski: only the list is this class's then. */ private waitsFor: 'choice' | 'ski' | undefined; private kept = [0, 0]; private told = 0; private readonly begins: () => void;

  readonly people: CityPeople;
  constructor(city: City, crowd: PeopleView, hits: CityCars, models: readonly Model[], view: DrivenView, speaker: Speaker, canvas: HTMLElement, figures: readonly Figure[], shades: Shades, airView: HelicopterView, scooterView: EScooterView, duty: Duty, mouths: () => Iterable<Mouth>, leave: () => void, begins: () => void) {
    this.begins = begins; addEventListener('pagehide', () => this.dirt.keep());
    this.duty = duty; this.city = city; this.traces = new Traces(city); this.sand = new SiteSand(mouths); this.wash = new Wash((x, z, reach) => city.wash(x, z, reach)); this.models = models; this.view = view; this.leave = leave; this.ears = new Ears(speaker, city); this.car = new DrivenCar(city, (what, by) => { this.ears.hear(what, by); duty.hear(what, by); }, hits); this.eye = new Eye(city); this.canvas = canvas; this.speaker = speaker; this.foot = new OnFoot(city, figures, speaker, shades);
    this.riding = new OnScooter(city, speaker, scooterView); this.airView = airView; this.airEars = new AirEars(speaker, city); this.airEye = new AirEye(city); this.air = new Helicopter(city, (what, by) => { if (what === 'cut') this.airEars.cut(by); else if (what === 'bump') this.ears.hear('hit_metal', by); else if (what === 'sign') this.ears.hear('sign', by); });
    const heard = (id: string, x: number, y: number, z: number, unit = 9, seconds?: number, db?: number) => {
      const eye = this.camera?.position ?? this.self, dx = x - eye.x, dz = z - eye.z, d = Math.max(0.01, Math.hypot(dx, y - eye.y, dz)), yaw = this.viewer.yaw;
      speaker.play(id, Math.min(1, unit / d), (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d * 0.6, seconds, db);
    };
    this.people = new CityPeople(city, crowd, heard);
    hits.honk = (x, y, z, heavy) => heard(heavy ? 'world.drive.truck_horn' : 'world.drive.car_horn', x, y, z, 12, 0.7, -6);
    this.foot.walker.people = this.riding.scooter.people = this.people.solid;
    const offers = models.map(m => ({ name: NAMES[m.make.name] ?? m.make.name, paints: paintsOf(m) })).concat(PEOPLE.map(p => ({ name: p.name, paints: [] })), HELICOPTER, SCOOTER, JET_SKI); this.names = offers.map(o => o.name); this.menu = new CarMenu(offers, clicked => { const goes = this.on && !this.sails; this.choose(clicked); if (goes && clicked) this.shut(); });
    const [name, paint] = (localStorage.getItem(KEPT) ?? '').split('|'); this.menu.set(Math.max(this.names.indexOf(name!), 0), Number(paint) || 0); this.kept = [this.menu.at, this.menu.paint];
    this.box.id = 'drive'; this.box.hidden = true; this.line.className = 'line'; this.line.hidden = true; this.box.append(this.gauge.box, duty.card.box, this.menu.box, this.line); document.body.append(this.box);
    addEventListener('keydown', e => { if ((this.on || this.waitsFor) && !this.box.hidden && !e.repeat && !e.metaKey && !e.ctrlKey && (this.on ? this.press(e.code) || e.code === 'Space' : this.pressed(e.code))) { e.preventDefault(); if (e.code !== 'Space') e.stopImmediatePropagation(); } }, { capture: true });
    canvas.addEventListener('pointermove', e => { if (this.on && (e.buttons & 6 || document.pointerLockElement === canvas)) this.viewer.turn(-e.movementX * LOOK, -e.movementY * LOOK); });
    // A finger beside the controls on the screen looks around.
    let x = 0, y = 0; canvas.addEventListener('pointerdown', e => { x = e.clientX; y = e.clientY; if (e.button === 0 && this.menu.open && (this.on || this.waitsFor === 'ski')) this.shut(); }); canvas.addEventListener('pointermove', e => { if (e.pointerType !== 'touch') return; if (this.on) this.viewer.turn((x - e.clientX) * LOOK * 1.6, (y - e.clientY) * LOOK * 1.6); x = e.clientX; y = e.clientY; });
    canvas.addEventListener('click', () => { if (this.on && (this.by === 'foot' || this.by === 'scooter')) this.hold(); });
    canvas.addEventListener('wheel', e => { if (this.on) this.viewer.zoom(clamp(-e.deltaY / 100, -1, 1)); }, { passive: true });
  }

  private get viewer(): { turn(aside: number, up: number): void; readonly yaw: number; zoom(notches: number): void; lean(x: number, y: number, seconds: number): void } { return this.by === 'air' ? this.airEye : this.by === 'car' ? this.eye : this.foot.eye; }
  /** What is left of the sounds around under the rotor. */
  get hush(): number { return this.on && !this.box.hidden ? this.airEars.hush : 1; }
  /** Rain drums on what the player sits in. */
  get inside(): boolean { return this.on && (this.by === 'car' || this.by === 'air'); }
  /** Where the player is, and which way they look. */
  get at(): { x: number; y: number; z: number; yaw: number } { const { x, y, z } = this.self; return { x, y, z, yaw: this.viewer.yaw }; }
  private get self(): { x: number; y: number; z: number; heading: number } { return this.by === 'foot' ? this.foot.walker : this.by === 'air' ? this.air : this.by === 'scooter' ? this.riding.scooter : this.car; }
  /** The mouse turns the view on foot without a button held; a browser may say no. */
  private hold(): void { if (!this.menu.open && document.pointerLockElement !== this.canvas) void Promise.resolve(this.canvas.requestPointerLock?.()).catch(() => {}); }
  private release(): void { if (document.pointerLockElement === this.canvas) document.exitPointerLock(); }

  /** The list as the page asks for it: up until something is chosen, at hand on the jet ski, or not at all. */
  list(state: 'choice' | 'ski' | undefined): void {
    this.waitsFor = state; this.box.hidden = !state && !this.on; this.menu.open = state === 'choice'; this.line.hidden = this.gauge.box.hidden = true; if (!state) return; this.pads.begin();
    if (state === 'ski') { this.menu.set(this.names.length - 1, 0); this.remember(); } else this.fetch();
  }
  /** The list is up. */
  get lists(): boolean { return this.menu.open; }
  /** The list says the jet ski. */
  get sails(): boolean { return this.menu.at === this.names.length - 1; }
  private fetch(): void { if (this.menu.at < this.models.length) void this.view.fetch(this.menu.at); }
  private remember(): void { const { at, paint } = this.menu; this.kept = [at, paint]; localStorage.setItem(KEPT, `${this.names[at]}|${paint}`); }
  /** Says one line for a moment. */
  tell(text: string): void { this.line.textContent = text; this.line.hidden = false; clearTimeout(this.told); this.told = window.setTimeout(() => { if (this.line.textContent === text) this.line.hidden = true; }, TOLD); this.speaker.play('ui.error'); }
  /** Begins with what the list says at the nearest place for it; false, and why, where there is none. */
  begin(x: number, z: number, yaw: number): boolean {
    const { city } = this, who = this.menu.at - this.models.length, swims = who >= 0 && who < PEOPLE.length;
    if (!swims && city.water(x, z) - city.height(x, z, Infinity) > WADE) { const r = city.road(x, z, Infinity); if (r) { x = r.x; z = r.z; } }
    if (this.start(x, z, yaw, undefined, Infinity)) return true; this.tell(who < 0 ? 'There is no road to drive on' : 'There is no room here'); return false;
  }
  /** One frame while only the list is this class's. */
  wait(): void {
    const { pads, menu } = this; if (!this.waitsFor) return; pads.read(padsNow());
    if (!menu.open) { if (pads.pressed(PAD.top)) menu.open = true; if (pads.pressed(PAD.start)) this.leave(); return; }
    if (pads.pressed(PAD.up)) menu.step(-1, 0); if (pads.pressed(PAD.down)) menu.step(1, 0); if (pads.pressed(PAD.dpadLeft)) menu.step(0, -1); if (pads.pressed(PAD.dpadRight)) menu.step(0, 1);
    if (pads.pressed(PAD.bottom)) this.begins(); else if (pads.pressed(PAD.right) || pads.pressed(PAD.start)) { if (this.waitsFor === 'ski') this.shut(); else this.leave(); }
  }
  /** The list, with the mouse free for it. */
  private open(): void { this.menu.open = true; this.duty.closePhone(); this.release(); }
  /** Shuts the list, which then says again what the player goes by. */
  shut(): void { this.menu.open = false; this.menu.set(this.kept[0]!, this.kept[1]!); if (this.on && (this.by === 'foot' || this.by === 'scooter')) this.hold(); }
  private pressed(code: string): boolean {
    const { menu } = this, rides = this.waitsFor === 'ski'; if (!menu.open) { if (code !== 'KeyC') return false; menu.open = true; return true; }
    switch (code) {
      case 'ArrowUp': menu.step(-1, 0); return true; case 'ArrowDown': menu.step(1, 0); return true; case 'ArrowLeft': menu.step(0, -1); return true; case 'ArrowRight': menu.step(0, 1); return true;
      case 'Enter': this.begins(); return true; case 'KeyC': case 'Escape': if (rides) this.shut(); return rides;
    }
    return false;
  }

  /** Puts the car on the road by a place, in the right-hand lane, facing about where the view does, or the player on foot or the helicopter there; false where there is no road or no room. The helicopter lands on a roof that hides the place from `eye`. */
  start(x: number, z: number, yaw: number, eye?: { x: number; y: number; z: number }, reach = 8): boolean {
    const who = this.menu.at - this.models.length, road = who < 0 ? this.city.road(x, z, reach) : undefined; if (who < 0 && !road) return false;
    this.city.ready(x, z); const flies = who === PEOPLE.length; let y = this.city.height(x, z, Infinity);
    if (flies) { if (eye) { const share = this.city.clear(eye.x, eye.y, eye.z, x, y, z); x = eye.x + (x - eye.x) * share; y = eye.y + (y - eye.y) * share; z = eye.z + (z - eye.z) * share; } if (!this.air.fits(x, y, z)) return false; }
    this.on = true; this.waitsFor = undefined; this.menu.open = false; this.remember(); this.signal = 0; this.easing = 0; this.watching = 0; this.wash.stop(); this.waiting = this.airWaits = this.gettingOut = false; this.line.hidden = true; this.pads.begin(); this.foot.prepare(); this.speaker.prepare(GASPS); this.box.hidden = false; this.waits = true; this.riding.drop();
    if (flies) { this.view.hide(); this.foot.hide(); this.wearAir(); this.air.stand(x, y, z, yaw); this.board(); return true; }
    this.airView.hide();
    if (!road) { this.by = 'foot'; this.view.hide(); this.gauge.box.hidden = true; if (who < PEOPLE.length) this.foot.become(who); this.foot.stand(x, y, z, yaw); this.hold(); if (who > PEOPLE.length) this.stepOn(x, y, z, yaw); return true; }
    let { dx, dz } = road; if (dx * -Math.sin(yaw) + dz * -Math.cos(yaw) < 0) { dx = -dx; dz = -dz; }
    const aside = Math.min(road.wide / 4, 1.75); this.by = 'car'; this.gauge.box.hidden = false; this.view.group.visible = true;
    this.fit(); this.car.place(road.x - dz * aside, road.z + dx * aside, Math.atan2(-dx, -dz)); this.eye.begin(this.car); this.ears.begin(); this.view.crew(0, false);
    return true;
  }
  /** Puts the player behind the wheel of this vehicle on the nearest road; false where there is none. */
  take(name: string, x: number, z: number, yaw: number): boolean {
    const { at, paint } = this.menu, kind = this.models.findIndex(m => m.make.name === name); if (kind < 0) return false;
    this.menu.set(kind, 0); if (this.start(x, z, yaw, undefined, Infinity)) return true;
    this.menu.set(at, paint); return false;
  }
  stop(): void { this.people.clear(); this.car.hits.leave(); this.on = false; this.dirt.keep(); this.wash.stop(); this.traces.lift(); this.plants.lift(); this.duty.end(); this.menu.open = false; this.box.hidden = true; this.release(); this.foot.hide(); this.view.hide(); this.airView.hide(); this.riding.drop(); this.city.here([]); this.quiet(); }
  private quiet(): void { this.ears.end(); this.airEars.end(); this.riding.ears.end(); }
  /** The game's own menu lies over the drive. */
  rest(on: boolean): void { this.box.hidden = on || !this.on && !this.waitsFor; if (on) { this.dirt.keep(); this.quiet(); this.release(); this.duty.closePhone(); } }

  /** What the menu says now: another car, another person, or one instead of the other. */
  private choose(clicked: boolean): void {
    // Elsewhere than where the player is, so only once they mean it.
    if (!this.on || this.sails) { this.fetch(); if (clicked) this.begins(); return; }
    if (this.wash.working) { this.menu.set(this.kept[0]!, this.kept[1]!); return; }
    const who = this.menu.at - this.models.length, { air } = this;
    if (who === PEOPLE.length) {
      this.wearAir(); if (this.by === 'air') return;
      const { x, y, z, heading } = this.self; this.keepView(); this.gettingOut = false; this.foot.hide(); if (this.by === 'car') this.view.hide(); this.riding.drop(); this.ears.end(); this.release(); air.stand(x, y, z, heading); air.findRoom(); this.board(); return;
    }
    if (who > PEOPLE.length && this.by === 'scooter') return;
    if (this.by === 'air') {
      if (!air.onGround || air.onRoof) { this.menu.set(this.models.length + PEOPLE.length, this.airPaint); this.tell('Land on the ground first'); return; }
      const { x, y, z, heading } = air; this.keepView(); this.airView.hide(); this.airEars.end(); this.line.hidden = true;
      if (who >= 0) { this.remember(); this.by = 'foot'; if (who < PEOPLE.length) this.foot.become(who); this.foot.shut(); this.foot.stand(x, y, z, heading); this.hold(); if (who > PEOPLE.length) this.stepOn(x, y, z, heading); } else { this.waiting = false; this.fit(); this.car.place(x, z, heading, y); this.takeWheel(); this.eye.begin(this.car); }
      return;
    }
    if (who >= 0) {
      this.remember(); const rides = who > PEOPLE.length, { x, y, z, heading } = this.self; if (!rides) this.foot.become(who); if (this.by === 'foot') { if (rides) this.stepOn(x, y, z, heading); return; }
      this.keepView(); if (this.by === 'car') { this.waiting = this.gettingOut = false; this.view.hide(); } this.by = 'foot'; this.riding.drop(); this.ears.end(); this.gauge.box.hidden = true; this.foot.shut(); this.foot.stand(x, y, z, heading); this.hold(); if (rides) this.stepOn(x, y, z, heading); return;
    }
    if (this.by !== 'car') { const { x, y, z, heading } = this.self; this.keepView(); this.riding.drop(); this.fit(); this.car.place(x, z, heading, y); this.takeWheel(); this.eye.begin(this.car); } else this.fit();
  }
  private fit(): void {
    const { at, paint } = this.menu, { make } = this.models[at]!, before = this.car.size.long, { x, z, y, heading, speed } = this.car, same = this.ready && make.long === before; this.remember();
    this.view.pick(at, paint); if (at !== this.fitted) { this.fitted = at; this.tools.fit(!!make.sweeps, !!make.siren); } if (same) return;
    this.car.fit(make); this.gauge.fit(this.car.gears.red); this.eye.refit(before, make.long); if (this.ready && this.on) { this.car.place(x, z, heading, y); this.car.speed = speed; } this.ready = true;
  }

  private wearAir(): void { this.airPaint = this.menu.paint; this.remember(); this.airView.wear(this.airPaint); }
  /** Into the helicopter where it stands. */
  private board(): void { this.by = 'air'; this.airWaits = false; this.air.running = true; this.airView.crew(0, true); this.gauge.box.hidden = true; this.heldDown = 0; this.waits = true; this.airEars.prepare(); this.airEye.begin(this.air); }

  /** Out of the car or the helicopter, and in again. */
  private outOrIn(): void {
    const { foot, car, riding } = this, { seat, walker } = foot;
    if (this.by === 'scooter') { riding.stepping = true; return; }
    if (this.by === 'car') { if (!this.wash.working && car.tip.angle === 0 && !this.duty.waits(true)) this.gettingOut = true; return; }
    if (this.by === 'air') { if (this.air.onGround) this.getOut(); return; }
    if (seat.busy) { if (seat.phase === 'coming') seat.cancel(); return; }
    if (riding.waits && this.reachTo(riding.scooter, ...SIZE) < STEP_ON) { const { x, y, z, heading } = riding.scooter; this.keepView(); this.stepOn(x, y, z, heading); return; }
    const toCar = this.waiting ? this.reachTo(car, car.size.wide, car.size.long) : Infinity, toAir = this.airWaits ? this.reachTo(this.air, CABIN[0], CABIN[1]) : Infinity; if (Math.min(toCar, toAir) >= GET_IN) return;
    this.into = toAir < toCar ? 'air' : 'car'; this.faceDoor(); const [x, z] = seat.beside(); if (this.room(x, z, this.stood.y)) seat.come(walker.x, walker.z); else this.takeSeat();
  }
  /** The person on foot, wherever they are, goes on by the e-scooter from a place. */
  private stepOn(x: number, y: number, z: number, heading: number): void { this.by = 'scooter'; this.foot.shut(); this.view.crew(0, true); this.airView.crew(0, false); this.waits = true; this.riding.begin(x, y, z, heading); }
  /** Off it, beside it; where nobody can stand there they ride on. */
  private stepOff(): void {
    const { riding, foot, riding: { scooter: s } } = this, at = this.beside(s, SIZE[0], SIZE[1], 'scooter'); riding.stepping = false; if (!at) { this.speaker.play('ui.error'); return; }
    this.keepView(); riding.park(); outline(this.scooterLeft, s, SIZE[0], SIZE[1], 1.2); this.by = 'foot'; foot.walker.stand(at[0], s.y, at[1], s.heading);
  }
  /** Metres from the walker to the side of what stands there. */
  private reachTo(car: { x: number; y: number; z: number; heading: number }, wide: number, long: number): number {
    const { walker: w } = this.foot, dx = w.x - car.x, dz = w.z - car.z, c = Math.cos(car.heading), s = Math.sin(car.heading);
    return Math.abs(w.y - car.y) < 2 ? Math.hypot(Math.max(Math.abs(dx * c - dz * s) - wide / 2, 0), Math.max(Math.abs(dx * s + dz * c) - long / 2, 0)) : Infinity;
  }
  private faceDoor(): void {
    const { car, air, stood, foot, view } = this, flies = this.into === 'air', on = flies ? air : car; stood.x = on.x; stood.y = on.y; stood.z = on.z; stood.heading = on.heading; stood.wide = flies ? CABIN[0] : car.size.wide; stood.long = flies ? CABIN[1] : car.size.long;
    foot.shut(); if (flies) { foot.use(stood, 'heli'); foot.seat.use(DOORS.helicopter, stood); return; }
    foot.use(stood, car.truck ? 'truck' : this.tools.brushes ? 'sweeper' : car.size.high > 2 ? 'van' : 'car'); foot.seat.use(view.door, stood);
  }
  /** The cars around a place, and what the player left standing, but for one of these. */
  private things(x: number, z: number, but?: Thing): readonly Near[] { const { around } = this; around.length = 0; for (const c of this.city.cars(x, z, CARS)) around.push(c); if (this.waiting && but !== 'car') around.push(this.left); if (this.airWaits && but !== 'air') around.push(this.airLeft); if (this.riding.waits && but !== 'scooter') around.push(this.scooterLeft); return around; }
  /** Room for someone beside the car or the helicopter, which is not in their way itself. */
  private room(x: number, z: number, y: number, but: Thing = this.into): boolean {
    const { city } = this, ground = city.height(x, z, y + 1); return Math.abs(ground - y) < 1 && city.water(x, z) - ground <= WADE && !touch(city, this.things(x, z, but), x, z, RADIUS, y);
  }
  private getOut(): void {
    const { foot, stood: on } = this, { seat } = foot; this.gettingOut = false; this.into = this.by === 'air' ? 'air' : 'car'; this.faceDoor(); const [x, z] = seat.beside();
    if (this.room(x, z, on.y)) { this.leaveIt(); foot.stand(x, on.y, z, on.heading); seat.leave(x, foot.walker.y, z); return; }
    const at = this.beside(on, on.wide, on.long, this.into); if (at) { this.leaveIt(); foot.stand(at[0], on.y, at[1], on.heading); } else this.speaker.play('ui.error');
  }
  /** The first place with room on its left, its right, behind it or before it. */
  private beside(on: { x: number; y: number; z: number; heading: number }, wide: number, long: number, but: Thing): readonly [number, number] | undefined {
    const s = Math.sin(on.heading), c = Math.cos(on.heading), aside = wide / 2 + BESIDE, along = long / 2 + BESIDE;
    for (const [u, v] of [[-aside, 0], [aside, 0], [0, along], [0, -along]] as const) { const x = on.x + u * c + v * s, z = on.z - u * s + v * c; if (this.room(x, z, on.y, but)) return [x, z]; }
    return undefined;
  }
  private leaveIt(): void {
    if (this.into === 'car') { this.leaveCar(); this.view.crew(0, true); return; }
    const { air } = this; this.keepView(); this.by = 'foot'; this.airWaits = true; air.running = false; this.airView.crew(0, false); this.line.hidden = true; this.hold(); outline(this.airLeft, air, CABIN[0], CABIN[1], CABIN[2]);
  }
  /** It stands with its engine and lamps off. */
  private leaveCar(): void {
    const { car } = this; this.traces.lift(); this.keepView(); car.speed = 0; this.signal = 0; this.tools.rest(); this.by = 'foot'; this.waiting = true; this.ears.end(); this.gauge.box.hidden = true; this.hold();
    outline(this.left, car, car.size.wide, car.size.long, car.size.high);
  }
  private takeSeat(): void { this.keepView(); if (this.into === 'air') { this.foot.hide(); this.release(); this.board(); return; } this.takeWheel(); this.eye.begin(this.car); }
  private takeWheel(): void { this.by = 'car'; this.airEars.end(); this.waiting = false; this.foot.hide(); this.view.group.visible = true; this.view.crew(0, false); this.gauge.box.hidden = false; this.ears.begin(); this.release(); this.waits = true; }
  /** The next view grows out of this one. */
  private keepView(): void { const { x, y, z } = this.camera.position, { x: pitch, y: yaw } = this.camera.rotation; [x, y, z, yaw, pitch, this.camera.fov].forEach((v, i) => { this.before[i] = v; }); this.easing = VIEW_EASE; }

  private press(code: string): boolean {
    const { menu } = this;
    if (menu.open) switch (code) {
      case 'ArrowUp': case 'KeyW': menu.step(-1, 0); return true; case 'ArrowDown': case 'KeyS': menu.step(1, 0); return true;
      case 'ArrowLeft': case 'KeyA': menu.step(0, -1); return true; case 'ArrowRight': case 'KeyD': menu.step(0, 1); return true;
      case 'Enter': if (this.sails) { this.begins(); return true; } this.shut(); return true; case 'KeyC': case 'Escape': this.shut(); return true;
    } else if (this.by === 'car' && this.duty.press(code)) return true; else switch (code) {
      case 'KeyC': this.open(); return true; case 'KeyQ': if (this.by === 'air') return false; if (this.by === 'car') this.indicate(LAMP.left); return true; case 'KeyE': if (this.by === 'air' || this.by === 'scooter') return false; if (this.by === 'car') this.indicate(LAMP.right); return true; case 'KeyF': this.outOrIn(); return true;
      case 'KeyG': if (this.by !== 'car') return false; if (this.tools.siren) this.tools.toggle(); return true; case 'Space': if (this.by === 'car' && this.tools.brushes) this.tools.toggle(); return true;
    }
    return false;
  }
  private indicate(side: number): void { this.signal = this.signal === side ? 0 : side; }
  private buttons(): void {
    const { pads, menu } = this;
    if (menu.open) {
      if (pads.pressed(PAD.up)) menu.step(-1, 0); if (pads.pressed(PAD.down)) menu.step(1, 0); if (pads.pressed(PAD.dpadLeft)) menu.step(0, -1); if (pads.pressed(PAD.dpadRight)) menu.step(0, 1);
      if (this.sails && pads.pressed(PAD.bottom)) this.begins(); else if (pads.pressed(PAD.bottom) || pads.pressed(PAD.right) || pads.pressed(PAD.top)) { this.shut(); this.waits = pads.held(PAD.bottom); }
      return;
    }
    if (pads.pressed(PAD.top)) this.open();
    if (this.by === 'car' && this.duty.buttons(pads)) { this.waits = this.waits || pads.held(PAD.bottom); return; }
    if (pads.pressed(PAD.right)) this.outOrIn();
    if (this.by === 'car') { if (pads.pressed(PAD.dpadLeft)) this.indicate(LAMP.left); if (pads.pressed(PAD.dpadRight)) this.indicate(LAMP.right); const { tools } = this; if (tools.siren && pads.pressed(PAD.back) || tools.brushes && pads.pressed(PAD.rightShoulder)) tools.toggle(); }
    if (pads.pressed(PAD.up)) this.viewer.zoom(2); if (pads.pressed(PAD.down)) this.viewer.zoom(-2);
    this.eye.back = this.airEye.back = pads.held(PAD.rightStick);
    if (pads.pressed(PAD.start)) this.leave();
  }

  /** One frame of the player's, `seconds` long. */
  step(seconds: number, camera: THREE.PerspectiveCamera): void {
    const { pads, menu, car, city } = this; this.camera = camera;
    pads.read(padsNow()); this.buttons(); if (!this.on) return;
    this.waits = this.waits && pads.held(PAD.bottom); const plays = !menu.open, wasd = this.by === 'car' && this.duty.phoneUp, bottom = plays && pads.held(PAD.bottom) && !this.waits, up = plays && key('KeyW', wasd ? 'KeyW' : 'ArrowUp'), down = plays && key('KeyS', wasd ? 'KeyS' : 'ArrowDown'), side = plays ? (key('KeyD', wasd ? 'KeyD' : 'ArrowRight') ? 1 : 0) - (key('KeyA', wasd ? 'KeyA' : 'ArrowLeft') ? 1 : 0) : 0;
    this.viewer.lean(pads.lookX, pads.lookY, seconds);
    if (this.by === 'foot') {
      this.walk(seconds, side + (plays ? pads.x : 0), (up ? 1 : 0) - (down ? 1 : 0) - (plays ? pads.y : 0), bottom || (plays && key('ShiftLeft', 'ShiftRight'))); const { walker } = this.foot; city.ready(walker.x, walker.z);
    } else if (this.by === 'air') {
      const { command: c, air } = this;
      c.ahead = plays ? clamp((up ? 1 : 0) - (down ? 1 : 0) - pads.y, -1, 1) : 0; c.turn = plays ? clamp(-side - Math.sign(pads.x) * Math.abs(pads.x) ** 1.5, -1, 1) : 0;
      c.aside = plays ? clamp((key('KeyE') ? 1 : 0) - (key('KeyQ') ? 1 : 0) + pads.trigger(PAD.rightTrigger) - pads.trigger(PAD.leftTrigger), -1, 1) : 0;
      c.climb = plays ? clamp((key('Space') ? 1 : 0) - (key('ShiftLeft', 'ShiftRight') ? 1 : 0) + (pads.held(PAD.left) ? -1 : bottom ? 1 : 0), -1, 1) : 0;
      this.fly(seconds, c); city.ready(air.x + air.vx * 0.7, air.z + air.vz * 0.7);
    } else if (this.by === 'scooter') {
      const { riding } = this, { asked: a, scooter: s } = riding, slow = plays ? Math.max(down || pads.held(PAD.left) ? 1 : 0, pads.trigger(PAD.leftTrigger)) : 0;
      a.pedal = slow > 0 ? -slow : up || bottom ? 1 : 0; a.turn = plays ? clamp(-side - Math.sign(pads.x) * Math.abs(pads.x) ** 1.5, -1, 1) : 0; a.lean = plays ? clamp(-pads.y, -1, 1) : 0;
      a.hand = plays && (key('Space') || pads.held(PAD.rightShoulder)); a.boost = plays && (key('ShiftLeft', 'ShiftRight') || pads.held(PAD.leftShoulder)); a.hop = plays && (key('KeyE') || pads.trigger(PAD.rightTrigger) > 0.5);
      this.ride(seconds, key('KeyH') || pads.held(PAD.leftStick)); city.ready(s.x - Math.sin(s.heading) * s.speed * 0.7, s.z - Math.cos(s.heading) * s.speed * 0.7);
    } else {
      const gas = plays ? Math.max(up || bottom ? 1 : 0, pads.trigger(PAD.rightTrigger)) : 0, brake = plays ? Math.max(down || pads.held(PAD.left) ? 1 : 0, pads.trigger(PAD.leftTrigger)) : 0;
      // Finer near the middle, full lock at the end.
      const turn = plays ? clamp(-side - Math.sign(pads.x) * Math.abs(pads.x) ** 1.5, -1, 1) : 0, hand = plays && !this.tools.brushes && (key('Space') || pads.held(PAD.rightShoulder));
      if (this.gettingOut) { this.go(seconds, Math.abs(car.speed) > 0.5 ? -Math.sign(car.speed) : 0, turn, false, false); if (Math.abs(car.speed) <= 0.5 && !car.airborne) this.getOut(); }
      else this.go(seconds, brake > 0 ? -brake : gas, turn, hand, key('KeyH') || pads.held(PAD.leftStick));
      city.ready(car.x - Math.sin(car.travel) * car.speed * 0.7, car.z - Math.cos(car.travel) * car.speed * 0.7);
    }
    this.look(seconds, camera);
  }
  private traffic(seconds: number, x: number, z: number) {
    const cars = this.things(x, z), { hits } = this.car;
    hits.advance(seconds, this.city, cars, this.by === 'car' ? this.car : undefined);
    return cars;
  }
  private standing(): void {
    const { people, car, riding } = this;
    if (this.waiting || this.by === 'car' && Math.abs(car.speed) < 0.4) people.stand(car, car.size.long / 2, car.size.wide / 2);
    if (riding.waits) people.stand(riding.scooter, 0.62, 0.3);
    if (this.airWaits) people.stand(this.air, CABIN[1] / 2, CABIN[0] / 2);
  }
  /** Walks on without the controls: for pictures and measurements too. */
  walk(seconds: number, right: number, ahead: number, jog: boolean): void {
    const { foot, walks } = this, { walker: w } = foot; if (this.airWaits) { this.air.idle(seconds); this.airEars.follow(seconds, this.air, this.away()); }
    this.standing(); this.people.advance(seconds, 'foot', w, w.vx, w.vz, 0.25, 0.25);
    foot.step(seconds, right, ahead, jog, this.traffic(seconds, w.x, w.z));
    const done = foot.tend(seconds); if (done === 'in') this.takeSeat(); else if (this.into === 'air') this.airView.crew(foot.seat.open, foot.seat.phase === 'leaving' && foot.seat.share >= 1); else this.view.crew(foot.seat.open, true); if (this.by !== 'foot') return;
    walks.x = w.x; walks.y = w.y; walks.z = w.z; walks.heading = w.heading; walks.speed = w.speed; this.player.speed = 0; this.player.siren = false; this.tellCity(walks); this.plants.walker(seconds, w, this.city.ground(w.x, w.z, w.y + 1) !== 'road'); if (this.waiting) this.plants.stand(this.car);
  }
  /** Rides on as `riding.asked` says: for pictures and measurements too. */
  ride(seconds: number, bell: boolean): void {
    const { riding, foot, walks } = this, { scooter: s } = riding; if (this.airWaits) { this.air.idle(seconds); this.airEars.follow(seconds, this.air, this.away()); }
    const speed = s.down ? 0 : s.speed, way = s.heading - s.slide, cars = this.traffic(seconds, s.x, s.z);
    this.standing(); this.people.advance(seconds, 'scooter', s, -Math.sin(way) * speed, -Math.cos(way) * speed, 0.62, 0.3);
    if (this.people.struck) s.runInto(this.people.struck, cars);
    if (riding.ride(seconds, foot.eye, bell, cars)) { this.stepOff(); return; }
    walks.x = s.x; walks.y = s.y; walks.z = s.z; walks.heading = s.heading; walks.speed = s.speed; this.player.speed = 0; this.player.siren = false; this.tellCity(walks); this.plants.scooter(seconds, s, !s.down && !s.airborne && this.city.ground(s.x, s.z, s.y + 1) !== 'road'); if (this.waiting) this.plants.stand(this.car);
  }
  /** Metres from the eye to the helicopter. */
  private away(): number { const { x, y, z } = this.camera.position, { air } = this; return Math.hypot(x - air.x, y - air.y, z - air.z); }
  /** Where the player is, if in anyone's way, and what they left standing. */
  private tellCity(self?: Player): void {
    const { players, flown, air } = this; players.length = 0; if (self) players.push(self); if (this.waiting) players.push(this.player); for (const p of this.duty.jobs.crew) players.push(p); const low = this.by === 'air' && air.over < AIR_HIGH;
    if (low || this.airWaits) { flown.x = air.x + Math.sin(air.heading) * AIR_TAIL; flown.y = air.y; flown.z = air.z + Math.cos(air.heading) * AIR_TAIL; flown.heading = air.heading; flown.wide = low ? AIR_CLEAR : AIR_WIDE; flown.speed = low ? air.speed : 0; players.push(flown); }
    this.people.offWay(players); this.car.hits.inTheWay(players); this.city.here(players);
  }
  /** Flies on without the controls: for pictures and measurements too. */
  fly(seconds: number, command: Command): void {
    this.people.clear(); const { air, line } = this; if (this.car.hits.active) this.traffic(seconds, air.x, air.z); air.advance(seconds, command); this.airEars.follow(seconds, air, this.away()); this.player.speed = 0; this.player.siren = false; this.tellCity();
    // Why it does not land here, once the player has held it down a while.
    const why = command.climb < -0.3 ? air.noLanding : ''; this.heldDown = why ? this.heldDown + seconds : 0; const shown = this.heldDown >= HELD_DOWN; if (shown && line.textContent !== why) line.textContent = why; if (line.hidden === shown) line.hidden = !shown;
  }
  /** Drives on without the controls: for pictures and measurements too. */
  go(seconds: number, pedal: number, turn: number, hand: boolean, horn: boolean): void {
    if (this.duty.waits(pedal > 0.3) || this.wash.working) { pedal = 0; hand = true; }
    const { car, player } = this; if (this.airWaits) this.air.idle(seconds);
    this.standing(); this.people.advance(seconds, 'car', car, -Math.sin(car.travel) * car.speed, -Math.cos(car.travel) * car.speed, car.size.long / 2, car.size.wide / 2);
    const { tools } = this; tools.advance(seconds); car.brushing = tools.brushes && tools.on; car.advance(seconds, pedal, turn, hand, this.traffic(seconds, car.x, car.z)); tools.meets = this.traces.follow(car, tools, time.value); this.plants.car(seconds, car); this.soil(seconds); this.ears.washing = this.wash.turning; this.ears.follow(seconds, car, horn, tools);
    this.blink = (this.blink + seconds * BLINK) % 1;
    player.x = car.x; player.y = car.y; player.z = car.z; player.heading = car.heading; player.long = car.size.long / 2; player.wide = car.size.wide / 2; player.speed = car.speed; player.siren = this.tools.siren && this.tools.on; this.tellCity(player);
  }
  /** The ground dirties the vehicle, and a car wash it stands in cleans it. */
  private soil(seconds: number): void {
    const { car, dirt, wash } = this, washing = wash.working, name = this.models[this.fitted]!.make.name;
    if (!car.offWheels) dirt.roll(name, car.gravel ? 'gravel' : car.ground, car.speed * seconds, this.traces.swept.clean(car.x, car.z, time.value) ? 0 : Math.min(STREET + this.sand.at(car.x, car.z), 1));
    const why = wash.advance(seconds, car, dirt.of(name)[0]); if (why) this.tell(why); if (washing && !wash.working) { dirt.wash(name, 1); dirt.keep(); }
    this.view.soil(dirt.of(name), wash.washed);
  }
  /** The view goes over to watch the wash, and back. */
  private watch(seconds: number, camera: THREE.PerspectiveCamera): void {
    const { wash, from, seen: at } = this; this.watching = clamp(this.watching + (wash.working ? 1 : -1) * WATCH * seconds, 0, 1); if (this.watching <= 0) return;
    if (wash.bay) { wash.view('from', from); wash.view('at', at); }
    const t = smoothstep(0, 1, this.watching), { position: p, rotation: r } = camera, x = from.x - at.x, y = from.y - at.y, z = from.z - at.z;
    p.set(lerp(p.x, from.x, t), lerp(p.y, from.y, t), lerp(p.z, from.z, t)); r.set(lerp(r.x, -Math.atan2(y, Math.hypot(x, z)), t), lerpTurn(r.y, Math.atan2(x, z), t), 0, 'YXZ'); camera.fov = lerp(camera.fov, WATCHED, t);
  }
  look(seconds: number, camera: THREE.PerspectiveCamera): void {
    const { car, air } = this, driving = this.by === 'car', flying = this.by === 'air', eye = driving ? this.eye : flying ? this.airEye : this.foot.eye, fov = camera.fov; if (driving) this.eye.follow(seconds, car); else if (flying) this.airEye.follow(seconds, air);
    camera.position.set(eye.x, eye.y, eye.z); camera.rotation.set(eye.pitch, eye.yaw, 0, 'YXZ'); camera.fov = eye.fov;
    if (driving) this.watch(seconds, camera);
    if (this.easing > 0) { this.easing -= seconds; ease(camera, this.before, smoothstep(0, 1, 1 - Math.max(this.easing, 0) / VIEW_EASE)); }
    if (Math.abs(camera.fov - fov) > 0.01) camera.updateProjectionMatrix(); else camera.fov = fov; camera.updateMatrixWorld();
    if (flying || this.airWaits) this.airView.update(seconds, air, camera);
    this.riding.draw(this.foot.figure);
    if (driving || this.waiting) this.duty.step(seconds, this.models[this.fitted]!.make.name, car, driving, camera.position); else this.duty.end();
    const { parts } = this.duty.jobs; this.view.work(parts); if (driving) this.view.crew(parts.driver, parts.away);
    if (driving) { this.view.update(seconds, car, this.tools, (car.braking ? LAMP.brake : 0) | (this.blink < 0.5 ? this.signal : 0) | (car.speed < -0.1 ? LAMP.reverse : 0), camera, true); this.gauge.show(car.speed, car.gears.gear, car.gears.rpm); return; }
    if (this.waiting) this.view.update(seconds, car, this.tools, 0, camera, false);
    if (this.by === 'foot') this.foot.draw(seconds);
  }
}
type Thing = 'car' | 'air' | 'scooter';
const standing = (): Near => ({ id: -1, made: 'metal', x: 0, z: 0, y: 0, reach: 0, points: new Float32Array(8), tall: 0, heading: 0, vx: 0, vz: 0, long: 0, wide: 0, high: 0 });
/** The outline of what stands at a place. */
function outline(to: Near, on: { x: number; y: number; z: number; heading: number }, wide: number, long: number, high: number): void {
  const s = Math.sin(on.heading), c = Math.cos(on.heading); to.x = on.x; to.y = on.y; to.z = on.z; to.heading = on.heading; to.long = long; to.wide = wide; to.high = high; to.reach = Math.hypot(long, wide) / 2;
  for (let i = 0; i < 4; i++) { const u = (i === 0 || i === 3 ? -wide : wide) / 2, v = (i < 2 ? -long : long) / 2; to.points![i * 2] = on.x + u * c + v * s; to.points![i * 2 + 1] = on.z - u * s + v * c; }
}
