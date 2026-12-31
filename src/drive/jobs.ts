// SPDX-License-Identifier: GPL-3.0-or-later
/** The player's paid drives, as in the game (drive_taxi.gd, garbage_round.gd, hearse_round.gd): passengers, food and goods, the ill, garbage and the dead.
 *  All of them are the city's own people, bins and buildings. Numbers and decisions only; `duty.ts` shows them. */
import { distance, midLine, nameOf, placeName, sellsFood, isWoman } from './names.ts';
import type { City as Ground, Player } from './city.ts';
import { Parts, Pose } from './crew.ts';
import { Bearers } from './bearers.ts';
import { Helper } from './helper.ts';
import { Medics } from './medics.ts';
import { clamp, towards, wrap } from './sums.ts';
import type { Fall } from './yard_bins.ts';
import { Way, type Spot } from './way.ts';

export type Kind = 'taxi' | 'food' | 'goods' | 'patient' | 'hearse';
interface Place { id: number; zone: string; place: string; /** From the kerb to its door. */ way: Spot[]; /** Where a car stops for it. */ stop: Spot }
interface Fare { id: number; walks: boolean; way: Spot[]; place: string; home: string; stop: Spot; kerb: Spot; kind: number; at: Spot }
interface Yard extends Place { yard: Spot[] }
export interface Bin { at: Spot; yaw: number; kind: number; place: number; sacks: number; load: number; /** Where it lies. */ fall?: Fall | null }
export interface FullBins { key: string; kerb: Spot; stop: Spot; bins: Bin[]; /** The shed they stand in. */ shed?: Fall | null }
interface Dead { has_cemetery: boolean; dead: { home: Place; cemetery: Place; home_key: string; cemetery_key: string }[] }
/** A row of the job phone, and all that the job needs. */
export interface Offer { kind: Kind; title: string; detail: string; way: string; fare: number; /** Where the car stops first, and the kerb there. */ from: Spot; kerb: Spot; to: Place; /** Where it goes, as the card says it. */ place: string; /** Who comes along. */ who?: Fare; yard?: Spot[]; /** From the kerb to the door where a body is. */ door?: readonly Spot[]; /** The home and the cemetery of a body, as the city knows them. */ keys?: readonly [string, string] }
export interface Driven { x: number; y: number; z: number; heading: number; speed: number; size: { long: number; wide: number }; /** Nose up, radians. */ pitch: number; /** Metres a second at most. */ most: number; /** Which way it moves. */ travel: number }
export interface City { ask<T>(...question: readonly unknown[]): Promise<T> }
export interface Teller { say(line: string): void; /** Money that came in, or why a job failed. */ paid(amount: number): void; failed(why: string): void; started(): void; /** Other offers, or none and why. */ offers(): void }
/** A stretch of kerb that is lit: its middle and the way one drives there. */
export interface Bay { x: number; y: number; z: number; dx: number; dz: number; on: boolean; finish: boolean }
/** Someone of a job outdoors. */
export class Person extends Pose {
  woman = false; /** 1 waves. */ wave = 0; /** Bent over in pain. */ ill = false; marked = false; route: readonly Spot[] = []; at = 0; off = 0;
}
type State = 'off' | 'looking' | 'fetching' | 'boarding' | 'riding' | 'leaving';
type Work = 'taxi' | 'patient' | 'garbage' | 'hearse';

const WORK: Readonly<Record<string, Work | undefined>> = { ambulanssi_ela: 'patient', garbage_truck_18t: 'garbage', hearse: 'hearse', katuharja: undefined };
/** Who waves: how near, the least trip, how often and among how many they are looked for, from how near nobody does, and from how far they give up. */
const LOOK = 150, TRIP = 180, LOOK_S = 0.5, AT_MOST = 40, NOT_BESIDE = 14, FORGET = 200;
/** Until the next one: at first, and then so long and so far, up to so much more. */
const FIRST_S = 60, REST_S = 180, REST_M = 1500, REST_VARIES = 0.4;
/** The phone's offers: from how far, at least so long, as good for so long or so far, places of each kind. */
const OFFER = 1200, OFFER_TRIP = 250, OFFER_S = 120, OFFER_MOVED = 500, PLACES = 14, CALLS = 3, DEAD_S = 5;
/** A street is longer than the straight line; coins for a ride at the kerb, any job and its way. */
const DETOUR = 1.3, WAVED = 5, FARE = 4, A_COIN = 220;
/** Standing at the place: within, slower than, for. */
const STOP = 5.5, STOP_MPS = 1.5, STOP_S = 0.2;
const BOARD_MPS = 1.9, BOARD_S = 9, LEAVES = 18, WALK_MPS = 1.7, OFF_S = 2.5, FADE_S = 0.9, SEAT_M = 0.5, STRIDE = 1.5;
/** The way is asked for again when the car is so far off it, so often. */
const LOST = 18, ASK_S = 2;
/** Times three and times two while the ride took less than this many seconds more than the way at this share of the top speed. */
const SLACK = 6, QUICK = 0.5, BRISK = 0.3;
/** Knocks a passenger feels, m/s: from, at most, and all that they take. */
const KNOCK = 4, KNOCK_MOST = 12, ENOUGH = 21;
/** The truck in small bins; full bins are looked for; it stands so still for so long and so near; seconds for each bin; near its tipping place, which is so far before the station's own, where a truck of the station stands. */
const HOLDS = 40, BINS = 160, BINS_MOST = 16, TIP = 6.5, BEFORE = 10, STATION_S = 2;
/** The hearse: what is too rough: a brake or a bend over this many m/s², speed over this, crashes. */
const HARD = 7.5, HARD_PART = 0.13, FAST = 28, FAST_PART = 0.012, BUMP = 2, BUMP_PART = 0.12, CRASH = 9;
/** Its tailgate: seconds to open, and flung open; its bearers go so far back for a coffin that a crash threw out, once the hearse stands so long; a delivered one is forgotten so far off. */
const GATE_S = 1, FLUNG_S = 0.18, BACK = 45, STOOD_S = 1, FAR_OFF = 90;
const AILMENTS = ['Chest pain', 'High fever', 'Broken arm', 'Bad cut', 'Dizzy spell', 'Bee sting', 'Stomach pain', 'Sauna burn', 'Short of breath'];
/** A vehicle that rolled so far does not wait for its crew any more; seconds that its rear doors take. */
const ROLLED = 0.5, DOORS_S = 0.8;
/** Half a lit bay across, and from there to the kerb. */
const LANE = 1.5, FROM_KERB = 0.2, IN_S = 0.3;

const apart = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const away = (a: Spot, x: number, z: number) => Math.hypot(a[0] - x, a[2] - z);
export const fareOf = (metres: number): number => FARE + Math.round(metres / A_COIN);
const makeBay = (): Bay => ({ x: 0, y: 0, z: 0, dx: 0, dz: 1, on: false, finish: false });

export class Jobs {
  state: State = 'off'; work: Work | undefined; /** What the phone lists, and why when it is empty. */ offers: Offer[] = []; none = 'Nothing nearby right now'; job: Offer | undefined;
  /** Money made since the game began; the city does not get it. */ earned = 0;
  /** Whether people wave and call, and restaurants too: the phone's switch. */ private taxi = true;
  readonly way = new Way(); /** Where to stop now. */ readonly bay = makeBay(); readonly kerbs: Bay[] = Array.from({ length: BINS_MOST }, makeBay); full: FullBins[] = [];
  /** A man and a woman: no job needs two of a kind at once. */ readonly people: readonly [Person, Person] = [new Person(), new Person()];
  /** What the card says; no `title`, no card. A number under 0 is not shown. */
  readonly card = { title: '', place: '', metres: -1, pay: 0, times: 1, /** The share left of the time that this multiplier holds. */ hold: 0, health: -1, load: -1 };
  readonly medics: Medics; readonly helper: Helper; readonly bearers: Bearers; readonly parts = new Parts(); pitch = 0; /** Where the vehicle stood when its crew got out. */ private stoodX = 0; private stoodZ = 0;
  private readonly city: City; private readonly tell: Teller; private readonly random: () => number; /** The city's number for each of the people. */ private readonly ids = new Map<Person, number>();
  /** Answers of an earlier shift, or from before bins were emptied, count for nothing. */ private shift = 0; private round = 0;
  private restS = FIRST_S; private restM = 0; private lookS = 0; private looking = false; private waving: Offer | undefined; private rider: Person | undefined;
  private offersS = Infinity; private asking = false; private offersX = 0; private offersZ = 0; x = NaN; z = 0; y = 0; heading = 0; private speed = 0; private still = 0; private wide = 2; private most = 50;
  private goal: Spot = [0, 0, 0]; private via: readonly Spot[] = []; private routeS = 0; private routing = false;
  private rideS = 0; private callS = 0; private callM = 0; private whole = 0; private boardS = 0; private knocks = 0; private rough = 0; private wasSpeed = 0; private wasTravel = 0; private ends: readonly Spot[] = [];
  private cargo = 0; private said = false; private station: Yard | null | undefined; /** Into the station's yard, as far as the truck can. */ private toTip: Spot[] = []; private stationS = 0; private warned = false;

  constructor(city: City, tell: Teller, ground: Ground, random: () => number = Math.random) { this.city = city; this.tell = tell; this.random = random; this.medics = new Medics(ground); this.bearers = new Bearers(ground); this.helper = new Helper(ground, (key, bin) => this.empty(key, bin), line => tell.say(line)); }

  /** Whether the car's phone has anything to offer. */
  get hasPhone(): boolean { return !!this.work && this.work !== 'garbage'; }
  get wants(): boolean { return this.taxi; }
  set wants(on: boolean) { this.taxi = on; if (!on && this.work === 'taxi') { if (this.state === 'looking') this.forget(); this.offers = []; this.tell.offers(); } this.offersS = Infinity; }

  /** The player sits in this vehicle now. */
  begin(name: string): void {
    const work = name in WORK ? WORK[name] : 'taxi'; if (work === this.work && this.state !== 'off') return;
    this.end(); this.work = work; if (!work) return;
    this.state = 'looking'; this.offersS = Infinity; this.offers = []; this.none = 'Nothing nearby right now';
    if (work === 'garbage') this.put('job_collects', true); if (work === 'hearse') this.put('job_hearse', true);
  }
  /** The vehicle is another one now, or the player goes back to the city. */
  end(): void {
    if (this.state === 'off') return;
    if (this.work === 'garbage') { this.put('job_collects', false); this.cargo = 0; } if (this.work === 'hearse') { if (this.job) this.put('job_return_dead'); this.put('job_hearse', false); }
    this.shift++; this.drop(); this.medics.end(); this.helper.rest(); this.bearers.rest(); Object.assign(this.parts, new Parts()); for (const p of this.people) p.on = false; this.riders(); this.state = 'off'; this.work = undefined; this.offers = []; this.full = []; this.looking = this.asking = false; for (const k of this.kerbs) k.on = false; this.card.load = -1; this.tell.offers();
  }

  /** One frame: how the car stands after it. */
  advance(seconds: number, car: Driven): void {
    const moved = Math.min(Math.hypot(car.x - this.x, car.z - this.z) || 0, 50); this.x = car.x; this.y = car.y; this.z = car.z; this.heading = car.heading; this.pitch = car.pitch; this.speed = Math.abs(car.speed); this.wide = car.size.wide; this.most = car.most;
    if (this.state === 'off') return;
    this.still = this.speed < STOP_MPS ? this.still + seconds : 0; this.offersS += seconds; this.restS -= seconds; this.restM -= moved;
    if (this.job?.kind === 'hearse' && this.state === 'riding') this.feel(seconds, car.speed, car.travel); this.wasSpeed = car.speed; this.wasTravel = car.travel;
    if (this.hasPhone && (this.wants || this.work !== 'taxi')) this.makeOffers();
    if (this.work === 'garbage') this.collect(seconds);
    else if (this.state === 'looking') { if (this.work === 'taxi' && this.wants) this.look(seconds); }
    else if (this.state === 'fetching') this.fetch(seconds);
    else if (this.state === 'boarding') this.board(seconds);
    else if (this.state === 'riding') this.ride(seconds);
    else this.unload();
    this.others(seconds);
  }
  /** The crew at work and those who are on their way home, also while the player is out of the car. */
  others(seconds: number): void {
    const { medics, parts } = this; for (const p of this.people) if (p.on && p !== this.rider && p !== medics.patient) this.walkIn(p, seconds);
    parts.rear = towards(parts.rear, medics.wantsDoors && !this.rolled ? 1 : 0, seconds / DOORS_S); medics.advance(seconds, parts.rear); parts.empty = medics.stretcher.on; if (this.work === 'hearse') this.bear(seconds);
  }
  private bear(seconds: number): void {
    const { bearers: b, parts } = this; parts.gate = towards(parts.gate, b.wantsGate ? 1 : 0, seconds / (b.loose ? FLUNG_S : GATE_S)); b.advance(seconds, this, parts.gate); parts.side = b.side; parts.driver = b.driver;
    // After a delivery the next pair drives it on.
    if (b.step === 'gone' || (b.step === 'carrying_in' && this.state !== 'leaving' && this.rolled && Math.hypot(b.coffin.x - this.x, b.coffin.z - this.z) > FAR_OFF)) b.sit(false); parts.away = b.driverOut && !(b.step === 'carrying_in' && this.state !== 'leaving' && this.rolled);
  }
  /** Where they are on the streets, for the cars that wait for them. */
  get crew(): readonly Player[] { return this.work === 'garbage' ? this.helper.player : this.work === 'hearse' ? this.bearers.player : this.medics.boxes; }
  private get rolled(): boolean { return Math.hypot(this.x - this.stoodX, this.z - this.stoodZ) > ROLLED; }
  /** Whom the vehicle has to stand still for. */
  /** The truck takes no more. */
  get laden(): boolean { return this.cargo >= HOLDS; }
  get holds(): string { return this.helper.out ? 'your partner' : this.bearers.holds(this.parts.gate) ? 'the bearers' : this.medics.inDoorway && !this.rolled ? 'the medics' : ''; }

  /** The car hit something at so many m/s. */
  hit(by: number): void {
    if (this.state !== 'riding') return; const { kind } = this.job ?? { kind: 'taxi' };
    if (kind === 'taxi' && by > KNOCK) { this.knocks += Math.min(by, KNOCK_MOST); if (this.knocks >= ENOUGH) this.tooRough(); }
    else if (kind === 'patient' && by > 2) this.hurt(Math.min((by - 2) * 0.028, 0.4));
    else if (kind === 'hearse' && this.bearers.aboard) { if (by < CRASH) this.rough += by > BUMP ? by * BUMP_PART / BUMP : 0; else { this.rough = Math.max(this.rough, 1); this.bearers.throwOut(by); this.bay.on = false; this.way.clear(); this.tell.say('The coffin slid out'); } }
  }
  private hurt(by: number): void { const { card } = this; card.health = Math.max(card.health - by, 0); if (card.health === 0) { this.rider = undefined; this.medics.end(); this.tell.failed('Another ambulance takes the patient from here'); this.drop(); } }
  /** They get out where the car is. */
  private tooRough(): void { const who = this.rider; this.rider = undefined; if (who) this.setOut(who, []); this.tell.failed('Your passenger had enough'); this.drop(); this.rest(); }
  private feel(seconds: number, speed: number, travel: number): void {
    const brakes = (speed - this.wasSpeed) / seconds, turns = wrap(travel - this.wasTravel) / seconds * speed;
    this.rough += (Math.max(Math.abs(brakes) - HARD, 0) + Math.max(Math.abs(turns) - HARD, 0)) * HARD_PART * seconds + Math.max(Math.abs(speed) - FAST, 0) * FAST_PART * seconds;
  }

  /** Questions whose answers only count if nothing has ended the shift. */
  private asked<T extends unknown[]>(questions: readonly (readonly unknown[])[], then: (...answers: T) => void, after: () => void): void {
    const { shift } = this; Promise.all(questions.map(q => this.city.ask(...q))).then(a => { if (shift === this.shift) { after(); then(...a as T); } }).catch((why: unknown) => { if (shift === this.shift) after(); console.error(why); });
  }
  private put(...order: readonly unknown[]): void { this.city.ask(...order).catch((why: unknown) => console.error(why)); }
  /** The city leaves those undrawn who are drawn here, or sit in the car. */
  private riders(): void { this.put('job_riders', ...this.ids.values()); }
  private vanish(p: Person): void { p.on = p.marked = false; if (this.ids.delete(p)) this.riders(); }

  private look(seconds: number): void {
    const { waving } = this;
    if (waving) { if (away(waving.kerb, this.x, this.z) > FORGET) { this.forget(); this.rest(); } else if (this.stands(waving.from)) { this.job = waving; this.waving = undefined; this.pickUp(); } return; }
    if ((this.lookS -= seconds) > 0 || this.restS > 0 || this.restM > 0 || this.looking) return;
    this.lookS = LOOK_S; this.looking = true;
    this.asked<[Fare[]]>([['job_fares', this.x, this.z, LOOK, TRIP, AT_MOST]], found => {
      const fare = found.find(f => f.walks && away(f.at, this.x, this.z) > NOT_BESIDE); if (!fare || this.state !== 'looking' || !this.wants || this.people[isWoman(fare.kind) ? 1 : 0].on) return;
      this.waving = this.taken(fare, WAVED); this.show(fare, false); this.lay(fare.kerb, fare.stop);
    }, () => { this.looking = false; });
  }
  private taken(f: Fare, fare: number): Offer { const place = placeName(f.place, f.home); return { kind: 'taxi', title: nameOf(f.id, f.kind), detail: `to ${midLine(place)}`, way: distance(apart(f.stop, f.way[0]!) * DETOUR), fare, from: f.stop, kerb: f.kerb, to: { id: f.id, zone: '', place, way: f.way, stop: f.way[0]! }, place, who: f }; }
  /** Puts someone by the kerb, facing the road. */
  private show({ id, kind, at, stop }: Fare, ill: boolean): void {
    const p = this.people[isWoman(kind) ? 1 : 0]; if (ill || this.medics.patient === p) this.medics.end(); if (p.on) this.vanish(p);
    p.on = p.marked = true; [p.x, p.y, p.z] = at; p.heading = Math.atan2(at[0] - stop[0], at[2] - stop[2]); p.walking = p.gone = p.off = 0; p.wave = ill ? 0 : 1; p.ill = ill; p.grip = p.bow = p.tilt = p.running = 0; p.clip = ''; p.route = [];
    if (!ill) { this.ids.set(p, id); this.riders(); } this.rider = p;
  }
  /** Nobody waits by the kerb any more. */
  private forget(): void { const { rider } = this; this.rider = this.waving = undefined; if (rider) this.vanish(rider); this.bay.on = false; }
  private rest(): void { const more = 1 + this.random() * REST_VARIES; this.restS = REST_S * more; this.restM = REST_M * more; }
  /** Stands at a place long enough. */
  private stands(at: Spot, reach = STOP): boolean { return this.still >= STOP_S && away(at, this.x, this.z) < reach; }
  /** Lights the lane beside a kerb. */
  private lay(kerb: Spot, stop: Spot, bay = this.bay, finish = false): void {
    let x = kerb[0] - stop[0], z = kerb[2] - stop[2]; const l = Math.hypot(x, z) || 1; x /= l; z /= l;
    bay.x = kerb[0] - x * (LANE + FROM_KERB); bay.z = kerb[2] - z * (LANE + FROM_KERB); bay.y = stop[1]; bay.dx = z; bay.dz = -x; bay.on = true; bay.finish = finish;
  }

  private makeOffers(): void {
    const { work, x, z } = this;
    if (this.asking || (work === 'hearse' ? this.offersS < DEAD_S : this.offersS < OFFER_S && Math.hypot(x - this.offersX, z - this.offersZ) < OFFER_MOVED)) return;
    this.asking = true; const done = () => { this.asking = false; this.offersS = 0; this.offersX = x; this.offersZ = z; }, list = (offers: Offer[]) => { this.offers = offers; this.tell.offers(); }, places = ['job_places', x, z, OFFER, PLACES];
    if (work === 'hearse') this.asked<[Dead]>([['job_dead', x, z, 6]], ({ has_cemetery, dead }) => { this.none = has_cemetery ? 'Nobody is waiting right now' : 'The city has no cemetery'; list(dead.map(({ home, cemetery, home_key, cemetery_key }) => {
      const there = away(home.stop, x, z) * DETOUR; return { kind: 'hearse', title: 'The deceased', detail: `${nameOf(home.id, home.id % 4)}'s home`, way: distance(there), fare: fareOf(there + apart(home.stop, cemetery.stop) * DETOUR), from: home.stop, kerb: home.way[0]!, to: cemetery, place: placeName(cemetery.place, ''), door: home.way, keys: [home_key, cemetery_key] };
    })); }, done);
    else if (work === 'patient') this.asked<[Place[], Yard | null]>([places, ['job_hospital', x, z]], (from, hospital) => { this.none = hospital ? 'All is well right now' : 'The city has no hospital'; list(hospital ? this.calls(from, hospital) : []); }, done);
    else this.asked<[Place[], Fare[]]>([places, ['job_fares', x, z, OFFER, OFFER_TRIP, AT_MOST]], (from, callers) => { if (this.wants) list(this.rides(from, callers)); }, done);
  }
  private one<T>(of: readonly T[]): T | undefined { return of[Math.min(Math.floor(this.random() * of.length), of.length - 1)]; }
  private calls(places: readonly Place[], hospital: Yard): Offer[] {
    const left = places.filter(p => Math.min(apart(p.stop, hospital.stop), away(p.stop, this.x, this.z)) * DETOUR >= TRIP), ills = [...AILMENTS], out: Offer[] = [];
    while (out.length < CALLS && left.length) {
      const from = this.one(left)!, title = this.one(ills)!, there = away(from.stop, this.x, this.z) * DETOUR, kerb = from.way[0]!, kind = from.id % 4; left.splice(left.indexOf(from), 1); ills.splice(ills.indexOf(title), 1);
      out.push({ kind: 'patient', title, detail: from.zone === 'residential' ? `${nameOf(from.id, kind)}'s home` : placeName(from.place, ''), way: distance(there), fare: fareOf(there + apart(from.stop, hospital.stop) * DETOUR), from: from.stop, kerb, to: hospital, place: placeName(hospital.place, ''), yard: hospital.yard,
        who: { id: from.id, walks: false, way: hospital.way, place: hospital.place, home: '', stop: from.stop, kerb, kind, at: kerb } });
    }
    return out;
  }
  private rides(places: readonly Place[], callers: readonly Fare[]): Offer[] {
    const of = (zone: string) => places.filter(p => p.zone === zone), homes = of('residential'), shops = of('commercial'), works = of('industrial'), kitchens = shops.filter(p => sellsFood(p.place)), out: Offer[] = [];
    const bring = (kind: Kind, froms: readonly Place[], tos: readonly Place[]) => {
      for (let i = 0; i < 12 && froms.length && tos.length; i++) {
        const from = this.one(froms)!, to = this.one(tos)!, metres = apart(from.stop, to.stop) * DETOUR; if (from.id === to.id || metres < OFFER_TRIP || out.some(o => o.to.id === to.id)) continue;
        const place = kind === 'food' ? `${nameOf(to.id, to.id % 4)}'s home` : placeName(to.place, ''); out.push({ kind, title: placeName(from.place, ''), detail: `to ${midLine(place)}`, way: distance(metres), fare: fareOf(metres), from: from.stop, kerb: from.way[0]!, to, place }); return;
      }
    };
    bring('food', kitchens, homes); bring('food', kitchens, homes); bring('goods', works, [...works, ...shops]);
    const caller = this.one(callers.filter(f => away(f.stop, this.x, this.z) > LOOK && ![...this.ids.values()].includes(f.id))); if (caller) out.push(this.taken(caller, fareOf(apart(caller.stop, caller.way[0]!) * DETOUR)));
    return out;
  }

  /** Takes an offer; whatever was under way ends. */
  accept(offer: Offer): void {
    if (this.state === 'off' || this.state === 'boarding' || this.state === 'leaving') return;
    if (this.job) this.giveUp(); this.forget();
    if (!offer.keys) { this.start(offer); return; }
    this.asked<[boolean]>([['job_take_dead', ...offer.keys]], got => { if (got && this.state === 'looking') this.start(offer); else if (got) this.put('job_return_dead'); else { this.tell.say("The city's hearse is on its way there already"); this.offersS = Infinity; } }, () => {});
  }
  private start(offer: Offer): void {
    this.job = offer; this.offers = this.offers.filter(o => o !== offer); if (offer.who) this.show(offer.who, offer.kind === 'patient');
    this.lay(offer.kerb, offer.from); this.callS = 0; this.callM = this.whole = away(offer.from, this.x, this.z) * DETOUR; this.head(offer.from, []); this.state = 'fetching'; this.tell.offers();
  }
  /** The player will not finish it. */
  giveUp(): void {
    if (!this.job) return; const { rider } = this; if (this.job.kind === 'hearse') { this.put('job_return_dead'); this.bearers.sit(false); }
    if (rider && this.state === 'riding' && !rider.ill) { this.rider = undefined; this.setOut(rider, []); } this.drop(); this.offersS = Infinity;
  }
  /** Nothing is under way any more. */
  private drop(): void { const { card } = this; if (this.rider) { if (this.medics.patient === this.rider) this.medics.end(); this.vanish(this.rider); this.rider = undefined; } this.job = this.waving = undefined; this.way.clear(); this.bay.on = false; card.title = ''; card.health = -1; card.pay = 0; if (this.state !== 'off') this.state = 'looking'; this.tell.offers(); }

  /** The way leads there from now on. */
  private head(goal: Spot, via: readonly Spot[]): void { this.goal = goal; this.via = via; this.way.clear(); this.routeS = 0; }
  /** Keeps the way on the road; the metres left. */
  private follow(seconds: number, lands: boolean): number {
    const { way, via, goal } = this, off = way.follow(this.x, this.z); this.routeS -= seconds;
    // In a yard no road leads on.
    if (off > LOST && this.routeS <= 0 && !this.routing && !(via.length && way.n && way.left < 80)) {
      const to = via[0] ?? goal; this.routeS = ASK_S; this.routing = true;
      this.asked<[{ points: Spot[]; to_kerb_m: number } | null]>([['job_route', this.x, this.z, to[0], to[2]]], found => {
        if (!found || this.goal !== goal || !found.points.length) return; const first = !way.n; way.lay([...found.points, ...via]); if (first) this.whole = (this.state === 'riding' && this.job?.kind === 'patient' ? this.callM : 0) + way.length;
        if (lands) this.landing(via.length ? 0 : found.to_kerb_m);
      }, () => { this.routing = false; });
    }
    return way.n ? way.left : away(goal, this.x, this.z);
  }
  /** Lights the end of the way, by the kerb. */
  private landing(toKerb: number): void {
    const { points: p, n } = this.way, { bay } = this, o = (n - 1) * 3, b = Math.max(n - 4, 0) * 3; let dx = p[o]! - p[b]!, dz = p[o + 2]! - p[b + 2]!; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const aside = Math.max(toKerb - LANE - FROM_KERB, 0); bay.x = p[o]! - dz * aside; bay.y = p[o + 1]!; bay.z = p[o + 2]! + dx * aside; bay.dx = dx; bay.dz = dz; bay.on = bay.finish = true;
  }
  private says(title: string, place: string, metres: number): void { const { card } = this; card.title = title; card.place = place; card.metres = metres; }

  private fetch(seconds: number): void {
    const job = this.job!, left = this.follow(seconds, false); if (job.kind === 'patient') this.callS += seconds;
    this.says('Pick up', job.title, left); if (!this.stands(job.from) || ((this.medics.noWay || this.bearers.noWay) && !this.rolled)) return;
    if (job.who) this.pickUp(); else if (job.kind === 'hearse') { this.way.clear(); this.state = 'boarding'; this.sent(); if (job.door?.length) this.bearers.fetch(this, job.door); } else this.setOff();
  }
  private pickUp(): void { this.state = 'boarding'; this.boardS = 0; this.bay.on = false; this.way.clear(); const { rider } = this; if (rider) { rider.marked = false; rider.wave = 0; if (rider.ill) { this.sent(); this.medics.fetch(this, rider); } } }
  /** The crew gets out here. */
  private sent(): void { this.stoodX = this.x; this.stoodZ = this.z; }
  /** The medics bring whoever is ill, unless the ambulance drives off or stands where nobody gets to it. */
  private fetchIll(p: Person): void {
    const { medics } = this, job = this.job!; this.says(job.title, job.place, -1); if (medics.step === 'aboard') { p.on = false; this.setOff(); return; }
    const { noWay } = medics; if (!noWay && (!this.rolled || (medics.inDoorway && medics.step !== 'opening'))) return;
    if (noWay) this.tell.say(medics.noRoom ? 'No room behind the ambulance for the medics' : 'No way through to the ambulance');
    medics.leave(); p.marked = medics.step === 'away'; this.lay(job.kerb, job.from); this.head(job.from, []); this.state = 'fetching';
  }
  /** The bearers cannot get there, or the hearse drove off before they were out. */
  private get stuck(): boolean { const { bearers: b } = this; if (b.noWay) this.noWay(); return b.noWay || ((b.step === 'searching' || b.step === 'searching_in') && this.rolled); }
  private noWay(): void { this.tell.say(this.bearers.noRoom ? 'No room behind the hearse for the coffin' : 'No way through to the hearse'); }
  /** The coffin lies in the street: they fetch it once the hearse stands near it. */
  private spilt(): void {
    const { bearers: b } = this, { coffin } = b, far = away([coffin.x, 0, coffin.z], this.x, this.z);
    if (!b.loose) { this.says(this.job!.title, 'Is carried in', -1); if (b.step === 'seated' && b.aboard) this.head(this.job!.to.stop, []); return; }
    this.says('Pick up', this.job!.title, far); if (b.step === 'searching' && this.rolled) b.step = 'seated'; if (b.step === 'seated' && b.noWay && !this.said) { this.said = true; this.noWay(); }
    if (b.step === 'seated' && b.still && this.still >= STOOD_S && far < BACK && !(b.noWay && !this.rolled)) { this.said = false; this.sent(); b.fetchBack(this); }
  }
  /** They walk to the side of the car that is nearer, or the coffin is carried in. */
  private board(seconds: number): void {
    const { rider: p, job } = this; this.boardS += seconds;
    if (!p) { this.says(job!.title, 'Is carried in', -1); if (this.stuck) { this.bearers.step = 'seated'; this.head(job!.from, []); this.state = 'fetching'; } else if (this.bearers.step === 'seated' && this.bearers.aboard) this.setOff(); return; }
    if (p.ill) { this.fetchIll(p); return; }
    this.says(job!.title, job!.place, -1);
    if (Math.hypot(p.x - this.x, p.z - this.z) > LEAVES) { this.rider = undefined; p.route = []; p.at = 0; p.off = 0; this.drop(); this.rest(); return; }
    const c = Math.cos(this.heading), s = Math.sin(this.heading), side = (p.x - this.x) * c - (p.z - this.z) * s >= 0 ? 1 : -1, reach = side * (this.wide / 2 + SEAT_M);
    if (p.gone > 0 || this.go(p, this.x + c * reach, this.y, this.z - s * reach, BOARD_MPS * seconds) < 0.15 || this.boardS > BOARD_S) { p.walking = 0; p.gone = Math.min(p.gone + seconds / IN_S, 1); if (p.gone === 1) { p.on = false; this.setOff(); } }
  }
  /** Everyone and everything is in: from here on the time counts. */
  private setOff(): void {
    const job = this.job!, yard = job.yard?.length ? job.yard : undefined, patient = job.kind === 'patient', goal = yard ? yard[1]! : job.kind === 'hearse' ? job.to.stop : job.to.way[0]!;
    this.ends = yard ? yard.slice(2) : job.to.way; this.rideS = patient ? this.callS : 0; if (!patient) this.callM = 0; this.whole = this.callM + away(goal, this.x, this.z) * DETOUR; this.knocks = this.rough = 0; this.card.health = patient ? 1 : -1;
    this.head(goal, yard ? yard.slice(0, 2) : []); this.bay.on = false; this.state = 'riding'; this.tell.started();
  }
  private ride(seconds: number): void {
    if (this.job!.kind === 'hearse' && (this.bearers.loose || (this.bearers.step !== 'seated' && this.bearers.step !== 'gone'))) { this.spilt(); return; }
    const job = this.job!, { card, bay } = this, left = this.follow(seconds, true); this.rideS += seconds;
    const three = SLACK + this.whole / (this.most * QUICK), two = SLACK + this.whole / (this.most * BRISK), t = this.rideS, hurries = job.kind !== 'hearse';
    card.times = !hurries || t >= two ? 1 : t < three ? 3 : 2; card.hold = card.times === 1 ? 0 : card.times === 3 ? 1 - t / three : (two - t) / (two - three); card.pay = this.pay(); this.says(job.kind === 'patient' ? job.title : job.who ? nameOf(job.who.id, job.who.kind) : job.title, job.place, left);
    if (!bay.on || this.still < STOP_S || Math.hypot(bay.x - this.x, bay.z - this.z) >= STOP) return;
    if (job.kind === 'hearse') { if (this.bearers.noWay && !this.rolled) return; this.state = 'leaving'; this.way.clear(); this.sent(); this.bearers.bring(this, job.to.way); return; }
    const { rider } = this; this.rider = undefined; if (rider?.ill) { this.sent(); this.medics.bring(this, rider, this.ends); } else if (rider) this.setOut(rider, this.ends); this.finish(card.pay);
  }
  private pay(): number { const { card, job } = this; return Math.round(job!.fare * card.times * (card.health < 0 ? 1 : 0.5 + card.health / 2)); }
  /** The coffin is carried to its grave. */
  private unload(): void {
    const { bearers: b } = this; this.says(this.job!.title, 'Is carried out', -1); if (this.stuck) { b.step = 'seated'; this.head(this.goal, []); this.state = 'riding'; return; }
    if (b.step !== 'carrying_in' || b.holds(this.parts.gate)) return; this.put('job_bury_dead'); if (this.rough < 1) this.finish(this.card.pay); else { this.tell.failed('Too rough a drive to be paid for'); this.drop(); } this.offersS = Infinity;
  }
  private finish(amount: number): void { this.earned += amount; this.tell.paid(amount); this.drop(); this.rest(); this.offersS = Infinity; }

  /** Out on the side that is nearer to where they go, and home. */
  private setOut(p: Person, route: readonly Spot[]): void {
    const c = Math.cos(this.heading), s = Math.sin(this.heading), to = route[0], side = to && (to[0] - this.x) * c - (to[2] - this.z) * s < 0 ? -1 : 1, reach = side * (this.wide / 2 + SEAT_M); p.on = true; p.marked = false; p.x = this.x + c * reach; p.y = this.y; p.z = this.z - s * reach; p.heading = this.heading - side * Math.PI / 2; p.gone = p.wave = p.off = p.at = 0; p.route = route;
  }
  private walkIn(p: Person, seconds: number): void {
    const to = p.route[p.at];
    if (to) { if (this.go(p, to[0], to[1], to[2], WALK_MPS * seconds) < 0.15 && ++p.at === p.route.length) p.off = OFF_S; return; }
    p.walking = Math.max(p.walking - seconds * 3, 0); p.off += seconds; p.gone = clamp((p.off - OFF_S) / FADE_S, 0, 1); if (p.gone === 1) this.vanish(p);
  }
  /** Walks so far on towards a place; the metres left. */
  private go(p: Person, x: number, y: number, z: number, step: number): number {
    const dx = x - p.x, dz = z - p.z, left = Math.hypot(dx, dz), share = left > step ? step / left : 1; if (left > 0.01) p.heading += wrap(Math.atan2(-dx, -dz) - p.heading) * Math.min(step * 5, 1);
    p.x += dx * share; p.y += (y - p.y) * share; p.z += dz * share; p.phase = (p.phase + step / STRIDE) % 1; p.walking = 1; return left * (1 - share);
  }

  /** Full bins near the truck are marked, and emptied wherever it stands beside them. */
  /** A bin's load is in the truck. */
  private empty(key: string, bin: Bin): void { this.round++; for (const f of this.full) if (f.key === key) f.bins = f.bins.filter(b => b.place !== bin.place); this.cargo = Math.min(this.cargo + bin.load, HOLDS); this.put('job_empty_bin', key, bin.place); this.tell.started(); }
  private collect(seconds: number): void {
    const { card, kerbs } = this;
    if ((this.lookS -= seconds) <= 0 && !this.looking) {
      this.lookS = LOOK_S; this.looking = true; const { round } = this;
      this.asked<[FullBins[]]>([['job_bins', this.x, this.z, BINS, BINS_MOST]], found => { if (round === this.round) this.full = found; let n = 0; if (this.cargo < HOLDS) for (const f of this.full) this.lay(f.kerb, f.stop, kerbs[n++]!); while (n < kerbs.length) kerbs[n++]!.on = false; }, () => { this.looking = false; });
    }
    this.helper.advance(seconds, this, this.speed, this.full, this.cargo >= HOLDS); this.parts.side = this.helper.seat.open; this.parts.lift = this.helper.lift;
    card.load = Math.min(this.cargo / HOLDS, 1); const full = this.cargo >= HOLDS;
    if (this.cargo && (this.stationS -= seconds) <= 0) {
      this.stationS = STATION_S; this.asked<[Yard | null]>([['job_station', this.x, this.z]], found => { if (found?.id !== this.station?.id) { this.way.clear(); this.toTip = []; } this.station = found; if (found && !this.toTip.length) { const [a, b, c, d] = found.yard as [Spot, Spot, Spot, Spot], back = Math.min(BEFORE / (apart(c, d) || 1), 1); this.toTip = [a, b, c, [d[0] + (c[0] - d[0]) * back, d[1], d[2] + (c[2] - d[2]) * back]]; } if (!found && !this.warned && this.cargo >= HOLDS) { this.warned = true; this.tell.say('The truck is full and the city has no waste station by a street'); } }, () => {});
    }
    const tip = this.toTip[3]; if (!tip || !this.cargo) { card.title = ''; return; }
    if (this.stands(tip, TIP)) { const pay = this.cargo; this.cargo = 0; this.earned += pay; this.warned = false; this.way.clear(); this.bay.on = false; card.title = ''; this.lookS = 0; this.tell.paid(pay); return; }
    if (!full) return;
    if (this.goal !== tip && !this.way.n) this.head(tip, this.toTip); this.says('Truck full', 'Waste station', this.follow(seconds, true));
  }
}
