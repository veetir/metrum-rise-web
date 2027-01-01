// SPDX-License-Identifier: GPL-3.0-or-later
/** The top bar: the day and time, pause, slower, faster, how many live in the city, and the bar folded down to that number. */
import type { Clock } from '../life/clock.ts';
import { grouped } from './phone/source.ts';

const KEEP = 'top';

export class Top {
  private readonly at: (id: string) => HTMLElement; private readonly clock: Clock; private text = ''; private residents = -1;
  constructor(clock: Clock, at: (id: string) => HTMLElement) {
    this.clock = clock; this.at = at;
    const press = (id: string, what: () => void) => at(id).addEventListener('click', () => { what(); at(id).blur(); this.show(); });
    press('run', () => clock.toggle()); press('slower', () => clock.change(-1)); press('faster', () => clock.change(1));
    const fold = at('fold'), put = (shut: boolean) => { at('top').classList.toggle('shut', shut); fold.title = shut ? 'Show' : 'Hide'; fold.setAttribute('aria-label', fold.title); fold.setAttribute('aria-expanded', String(!shut)); };
    fold.addEventListener('click', () => { const shut = !at('top').classList.contains('shut'); put(shut); fold.blur(); try { localStorage.setItem(KEEP, shut ? 'shut' : 'open'); } catch {} });
    put(localStorage.getItem(KEEP) === 'shut'); this.show();
  }
  /** Called every frame; touches the page only when somebody moves in or out. */
  live(residents: number): void { if (residents !== this.residents) { this.residents = residents; this.at('residents').textContent = grouped(residents); } }
  /** Called every frame; touches the page only once a minute of the city. */
  show(): void {
    const { clock, at } = this, text = clock.text + clock.pace;
    if (text === this.text) return;
    this.text = text; at('clock').textContent = clock.text; at('pace').textContent = clock.pace;
    const on = clock.speed > 0; at('run').dataset.on = String(on); at('run').setAttribute('aria-label', on ? 'Pause' : 'Resume'); at('run').title = on ? 'Pause (Space)' : 'Resume (Space)'; at('pace').classList.toggle('idle', !on);
  }
}
