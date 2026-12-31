// SPDX-License-Identifier: GPL-3.0-or-later
/** A road's card: it drawn from above as the player sees it, its size, and the list from which it is made another kind. */
import { footpath, outer, type Kind, type RoadId } from '../../roads/kinds.ts';
import { kindBy, roadIds } from '../../roads/own.ts';
import { el } from '../dom.ts';
import { roadPicture } from '../road_picture.ts';
import { band, Card } from './card.ts';
import { short } from './telling.ts';

const WIDE = 340, HIGH = 112;
const whole = (n: number) => Math.round(n).toLocaleString('en-US');
/** A road as it stands. */
export interface RoadLook { /** Nothing for a road that is none of the menu's. */ kind: RoadId | undefined; look: Kind; /** Metres. */ wide: number; long: number; /** Km/h. */ speed: number }
/** What making it another kind means, or why it cannot be. */
export interface Attempt { why?: string; cost?: number; /** Buildings that go. */ gone?: number; /** Undo does not bring them back. */ lasting?: boolean }
/** What the card asks of the map: to show the road as another kind; to make it that; to go back to how it was. */
export interface RoadHost { attempt(kind: RoadId): Promise<Attempt>; /** The reason when it was not done. */ accept(kind: RoadId): Promise<string | undefined>; forget(): void }

export class RoadCard {
  readonly card: Card;
  private readonly host: RoadHost; private road: RoadLook; private turned = false; private choosing: { kind?: RoadId } | undefined; private above: HTMLCanvasElement | undefined;

  constructor(road: RoadLook, turned: boolean, host: RoadHost, closed: () => void) {
    this.host = host; this.road = road; this.turned = turned;
    this.card = new Card('Road', WIDE, closed);
    this.card.back = () => { if (!this.choosing) return false; this.show(this.road); return true; };
    this.show(road);
  }
  /** Seen against the way it was drawn. */
  set seen(turned: boolean) { if (turned !== this.turned) { this.turned = turned; this.draw(); } }

  /** Shows the road as it is; a kind that was only tried is dropped. */
  show(road: RoadLook): void {
    if (this.choosing) this.host.forget();
    this.choosing = undefined; this.road = road;
    const change = el('button', 'press', 'Change road type'), cells: [string, string][] = [['Width', `${short(road.wide)} m`], ['Length', `${whole(road.long)} m`]];
    // A walkway stays one, and no road becomes one.
    if (!footpath(road.look)) cells.push(['Speed', `${road.speed} km/h`]);
    change.addEventListener('click', () => this.choose(road.kind));
    this.fill(road.look, band('cells', ...cells.map(([name, value]) => el('div', '', el('span', '', name), el('b', '', value)))), ...(footpath(road.look) ? [] : [band('foot', change)]));
  }
  private choose(kind: RoadId | undefined): void {
    const now = this.choosing = kind ? { kind } : {}; this.host.forget(); this.list(kind);
    if (kind && kind !== this.road.kind) void this.host.attempt(kind).then(attempt => { if (this.choosing === now) this.list(kind, attempt); });
  }
  private list(kind: RoadId | undefined, attempt?: Attempt): void {
    const k = kind ? kindBy(kind) ?? this.road.look : this.road.look, { why, cost = 0, gone = 0, lasting } = attempt ?? {};
    const kinds = el('div', 'kinds', ...roadIds().filter(id => !footpath(kindBy(id)!)).map(id => { const of = kindBy(id)!, b = el('button', '', roadPicture(of, 74, 44)); b.ariaLabel = b.title = of.name; b.ariaPressed = String(id === kind); b.addEventListener('click', () => this.choose(id)); return b; }));
    const cancel = el('button', 'press', 'Cancel'), apply = el('button', 'press main', Math.round(cost) > 0 ? `Apply  $${whole(cost)}` : 'Apply'); apply.disabled = !attempt || why !== undefined;
    cancel.addEventListener('click', () => this.show(this.road));
    apply.addEventListener('click', () => {
      const now = this.choosing; apply.disabled = true;
      // Done, the road is told of anew, as after any change of the city.
      void this.host.accept(kind!).then(refused => { if (this.choosing === now && refused) this.list(kind, { why: refused }); });
    });
    const said = why ?? (gone ? `Removes ${gone} building${gone === 1 ? '' : 's'}${lasting ? ' for good' : ''}` : undefined);
    this.fill(k, ...(said ? [band('notice warn', said)] : []), kinds, band('line bare', el('b', '', k.name), el('span', '', `${short(kind === this.road.kind ? this.road.wide : outer(k) * 2)} m wide`)), band('foot', cancel, apply));
  }
  private fill(k: Kind, ...rows: HTMLElement[]): void {
    this.card.name(this.road.look.name, '', 'service'); this.above = this.picture(k); this.card.body.replaceChildren(this.above, ...rows); this.card.stand(...this.card.at);
  }
  private draw(): void { const kind = this.choosing?.kind, fresh = this.picture((kind && kindBy(kind)) ?? this.road.look); this.above!.replaceWith(fresh); this.above = fresh; }
  private picture(k: Kind): HTMLCanvasElement { const c = roadPicture(k, WIDE, HIGH, true, this.turned); c.className = 'above'; return c; }
}
