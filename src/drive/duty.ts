// SPDX-License-Identifier: GPL-3.0-or-later
/** The player's jobs in the city: what `jobs.ts` decides, shown on the road, over it and on the phone. */
import type { JobMarks } from '../render/job_marks';
import { JobPhone } from '../ui/phone/job_phone';
import type { City } from './city';
import type { DrivenCar } from './car';
import type { Speaker } from './ears';
import { JobCard } from './job_card';
import { Jobs, type City as Ask } from './jobs';
import { PAD, type Pads } from './pads';

const PAID = 'world.taxi.paid', STARTED = 'world.taxi.pickup', DOORS = { rear: ['world.drive.door_rear_open', 'world.drive.door_rear_close'], gate: ['world.drive.door_rear_open', 'world.drive.door_rear_close'], truck: ['world.drive.door_truck_open', 'world.drive.door_truck_close'], car: ['world.drive.door_car_open', 'world.drive.door_car_close'] } as const;
/** What of the car's knocks those in it feel: not a stone or a kerb. */
const FELT = new Set(['hit_metal', 'hit_heavy', 'hit_pole', 'bank', 'fence']);
/** A sign or a bin that is knocked over is felt less than what stands. */
const SIGN_FELT = 0.4;

export class Duty {
  readonly jobs: Jobs; readonly card = new JobCard(); private readonly phone: JobPhone; private readonly marks: JobMarks; private readonly city: City; private readonly speaker: Speaker; private at = ''; private readonly ajar = { rear: false, gate: false, side: false, driver: false }; private told = false;
  constructor(ask: Ask, city: City, marks: JobMarks, speaker: Speaker) {
    const { card } = this; this.marks = marks; this.city = city; speaker.prepare([PAID, STARTED, ...DOORS.rear, ...DOORS.truck, ...DOORS.car]); this.speaker = speaker;
    this.jobs = new Jobs(ask, { say: line => { card.say(line); speaker.play('ui.error'); }, paid: n => { card.paid(n); speaker.play(PAID); }, failed: why => { card.say(why); speaker.play('ui.error'); }, started: () => speaker.play(STARTED), offers: () => this.phone.show() }, city);
    this.phone = new JobPhone(this.jobs, () => speaker.play('ui.phone')); marks.hide();
  }
  get phoneUp(): boolean { return this.phone.up; }
  closePhone(): void { this.phone.close(); }
  hear(what: string, by: number): void { if (FELT.has(what)) this.jobs.hit(by); else if (what === 'sign' || what === 'bin') this.jobs.hit(by * SIGN_FELT); }
  /** The player sits in this vehicle. */
  private use(name: string): void { if (name === this.at) return; this.at = name; const { jobs } = this, { work } = jobs; jobs.begin(name); if (jobs.hasPhone && jobs.work !== work) this.phone.begin(); if (!jobs.hasPhone) this.phone.close(); }
  end(): void { if (!this.at) return; this.at = ''; this.jobs.end(); this.phone.close(); this.marks.hide(); this.card.show(this.jobs); }
  /** One frame, in the car or while it waits. */
  step(seconds: number, name: string, car: DrivenCar, drives: boolean, eye: { x: number; z: number }): void {
    if (drives) { this.use(name); this.jobs.advance(seconds, car); } else { if (this.phone.up) this.phone.close(); this.jobs.others(seconds); }
    for (const k of ['rear', 'gate', 'side', 'driver'] as const) { const ajar = this.jobs.parts[k] > 0; if (ajar !== this.ajar[k]) { this.ajar[k] = ajar; this.speaker.play(DOORS[k === 'side' && this.jobs.work === 'garbage' ? 'truck' : k === 'side' || k === 'driver' ? 'car' : k][ajar ? 0 : 1]); } }
    this.marks.group.visible = true; this.marks.show(seconds, this.jobs, this.city, eye); this.card.show(this.jobs);
  }
  /** Whether the vehicle has to stand for its crew; whoever wants to go on is told once. */
  waits(gas: boolean): boolean { const { holds } = this.jobs; if (!holds) { this.told = false; return false; } if (gas && !this.told) { this.told = true; this.card.say(`Wait for ${holds}`); this.speaker.play('ui.error'); this.jobs.helper.callBack(); } return true; }
  /** A key while the player drives; whether it was for the phone. */
  press(code: string): boolean {
    const { phone } = this; if (code === 'Tab' && this.jobs.hasPhone) { phone.toggle(); return true; } if (!phone.up) return false;
    switch (code) { case 'ArrowUp': phone.step(-1); return true; case 'ArrowDown': phone.step(1); return true; case 'ArrowLeft': case 'ArrowRight': return true; case 'Enter': phone.choose(); return true; case 'Escape': phone.close(); return true; }
    return false;
  }
  /** The same with a controller. */
  buttons(pads: Pads): boolean {
    const { phone } = this; if (pads.pressed(PAD.leftShoulder) && this.jobs.hasPhone) { phone.toggle(); return true; } if (!phone.up) return false;
    if (pads.pressed(PAD.up)) phone.step(-1); if (pads.pressed(PAD.down)) phone.step(1); if (pads.pressed(PAD.bottom)) phone.choose(); if (pads.pressed(PAD.right)) phone.close(); return true;
  }
}
