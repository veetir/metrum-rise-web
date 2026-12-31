// SPDX-License-Identifier: GPL-3.0-or-later
/** The page that is up until the game can be played. It looks like the menu that follows it, and has something to read meanwhile. Its looks are in index.html, to be there first. */
import { scale } from './dom.ts';
import { homeTip } from './handheld.ts';

/** What is fetched, in turn. */
export const STEPS = ['Land', 'Forest and water', 'Roads', 'Cars and people', 'Building sites', 'Jet ski', 'Helicopter', 'Town'] as const;

/** Where the bar stands when each begins, in hundredths: the first brings the simulation, by far the most. */
export const FROM: readonly number[] = [0, 50, 55, 60, 70, 75, 80, 90, 100];

/** What is said meanwhile. */
export const SAID = ['Heating the sauna', 'Hiding the sun until June', 'Filling the lakes', 'Boiling the coffee', 'Raking the forest', 'Waking the bears', 'Feeding the mosquitoes', 'Losing one mitten', 'Hiding the potholes', 'Salting the roads', 'Stacking firewood'];
/** All of it in an order of its own each time; more coffee only after the first. */
export function shuffled(chance = Math.random): string[] {
  const all = [...SAID]; for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(chance() * (i + 1)); [all[i], all[j]] = [all[j]!, all[i]!]; }
  all.splice(all.indexOf('Boiling the coffee') + 1, 0, 'Boiling more coffee'); return all;
}

export class Loading {
  /** Whether it is still up. */ up = true;
  private readonly root = document.getElementById('loading')!; private readonly word = this.root.querySelector('span')!; private readonly bar = this.root.querySelector('i')!; private readonly share = this.root.querySelector('em')!;
  private readonly mute = (e: Event) => { e.stopImmediatePropagation(); };
  private readonly fit = () => this.root.style.setProperty('zoom', String(scale()));
  private readonly said = shuffled(); private at = 0; private readonly say = () => { this.word.textContent = this.said[this.at++ % this.said.length]!; }; private readonly talk = setInterval(this.say, 2500);
  constructor() { this.say(); this.come?.observe({ type: 'resource' }); addEventListener('keydown', this.mute, { capture: true }); addEventListener('resize', this.fit); this.fit(); this.next('Land'); const tip = homeTip(); if (tip) this.root.lastElementChild!.before(tip); }
  private step = 0; private files = 0;
  /** Each file that comes moves the bar on, but never into the next step: nobody knows how many there will be. */
  private readonly come = typeof PerformanceObserver === 'undefined' ? undefined : new PerformanceObserver(list => { if (this.step) this.part(1 - 0.98 ** (this.files += list.getEntries().length)); });
  /** What came before is there; this is fetched now. */
  next(step: typeof STEPS[number]): void { this.step = STEPS.indexOf(step); this.files = 0; this.part(0); }
  /** So much of the step is done, 0 to 1. */
  part(share: number): void { const from = FROM[this.step]!, at = Math.floor(from + (FROM[this.step + 1]! - from) * share); this.bar.style.width = this.share.textContent = `${at}%`; }
  /** Shows the game. */
  done(): void { if (!this.up) return; this.up = false; clearInterval(this.talk); this.come?.disconnect(); removeEventListener('keydown', this.mute, { capture: true }); removeEventListener('resize', this.fit); this.root.remove(); }
}
export const loading = typeof document === 'undefined' ? undefined! : new Loading();
