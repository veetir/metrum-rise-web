// SPDX-License-Identifier: GPL-3.0-or-later
/** The card of a person or a lorry, filled again as they go. It opens at the left edge, for the camera keeps them in the middle, and stays where it was left for whoever is next. */
import { el, plain } from '../dom.ts';
import { band, Card } from './card.ts';
import { tellPerson, Way, type PersonTelling } from './person.ts';
import type { AgentInspection, PlaceInfo } from './source.ts';

let left: readonly [number, number] | undefined;

export class PersonCard {
  readonly card: Card;
  private readonly way = new Way(); private readonly go: (to: PlaceInfo) => void; private readonly again: HTMLButtonElement;
  private said = ''; private readonly far = el('b', 'far'); private readonly behind = el('i'); private walker: HTMLElement | undefined;

  /** `go` is told of a building that was pressed, `follow` that the camera should follow them again. */
  constructor(go: (to: PlaceInfo) => void, follow: () => void, closed?: () => void) {
    this.go = go; this.card = new Card('Person', 292, closed); this.card.moved = () => { left = this.card.at; };
    this.again = el('button', 'follow', 'Follow'); this.again.hidden = true; this.again.addEventListener('click', follow); this.card.root.querySelector('.cross')!.before(this.again);
  }
  /** Whether the camera follows them; if not, the card offers it. */
  set following(on: boolean) { this.again.hidden = on; }

  show(a: AgentInspection): void {
    const t = tellPerson(a), said = JSON.stringify({ ...t, trip: t.trip && { ...t.trip, left: '' } });
    // Rows are made again only when they say something else, so that a press on one is not lost.
    if (said !== this.said) { this.said = said; this.fill(t); }
    if (t.trip) { this.far.textContent = t.trip.left; const share = `${this.way.follow(a) * 100}%`; this.behind.style.width = share; this.walker!.style.left = share; }
  }
  private link(to: PlaceInfo): HTMLElement { const b = el('button', 'link', to.name); b.title = to.name; b.addEventListener('click', () => this.go(to)); return b; }
  private fill(t: PersonTelling): void {
    const { card } = this, rows: HTMLElement[] = []; card.name(t.title, t.subtitle, 'service');
    if (t.trip) {
      const { to, mark, end, ink } = t.trip, goal = plain(end); goal.classList.add('goal'); goal.style.color = `var(--${ink})`; this.walker = plain(`marks/${mark}`); this.walker.classList.add('walker', mark);
      rows.push(band('trip', el('span', '', 'Going to'), el('div', '', this.link(to), this.far), el('div', 'way', el('div', 'track', this.behind, this.walker), goal)));
    }
    if (t.trouble) rows.push(band('notice warn', t.trouble));
    rows.push(...t.places.map(([name, to]) => band('line', el('span', '', name), this.link(to))), ...t.lines.map(([name, value]) => band('line', el('span', '', name), el('b', '', value))));
    card.body.replaceChildren(...rows);
    card.stand(...(left ?? [0, (innerHeight - card.root.getBoundingClientRect().height) * 0.4] as const));
  }
}
