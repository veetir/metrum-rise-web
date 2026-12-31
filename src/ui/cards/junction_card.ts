// SPDX-License-Identifier: GPL-3.0-or-later
/** A junction's card: the roads at it, each with its lanes for turning, changed one road at a time, and its crossing, which changes at once. The turns themselves are chosen on the road. */
import { el } from '../dom.ts';
import { band, Card } from './card.ts';
import type { Attempt } from './road_card.ts';
import { barred, changed, from, rows, standing, stepped, stranded, type Arm, type Crossing, type Lengths, type Turns } from './turns.ts';

export interface JunctionLook { arms: readonly Arm[]; lengths: Lengths; crossings: readonly Crossing[]; lanes: readonly { stuck: boolean }[]; ruled: boolean }
/** What the card asks of the map: to show what a change means; to make it; to go back to how it was. */
export interface JunctionHost { attempt(arm: Arm, to: Turns): Promise<Attempt>; /** The reason when it was not done. */ accept(arm: Arm, to: Turns): Promise<string | undefined>; forget(): void; /** Shows which road is meant, or none. */ point(arm?: Arm): void; /** Lets go of a lane chosen on the road; false when there is none. */ drop(): boolean; /** Turns as the junction was made with. */ reset(): void; cross(edge: number, on: boolean): void; /** Why the last of these was not done. */ refused: string | undefined }

export class JunctionCard {
  readonly card: Card;
  private readonly host: JunctionHost; private look: JunctionLook; private draft: { arm: Arm; to: Turns } | undefined;

  constructor(look: JunctionLook, host: JunctionHost, closed: () => void) {
    this.host = host; this.look = look; this.card = new Card('Junction', 380, closed);
    this.card.back = () => { if (!this.draft) return host.drop(); this.show(this.look); return true; };
    this.card.name('Junction', 'Turns and crossings', 'service'); this.show(look);
  }
  /** Shows the junction as it is; what was only tried is dropped. */
  show(look: JunctionLook): void { if (this.draft) this.host.forget(); this.draft = undefined; this.look = look; this.list(); }

  private change(arm: Arm, to: Turns): void {
    this.host.refused = undefined; this.host.forget(); if (!changed(arm, to, this.look.lengths)) { this.draft = undefined; this.list(); return; }
    const now = this.draft = { arm, to }; this.list(); void this.host.attempt(arm, to).then(attempt => { if (this.draft === now) this.list(attempt); });
  }
  private list(attempt?: Attempt): void {
    const { draft, look: { arms, lengths, crossings, lanes, ruled } } = this, walk = (c?: Crossing) => {
      if (!c) return el('span', 'none'); const b = el('button', 'press', 'Crossing'); b.ariaPressed = String(c.on); b.ariaLabel = `${from(c.bearing)}, crossing`; b.addEventListener('click', () => this.host.cross(c.edge, !c.on)); return b;
    }, all = rows(arms, crossings).map(({ arm, crossing, bearing, name: kind }) => {
      const title = el('div', '', el('b', '', from(bearing)), el('span', '', kind)); if (!arm) return band('arm', title, el('div', 'sides', walk(crossing)));
      const to = draft?.arm === arm ? draft.to : standing(arm, lengths), side = (which: 'left' | 'right', name: string) => {
        const b = el('button', 'press', name), why = barred(arm, which); b.ariaPressed = String(to[which]); b.ariaLabel = `${from(arm.bearing)}, ${which} turn pocket`; if (why) { b.disabled = true; b.title = why; }
        b.addEventListener('click', () => this.change(arm, { ...to, [which]: !to[which] })); return b;
      }, step = (way: 1 | -1) => {
        const b = el('button', '', way > 0 ? '+' : '−'), long = stepped(to.long, way, lengths); b.ariaLabel = way > 0 ? 'Longer' : 'Shorter'; b.disabled = long === undefined;
        b.addEventListener('click', () => this.change(arm, { ...to, long: long! })); return b;
      };
      const row = band('arm', title, el('div', 'sides', side('left', 'Left'), side('right', 'Right'), walk(crossing)), (to.left || to.right) && el('div', 'long', step(-1), el('b', '', `${Math.round(to.long)} m`), step(1)));
      row.addEventListener('pointerenter', () => { if (!this.draft) this.host.point(arm); }); row.addEventListener('pointerleave', () => { if (!this.draft) this.host.point(); }); return row;
    });
    const { why, cost = 0, gone = 0, lasting } = attempt ?? {}, said = why ?? (gone ? `Removes ${gone} building${gone === 1 ? '' : 's'}${lasting ? ' for good' : ''}` : undefined) ?? this.host.refused ?? stranded(lanes.filter(l => l.stuck).length), foot: HTMLElement[] = [];
    if (draft) {
      const cancel = el('button', 'press', 'Cancel'), apply = el('button', 'press main', Math.round(cost) > 0 ? `Apply  $${Math.round(cost).toLocaleString('en-US')}` : 'Apply'); apply.disabled = !attempt || why !== undefined;
      cancel.addEventListener('click', () => this.show(this.look));
      apply.addEventListener('click', () => { apply.disabled = true; void this.host.accept(draft.arm, draft.to).then(refused => { if (this.draft === draft && refused) this.list({ why: refused }); }); });
      foot.push(band('foot', cancel, apply));
    } else if (ruled) { const reset = el('button', 'press', 'Reset turns'); reset.addEventListener('click', () => this.host.reset()); foot.push(band('foot', reset)); }
    this.card.body.replaceChildren(band('arm heads', el('span'), el('div', 'sides', el('span', '', 'Turn pockets'), el('span'))), ...all, ...(said ? [band('notice warn', said)] : []), ...foot); this.card.stand(...this.card.at);
  }
}
