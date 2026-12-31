// SPDX-License-Identifier: GPL-3.0-or-later
/** What the player sees of a job over the road: where to and how far, the pay and what it is multiplied by, and what came in. */
import { coloured, el } from '../ui/dom.ts';
import type { Jobs } from './jobs.ts';
import { distance } from './names.ts';

const POPS = 2600, SAID = 4000;
/** Text or a number that the page is only told when it is another one. */
class Told { private was: string | number = ''; readonly on: HTMLElement; constructor(on: HTMLElement) { this.on = on; }
  is(value: string | number, text?: () => string): void { if (value === this.was) return; this.was = value; this.on.textContent = text ? text() : String(value); } }
class Bar { private was = -2; readonly on: HTMLElement; private readonly fill: HTMLElement; constructor(as: string) { this.fill = el('i'); this.on = el('div', `bar ${as}`, this.fill); }
  is(share: number): void { const n = share < 0 ? -1 : Math.round(share * 100); if (n === this.was) return; this.was = n; this.on.hidden = n < 0; this.fill.style.width = `${Math.max(n, 0)}%`; } }

export class JobCard {
  readonly box = el('div', 'job'); private readonly card = el('div', 'to'); private readonly title = new Told(el('b')); private readonly place = new Told(el('span')); private readonly metres = new Told(el('strong')); private readonly pay = new Told(el('strong')); private readonly times = new Told(el('em'));
  private readonly hold = new Bar('hold'); private readonly health = new Bar('health'); private readonly load = new Bar('load'); private readonly full = new Told(el('span')); private readonly money: HTMLElement; private readonly truck: HTMLElement; private readonly pop = el('div', 'pop'); private readonly earned = new Told(el('span')); private readonly sum: HTMLElement; private falls = 0; private shown = false;
  constructor() {
    this.money = el('div', 'money', el('div', '', coloured('money'), this.pay.on, this.times.on), this.hold.on); this.truck = el('div', 'truck', coloured('waste'), this.load.on, this.full.on); this.sum = el('div', 'sum', coloured('money'), this.earned.on);
    this.card.append(el('div', 'words', this.title.on, this.place.on, this.health.on), this.metres.on, this.money); this.box.append(this.card, this.truck, this.pop, this.sum); this.card.hidden = this.truck.hidden = this.pop.hidden = this.sum.hidden = true;
  }
  show(jobs: Jobs): void {
    const { card: c } = jobs, on = c.title !== ''; if (on !== this.shown) { this.shown = on; this.card.hidden = !on; }
    if (on) {
      this.title.is(c.title); this.place.is(c.place); this.metres.is(c.metres < 0 ? -1 : c.metres < 995 ? Math.round(c.metres / 10) * 10 : Math.round(c.metres / 100) * 100, () => c.metres < 0 ? '' : distance(c.metres));
      const paid = c.pay > 0; if (this.money.hidden === paid) this.money.hidden = !paid; if (paid) { this.pay.is(c.pay); this.times.is(c.times, () => c.times > 1 ? `×${c.times}` : ''); this.hold.is(c.times > 1 ? c.hold : -1); } this.health.is(c.health);
    }
    const loads = c.load >= 0; if (this.truck.hidden === loads) this.truck.hidden = !loads; if (loads) { this.load.is(c.load); this.full.is(Math.round(c.load * 100), () => `${Math.round(c.load * 100)} %`); }
    if (jobs.earned) { this.earned.is(jobs.earned); if (this.sum.hidden) this.sum.hidden = false; }
  }
  paid(amount: number): void { this.tell(el('b', '', coloured('money'), `+${amount}`), POPS); }
  say(line: string): void { this.tell(el('span', '', line), SAID); }
  private tell(what: HTMLElement, long: number): void { this.pop.replaceChildren(what); this.pop.hidden = false; clearTimeout(this.falls); this.falls = window.setTimeout(() => { this.pop.hidden = true; }, long); }
}
