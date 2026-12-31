// SPDX-License-Identifier: GPL-3.0-or-later
/** The driven car or lorry as numbers: tyres, weight, springs, slopes, jumps and knocks. Heading 0 looks along -z and grows to the left. */
import { height, isSign, leaves, type City, type Ground, type Near } from './city.ts';
import { Frame, type Heard } from './frame.ts';
import { Gears } from './gears.ts';
import { clamp, eased, lerp, lerpTurn, smoothstep, towards, turned, wrap } from './sums.ts';
import { Tip, type Size } from './tip.ts';
import { touch } from './touch.ts';
import { isBin } from './yard_bins.ts';

/** What the car is by its size. Speeds in m/s, the rest in m/s², the bend in metres. */
const CAR = { top: 50, pull: 8.5, brakes: 15.5, grip: 27, bend: 4.5, weight: 1.25, spring: 7.6 }, TRUCK = { top: 25, pull: 2.4, brakes: 8, grip: 8.5, bend: 9, weight: 1.6, spring: 6 };
/** Longer than this is a lorry. */
const CAR_LONG = 6, REVERSE = 9, SWEEPER_TOP = 11, SWEEPING = 4;
/** How the ground holds: grip, brakes, pull, the slip the tyres hold most at, the rear's share of grip, what the pull takes of it, and how loose it is. */
const ROAD = [1, 1, 1, 0.13, 1.03, 0.22, 0], LOOSE = [0.8, 0.6, 0.8, 0.15, 0.9, 0.3, 1], SOFT = [0.52, 0.6, 0.75, 0.2, 0.92, 0.3, 0];
const GROUND_SPEED: Readonly<Partial<Record<Ground, number>>> = {
  verge: 27, kept_lawn: 27, lawn: 25, yard: 25, meadow: 10, beach: 9, clearcut: 5, mesic_forest: 3, herb_rich_forest: 2.7, dry_heath_forest: 3.3, rocky_forest: 3,
  esker: 3.3, lakeshore: 4, spruce_mire: 2.2, pine_mire: 2.2, open_mire: 2.2, water: 2.2,
};
/** Trees in a square that make it a forest. */
const STAND = 4, TRUCK_ON_SOFT = 0.7, GROUND_RATE = 5, GROUND_DRAG = 1.1;
const SLIDING_GRIP = 0.86, ROLLING_DRAG = 1.1, MAX_TURN = 1.9, BEND_DRAG = 0.12, STEER_RATE = 7, TURN_DAMPING = 1.5;
export const MAX_STEER = 0.6;
/** The front wheels: how far past their best slip, how fast in and back, rad/s, and the share of a slide they steer against by themselves. */
const PAST_PEAK = 1.35, TURN_IN = 1.9, TURN_BACK = 3.4, COUNTER = 0.85, HELD_COUNTER = 0.45;
/** A slide under power goes towards an angle that the stick picks. */
const AIMED = 0.62, AIM_RATE = 2.6, AIM_FOLLOWS = 6;
/** The same on gravel. */
const L = { slip: 0.5, lifted: 0.3, gives: [7, 14], aim: 2.3, swing: 5.5, opens: 0.45, handSlip: 1.2, handSwing: 8, handOpens: 1.5, handGrip: 0.35, turnIn: 2.6, sliding: 1.17 } as const;
const PULL_HOLDS = 0.22, FORWARD = 0.13, BACK = 0.05, HAND_GRIP = 0.2, SLIDES_FROM = 1.25, DRIFTS = 6, SLIDE_RATE = 9, BITE_RATE = 2.8, HAND_BRAKING = 4, HAND_STOPPING = 11;
/** Under the first of these the wheels only roll; over the second the tyres slip. */
const TYRES = [2.5, 7] as const;
const HILL = 0.6, BANK = 0.35, BANK_FROM = 0.42, BANK_COST = 3, BANK_REST = 0.25, /** An axle that steps this far in a frame, metres, met a kerb. */ KERB = 0.05, BANK_BELOW = 1;
const LOCK_PEDAL = 0.8, LOCK_SPEED = 7, LOCK_RATE = 7, LOCK_SKID = 0.8, LOCK_DIVE = 0.024, DRIFT_DRAG = 0.34;
const DAMPING = 0.28, SQUAT = 0.0042, ROLL = 0.095, ROLL_AT = 20, TRAVEL = 0.11, TILT = 0.11, LOWEST = 0.17, CLIMB_S = 0.12, REACH = 0.06, FLIES = 6, HANG = 0.07, NOSE_RATE = 1.2, LANDS = 0.55, LANDS_HARD = 0.8;
const BOUNCE = 0.25, HEDGE_BOUNCE = 0.08, SCRAPE_DRAG = 0.8, SCRAPE_TURN = 5, SCRAPES = 6;
/** The share of the speed that a knocked over sign or bin takes. */
const SIGN_LOSS = 0.06;
const STEP = 1 / 120, MOVE = 0.6, MARK_SLIP = 0.12, GRAVITY = 9.81, DEEP = 0.5, FLOOR_CLEAR = 0.12, SETTLE = 14;
/** A car deeper than this in another was not driven into it. Weight by the box around it; over `HEAVY` a knock sounds like a lorry's. */
const CAR_DEEPEST = 0.9, KG = 125, HEAVY = 6000;

/** A car's measures: its box, and its wheels as x, radius, z with the front along +z. */
export interface Shape extends Size { wheels: readonly (readonly number[])[]; sweeps?: boolean }

/** The share of its grip a tyre gives at a slip counted in its best one, `past` of it far beyond. */
function tyre(slip: number, past: number): number { const x = Math.abs(slip); return (x < 1 ? Math.sin(x * Math.PI / 2) : lerp(1, past, smoothstep(1, 3, x))) * Math.sign(slip); }

export class DrivenCar {
  readonly gears = new Gears(); readonly tip = new Tip(); readonly frame: Frame;
  size: Size = { long: 4.4, wide: 1.8, high: 1.5 }; truck = false; sweeps = false; brushing = false;
  x = 0; y = 0; z = 0; heading = 0; /** Where it moves, and how fast, m/s; backwards below 0. */ travel = 0; speed = 0;
  turning = 0; pitch = 0; lean = 0; /** Of the drawn front wheels, and how far the wheels have rolled. */ steer = 0; rolled = 0;
  /** The body's height, pitch and lean on its springs. */ body = { y: 0, pitch: 0, lean: 0 };
  /** How hard the rear slides, 0 to 1, and how far the brakes lock the wheels. */ slide = 0; lock = 0;
  sliding = false; airborne = false; braking = false; handbrake = false;
  ground: Ground = 'road'; gravel = false;
  /** The tyres' pull to the left, m/s². */ sideways = 0;
  front = 1.3; rear = 1.3; track = 1.5; wheel = 0.32;
  private base = 2.6; private is = CAR; private top = CAR.top; private pull = CAR.pull; private groundSpeed = CAR.top;
  private readonly hold = [...ROAD]; private turnedTo = 0; private rise = 0; private climb = 0; private freeY = -Infinity; private freeRise = 0;
  private readonly push = { y: 0, pitch: 0, lean: 0 }; private readonly before = { y: 0, pitch: 0, lean: 0 };
  private bankRest = 0; private frontAt = 0; private rearAt = 0; private frontWas = NaN; private rearWas = NaN;

  private readonly city: City; private readonly say: Heard;
  constructor(city: City, say: Heard) { this.city = city; this.say = say; this.frame = new Frame(say); }

  /** Another car on the same spot. */
  fit(shape: Shape): void {
    const { long, wide, high, wheels } = shape, truck = long > CAR_LONG, is = truck ? TRUCK : CAR;
    this.size = { long, wide, high }; this.truck = truck; this.is = is; this.sweeps = !!shape.sweeps; this.brushing = false;
    this.top = this.sweeps ? SWEEPER_TOP : is.top; this.pull = this.sweeps ? TRUCK.pull : is.pull; this.gears.fit(truck);
    const xs = wheels.map(w => w[0]!), zs = wheels.map(w => w[2]!);
    this.front = Math.max(...zs, 0.5); this.rear = Math.max(-Math.min(...zs), 0.5); this.base = this.front + this.rear;
    this.track = Math.max(Math.max(...xs) - Math.min(...xs), 0.5); this.wheel = Math.max(Math.min(...wheels.map(w => w[1]!)), 0.1);
  }

  /** Puts it down somewhere, standing. */
  place(x: number, z: number, heading: number, y = this.city.height(x, z, Infinity)): void {
    Object.assign(this, { x, z, y, heading, travel: heading, speed: 0, turning: 0, steer: 0, slide: 0, lock: 0, sliding: false, airborne: false, turnedTo: 0, rise: 0, climb: 0, freeY: -Infinity, freeRise: 0, frontWas: NaN, bankRest: 0, groundSpeed: this.top });
    this.tip.reset(); this.frame.reset(); this.gears.reset(); this.feel(1); this.settle(0); this.swing(0, 0, 0);
  }

  /** From where it moves to where it points; over 0 with the nose to the left. */
  get slip() { return turned(this.travel, this.heading); }
  /** Metres a second at most. */ get most() { return this.top; }
  get offWheels() { return this.airborne || this.tip.helpless; }
  /** How far the rear slides across the way it points, 0 to 1, and with locked wheels counted in. */
  get across() { return !this.offWheels && Math.abs(this.speed) > 2 ? smoothstep(MARK_SLIP, 0.45, Math.abs(this.slip)) * this.slide : 0; }
  get skid() { return this.offWheels || Math.abs(this.speed) <= 2 ? 0 : Math.max(this.across, this.handbrake ? 0.6 : this.lock * this.lock * LOCK_SKID); }

  /** One frame: `pedal` 1 drives and -1 brakes, `turn` 1 is full left. */
  advance(seconds: number, pedal: number, turn: number, handbrake: boolean, cars: readonly Near[]): void {
    if (!(seconds > 0)) return;
    if (this.tip.helpless) { pedal = turn = 0; handbrake = false; }
    this.handbrake = handbrake;
    const from = this.travel, speedBefore = this.speed, steps = Math.max(Math.ceil(seconds / STEP - 1e-6), 1), dt = seconds / steps; let mx = 0, mz = 0;
    this.feel(seconds);
    // In small steps, so the car handles the same at any frame rate.
    for (let i = 0; i < steps; i++) {
      const rolled = this.speed;
      this.drive(dt, pedal);
      // The wheels only spin in the air.
      if (this.airborne) this.speed = rolled;
      else if (this.tip.helpless) { this.speed = towards(rolled, 0, SCRAPES * dt); this.turning = towards(this.turning, 0, 2 * dt); }
      this.bend(dt, pedal, turn);
      mx -= Math.sin(this.travel) * this.speed * dt; mz -= Math.cos(this.travel) * this.speed * dt;
    }
    this.steer = towards(this.steer, clamp(this.turnedTo, -MAX_STEER, MAX_STEER), STEER_RATE * seconds);
    if (!handbrake) this.rolled = wrap(this.rolled + this.speed * seconds / this.wheel);
    this.sideways = turned(from, this.travel) / seconds * this.speed;
    // In short moves, so a fast car does not pass through a wall between two frames.
    const flat = Math.cos(this.pitch), moves = Math.max(Math.ceil(Math.hypot(mx, mz) * flat / MOVE), 1);
    for (let i = 0; i < moves; i++) { this.move(mx * flat / moves, mz * flat / moves); if (this.collide(seconds / moves, cars)) break; }
    this.settle(seconds);
    const ahead = (this.speed - speedBefore) / seconds;
    this.over(seconds);
    this.swing(seconds, ahead, this.sideways);
    const { body } = this;
    this.frame.advance(seconds, body.y - this.y, body.pitch - this.pitch, body.lean - this.lean, this.offWheels ? -Infinity : this.buried(), Math.abs(this.speed));
  }

  /** The tyres push the car aside as hard as they slip, up to what the ground holds, and the two axles' pushes turn it: a turn takes a moment to begin and to end, and it slides when the rear lets go. */
  private bend(dt: number, pedal: number, turn: number): void {
    const { hold, base, speed, slide, is } = this, slip = this.slip, pace = Math.abs(speed), peak = hold[3]!, most = is.grip * hold[0]!, sliding = speed >= 0 ? -slip : 0;
    // Full lock when slow, at speed no further than the grip has use for, and against a slide.
    const lock = Math.min(Math.atan(base / is.bend), peak * PAST_PEAK + base * most / Math.max(pace * pace, 1));
    const counter = COUNTER * lerp(1, HELD_COUNTER, clamp(-turn * Math.sign(sliding), 0, 1));
    const wanted = turn * lock + clamp(sliding, -0.9, 0.9) * counter * smoothstep(TYRES[0], TYRES[1], pace), loose = this.truck ? 0 : hold[6]!;
    const at = this.turnedTo = towards(this.turnedTo, wanted, (Math.abs(wanted) > Math.abs(this.turnedTo) ? lerp(TURN_IN, L.turnIn, loose) : TURN_BACK) * dt);
    if (this.offWheels) { this.heading = wrap(this.heading + this.turning * dt); return; }
    const tyres = smoothstep(TYRES[0], TYRES[1], speed), rolling = speed * Math.tan(clamp(at, -lock, lock)) / base, soon = eased(14, dt);
    if (tyres <= 0) {
      this.turning = lerp(this.turning, rolling, soon); this.heading = wrap(this.heading + this.turning * dt); this.travel = lerpTurn(this.travel, this.heading, soon);
      this.slides(dt, 0);
      return;
    }
    const ahead = Math.max(pace * Math.cos(slip), 1), aside = pace * Math.sin(sliding), { front, rear, gears } = this;
    const pull = pedal > 0 ? gears.load : 0, brake = clamp(-pedal, 0, 1), low = 1 - 0.6 * clamp((gears.gear - 1) / 4, 0, 1);
    const frontGrip = most * (1 + FORWARD * brake - BACK * pull) * (1 - 0.35 * this.lock);
    let rearGrip = most * hold[4]! * (1 - FORWARD * brake * 1.3 - (pedal <= 0 ? FORWARD * 0.5 : 0) + BACK * pull) * (1 - hold[5]! * pull * low) * (1 - PULL_HOLDS * pull * slide);
    if (this.handbrake) rearGrip *= lerp(HAND_GRIP, L.handGrip, loose);
    const frontSlip = at - Math.atan2(aside + front * this.turning, ahead), rearSlip = -Math.atan2(aside - rear * this.turning, ahead), past = lerp(SLIDING_GRIP, L.sliding, loose);
    const frontPush = frontGrip * tyre(frontSlip / peak, past) * rear / base, rearPush = rearGrip * tyre(rearSlip / peak, past) * front / base, before = this.turning;
    let rate = before + ((frontPush * front - rearPush * rear) / (front * rear * is.weight) - TURN_DAMPING * before) * dt;
    const bends = (frontPush + rearPush) * Math.cos(slip) / Math.max(pace, 1), gas = clamp(pedal * 1.5, 0, 1);
    if (!this.handbrake) rate = lerp(rate, bends + AIM_RATE * (turn * AIMED * gas - slip), slide * (1 - loose) * eased(AIM_FOLLOWS, dt));
    if (loose > 0) {
      const thrown = this.handbrake && Math.abs(turn) > 0.1, some = lerp(L.lifted, 1, gas), aim = turn * (thrown ? L.handSlip : L.slip * some);
      let opens = L.aim * (aim - slip);
      if (thrown) opens = clamp(opens, -L.handOpens, L.handOpens);
      else if (slip * Math.sign(opens) > lerp(-0.15, 0, slide)) opens = clamp(opens, -L.opens, L.opens);
      const swung = towards(before, bends + opens, (thrown ? L.handSwing : L.swing) * dt);
      rate = lerp(rate, swung, loose * (thrown ? 1 : Math.max(slide, Math.abs(turn) * some * smoothstep(L.gives[0], L.gives[1], pace))));
    }
    this.turning = lerp(lerp(rate, rolling, soon), rate, tyres);
    this.heading = wrap(this.heading + this.turning * dt);
    this.travel = lerpTurn(wrap(this.travel + bends * dt), this.heading, (1 - tyres) * soon);
    this.slides(dt, Math.abs(rearSlip) / peak);
  }

  private slides(dt: number, slip: number): void {
    this.sliding = this.speed > DRIFTS * 0.7 && (slip > SLIDES_FROM || (this.sliding && slip > 0.8));
    this.slide = towards(this.slide, this.sliding ? 1 : 0, (this.sliding ? SLIDE_RATE : BITE_RATE) * dt);
  }

  /** Soft ground lowers the speed the car can hold; in the air it does nothing. */
  private feel(seconds: number): void {
    if (this.airborne) return;
    let ground = this.city.ground(this.x, this.z, this.y + 1);
    // A gravel road is a road to all but the tyres, the dirt and the sounds.
    this.gravel = ground === 'gravel';
    if (this.gravel) ground = 'road';
    const to = this.gravel || ground === 'yard' || ground === 'beach' ? LOOSE : ground === 'road' ? ROAD : SOFT, soon = eased(GROUND_RATE * 2, seconds);
    for (let i = 0; i < to.length; i++) this.hold[i] = lerp(this.hold[i]!, to[i]!, soon);
    if (ground.endsWith('_forest') && this.city.trees(this.x, this.z) < STAND) ground = 'meadow';
    this.ground = ground;
    const slow = GROUND_SPEED[ground], held = Math.min(this.brushing ? SWEEPING : this.top, slow === undefined ? Infinity : slow * (this.truck ? TRUCK_ON_SOFT : 1));
    this.groundSpeed = lerp(Math.min(this.groundSpeed, this.top), held, eased(GROUND_RATE, seconds));
  }

  private drive(dt: number, pedal: number): void {
    const { hold, is, groundSpeed } = this; let v = this.speed;
    this.braking = pedal < 0 && v > 0.1;
    this.lock = towards(this.lock, pedal <= -LOCK_PEDAL && v > LOCK_SPEED && !this.airborne ? 1 : 0, LOCK_RATE * dt);
    const pull = this.gears.advance(dt, v, pedal, this.slide, this.handbrake);
    if (pedal > 0 && !(this.handbrake && !this.sliding)) {
      if (v < 0) { this.braking = true; v = Math.min(v + is.brakes * hold[1]! * dt, 0); }
      else v += this.pull * hold[2]! * pull * Math.max(1 - (v / Math.min(this.top, groundSpeed)) ** 1.5, -0.3) * dt;
    } else if (pedal < 0) v = v > 0 ? Math.max(v + pedal * is.brakes * hold[1]! * dt, 0) : Math.max(v - this.pull * 0.6 * dt, -REVERSE);
    else v = towards(v, 0, (ROLLING_DRAG + Math.abs(v) * 0.03) * dt);
    if (this.handbrake) v = towards(v, 0, (this.sliding || Math.abs(this.turning) > 0.35 ? HAND_BRAKING : HAND_STOPPING) * hold[1]! * dt);
    if (!this.airborne && Math.abs(v) > 0.5) v -= GRAVITY * HILL * Math.sin(this.pitch) * dt;
    v -= Math.sign(v) * Math.max(Math.abs(v) - groundSpeed, 0) * GROUND_DRAG * dt;
    // Hard bends and tyres dragged sideways cost speed.
    v -= v * BEND_DRAG * Math.min(Math.abs(this.turning) / MAX_TURN, 1) * dt;
    this.speed = v - v * DRIFT_DRAG * Math.abs(Math.sin(this.slip)) * dt;
  }

  /** Deep water and the edge of the map stop it. */
  private move(dx: number, dz: number): void {
    const x = this.x + dx, z = this.z + dz, water = this.city.water(x, z);
    if ((water > this.y && water - height(this.city, x, z, this.y) > DEEP) || leaves(this.city, x, z, dx, dz)) { this.speed = 0; return; }
    this.x = x; this.z = z;
  }

  /** Pushes the car out of what it hits, a circle at its nose, its tail and between. The speed into a wall bounces back a little, the rest scrapes along it and turns the car. */
  private collide(seconds: number, cars: readonly Near[]): boolean {
    const ax = -Math.sin(this.heading), az = -Math.cos(this.heading), { long, wide, high } = this.size, radius = wide / 2, reach = Math.max(long / 2 - radius, 0), n = Math.max(Math.ceil(reach / radius), 1);
    let vx = -Math.sin(this.travel) * this.speed, vz = -Math.cos(this.travel) * this.speed, struck = false; this.city.bins.clear(this.x, this.z, ax * reach, az * reach, radius);
    for (let i = -n; i <= n; i++) {
      const cx = this.x + ax * reach * i / n, cz = this.z + az * reach * i / n, c = touch(this.city, cars, cx, cz, radius, this.y, true);
      if (!c) continue;
      const { solid, car, nx, nz, depth } = c;
      if (isSign(solid)) {
        const pace = Math.abs(this.speed); if (pace > 0.5) solid.fall(vx, vz); else solid.fall(-nx, -nz);
        this.say('sign', pace); this.speed *= 1 - SIGN_LOSS; vx *= 1 - SIGN_LOSS; vz *= 1 - SIGN_LOSS; continue;
      }
      if (isBin(solid) && this.city.bins.push(solid, vx, vz, nx, nz)) { this.say('bin', -(vx * nx + vz * nz)); this.speed *= 1 - SIGN_LOSS; vx *= 1 - SIGN_LOSS; vz *= 1 - SIGN_LOSS; continue; }
      // Traffic drives by its own rules: it does not shove a car that waits in its way.
      if (car && (depth > CAR_DEEPEST || (Math.hypot(car.vx, car.vz) > 0.5 && vx * nx + vz * nz > -0.3))) continue;
      this.x += nx * depth; this.z += nz * depth;
      const into = (vx - (car?.vx ?? 0)) * nx + (vz - (car?.vz ?? 0)) * nz;
      if (into >= 0) continue;
      struck = true;
      // What of the speed is lost: all of it to a wall, less to a lighter car, and less still off its middle.
      let lost = 1, heavy = false;
      if (car) {
        const kg = car.long * car.wide * car.high * KG, arm = (cz - nz * radius - car.z) * nx - (cx - nx * radius - car.x) * nz, mass = kg / (1 + arm * arm / ((car.long ** 2 + car.wide ** 2) / 12));
        lost = mass / (mass + long * wide * high * KG); heavy = kg > HEAVY;
      }
      this.say(solid.made === 'hedge' || solid.made === 'fence' ? solid.made : heavy ? 'hit_heavy' : solid.made === 'bin' ? 'hit_metal' : `hit_${solid.made}`, -into);
      if (solid.made !== 'hedge') this.say('scrape', Math.hypot(vx - nx * into, vz - nz * into));
      const back = into * (1 + (solid.made === 'hedge' ? HEDGE_BOUNCE : BOUNCE)) * lost, drag = Math.exp(-SCRAPE_DRAG * seconds);
      vx = (vx - nx * back) * drag; vz = (vz - nz * back) * drag;
      this.speed = Math.hypot(vx, vz);
      if (this.speed < 0.1) { this.speed = 0; this.travel = this.heading; }
      else if (vx * ax + vz * az >= 0) { this.travel = Math.atan2(-vx, -vz); this.heading = lerpTurn(this.heading, this.travel, eased(SCRAPE_TURN, seconds)); }
      // Thrown back: the car rolls backwards.
      else { this.speed = -Math.min(this.speed, REVERSE); this.travel = Math.atan2(vx, vz); }
    }
    return struck;
  }

  /** Height, pitch and lean from the ground under its wheels. */
  private settle(seconds: number): void {
    const { city, x, z, front, rear, base, track } = this, from = this.y, ax = -Math.sin(this.heading), az = -Math.cos(this.heading), sx = -az * track / 2, sz = ax * track / 2;
    const fl = height(city, x + ax * front - sx, z + az * front - sz, from), fr = height(city, x + ax * front + sx, z + az * front + sz, from);
    const bl = height(city, x - ax * rear - sx, z - az * rear - sz, from), br = height(city, x - ax * rear + sx, z - az * rear + sz, from);
    this.banks(seconds, (fl + fr) / 2, (bl + br) / 2);
    const weight = seconds > 0 ? eased(SETTLE, seconds) : 1, rises = (fl + fr - bl - br) / 2;
    // Over a hump between the wheels the floor rides on it.
    const ground = Math.max(lerp((bl + br) / 2, (fl + fr) / 2, rear / base), height(city, x, z, from) - FLOOR_CLEAR);
    // On a slope the height moves with the car, so only the change of slope is smoothed.
    let y = from + this.speed * Math.sin(this.pitch) * seconds;
    if (this.airborne) {
      this.rise -= GRAVITY * seconds; y = from + this.rise * seconds;
      this.pitch = lerp(this.pitch, clamp(Math.atan2(this.rise, Math.max(Math.abs(this.speed), 1)) * Math.sign(this.speed), -0.3, 0.3), eased(NOSE_RATE, seconds));
      if (y <= ground) { y = ground; this.land(Math.max(this.speed * rises / base - this.rise, 0)); }
    } else if (seconds > 0 && ground < y - 0.35) this.fly(Math.min(this.climb, 0));
    else {
      y = lerp(y, ground, weight); this.pitch = lerp(this.pitch, Math.atan2(rises, base), weight);
      const level = (fl + bl - fr - br) / 2;
      this.tip.trip(this.size, track, this.speed * Math.sin(this.slip), Math.tan(this.lean) - level / track);
      this.lean = lerp(this.lean, Math.atan2(level, track), weight);
      if (seconds > 0) {
        this.climb = lerp(this.climb, (y - from) / seconds, 1 - Math.exp(-seconds / CLIMB_S));
        this.freeRise -= GRAVITY * seconds; this.freeY += this.freeRise * seconds;
        if (this.freeY <= y || Math.abs(this.speed) < FLIES) { this.freeY = y; this.freeRise = this.climb; } else if (this.freeY > y + REACH) this.fly(this.freeRise);
      }
    }
    this.y = y;
  }
  private fly(rise: number): void { this.airborne = true; this.rise = rise; }
  /** Down again, `hard` m/s into the ground. */
  private land(hard: number): void {
    this.airborne = false; this.climb = 0; this.freeY = -Infinity; this.push.y -= hard * LANDS;
    if (hard > LANDS_HARD) this.say('bank', hard);
  }
  private over(seconds: number): void {
    const { tip } = this;
    if (this.airborne && tip.angle === 0) return;
    const now = tip.advance(seconds, this.size, this.track, this.lean, this.airborne ? 0 : this.sideways, this.speed);
    if (now === 'side') this.say(this.truck ? 'hit_heavy' : 'hit_metal', tip.fell);
    else if (now) { this.push.y -= tip.fell * LANDS; this.say('bank', tip.fell); }
  }

  /** The far side of a ditch, or any bank an axle runs up: it takes speed, throws the body up and is heard. */
  private banks(seconds: number, front: number, rear: number): void {
    const frontOld = this.frontAt, rearOld = this.rearAt;
    this.bankRest = Math.max(this.bankRest - seconds, 0); this.frontAt = front; this.rearAt = rear;
    if (!(seconds > 0) || Number.isNaN(this.frontWas) || Math.min(front, rear) < this.y - BANK_BELOW) { this.frontWas = front; this.rearWas = rear; return; }
    // In short pieces, so a fast car meets the same bank as a slow one.
    const pace = Math.abs(this.speed), metres = pace * seconds, pieces = Math.max(Math.ceil(metres / 0.1), 1), soon = 1 - Math.exp(-metres / pieces / BANK); let mostFront = 0, mostRear = 0;
    for (let i = 1; i <= pieces; i++) {
      const f = lerp(frontOld, front, i / pieces), r = lerp(rearOld, rear, i / pieces);
      this.frontWas = lerp(this.frontWas, f, soon); this.rearWas = lerp(this.rearWas, r, soon);
      const sf = (f - this.frontWas) / BANK, sr = (r - this.rearWas) / BANK;
      mostFront = Math.max(mostFront, sf); mostRear = Math.max(mostRear, sr);
      this.speed *= Math.exp(-BANK_COST * (Math.max(sf - BANK_FROM, 0) + Math.max(sr - BANK_FROM, 0)) * metres / pieces);
    }
    const step = Math.max(Math.abs(front - frontOld), Math.abs(rear - rearOld)) - Math.abs(Math.tan(this.pitch)) * metres; if (step > KERB && this.ground === 'road' && pace > 1) this.say('kerb', pace);
    const slope = Math.max(mostFront, mostRear);
    if (slope < BANK_FROM || this.bankRest > 0 || pace < 1.5) return;
    this.bankRest = BANK_REST;
    const jolt = pace * slope * 0.6;
    this.push.y += Math.min(jolt * 0.16, 1.2); this.push.pitch += Math.min(jolt * 0.12, 0.9) * (mostFront > mostRear ? 1 : -1);
    this.say('bank', jolt);
  }

  /** The body follows the wheels through springs, pushed by the car's own pull in m/s²: it squats, dives, leans out of a bend and bounces. */
  private swing(seconds: number, ahead: number, sideways: number): void {
    const { body, push, before, is: { spring } } = this, { y, pitch, lean } = this;
    if (!(seconds > 0)) { for (const to of [body, before]) { to.y = y; to.pitch = pitch; to.lean = lean; } push.y = push.pitch = push.lean = 0; return; }
    // A climb this fast is a step in the ground, not a slope.
    const gy = clamp((y - before.y) / seconds, -12, 12), gp = clamp((pitch - before.pitch) / seconds, -2, 2), gl = clamp((lean - before.lean) / seconds, -2, 2);
    before.y = y; before.pitch = pitch; before.lean = lean;
    const ry = y + (this.airborne ? HANG : 0), rp = pitch + clamp(ahead, -14, 12) * SQUAT - LOCK_DIVE * this.lock, rl = lean + ROLL * Math.tanh(sideways / ROLL_AT);
    const steps = Math.max(Math.ceil(seconds / STEP - 1e-6), 1), dt = seconds / steps, k = spring * spring, d = 2 * DAMPING * spring;
    for (let i = 0; i < steps; i++) {
      push.y += ((ry - body.y) * k - (push.y - gy) * d) * dt; push.pitch += ((rp - body.pitch) * k - (push.pitch - gp) * d) * dt; push.lean += ((rl - body.lean) * k - (push.lean - gl) * d) * dt;
      body.y += push.y * dt; body.pitch += push.pitch * dt; body.lean += push.lean * dt;
    }
    body.y = clamp(body.y, y - TRAVEL, y + TRAVEL); body.lean = clamp(body.lean, lean - TILT, lean + TILT);
    // Neither end touches the road.
    const most = clamp((LOWEST + body.y - y) / (this.size.long / 2), 0, TILT);
    body.pitch = clamp(body.pitch, pitch - most, pitch + most);
  }

  /** How deep the ground reaches into the floor, at its middle or under either end, metres. */
  private buried(): number {
    const { body, x, z } = this, ax = -Math.sin(this.heading), az = -Math.cos(this.heading), end = this.size.long / 2, tilt = end * Math.tan(body.pitch);
    return Math.max(height(this.city, x, z, this.y) - body.y - FLOOR_CLEAR, height(this.city, x + ax * end, z + az * end, this.y) - body.y - tilt - LOWEST, height(this.city, x - ax * end, z - az * end, this.y) - body.y + tilt - LOWEST);
  }
}
