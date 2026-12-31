// SPDX-License-Identifier: GPL-3.0-or-later
/** The sheet all cards share: title, cross and rows, light by day and dark by night. One is open at a time; closed, nothing of it is left on the page. */
import '../menu.css';
import './card.css';
import { el, plain, scale, type Child } from '../dom.ts';
import { CROWD, SHELF, type Ink, type Marks, type Part, type Telling } from './telling.ts';

/** Kept free of the bar at the top and the menu at the bottom. */
const TOP = 54, BOTTOM = 100, EDGE = 8, BESIDE = 18;
const STOCKS = new Set(['grain', 'household_supplies', 'machinery', 'metals', 'ore', 'packaged_food', 'steel']), SHARED: Record<string, string> = { coal: 'ore', iron_ore: 'ore' };

let open: Card | undefined;

export class Card {
  readonly root = el('div'); readonly body = el('div', 'body');
  /** Goes one step back inside the card; false when there is none, and Escape then closes it. */
  back: () => boolean = () => false;
  private readonly title = el('b'); private readonly subtitle = el('span'); private readonly head: HTMLElement;
  private x = 0; private y = 0; private zoom = 1; private over = false; private readonly closed: () => void;

  constructor(name: string, wide: number, closed: () => void = () => {}) {
    open?.close(); open = this; this.closed = closed;
    const cross = el('button', 'cross', plain('close')); cross.ariaLabel = 'Close'; cross.addEventListener('click', () => this.close());
    const { root } = this; root.id = 'card'; root.role = 'dialog'; root.ariaLabel = name; root.style.width = `${wide}px`;
    this.head = el('header', '', el('div', '', this.title, this.subtitle), cross); root.append(this.head, this.body);
    this.head.addEventListener('pointerdown', e => {
      if ((e.target as Element).closest('button') || e.button !== 0) return;
      let { clientX, clientY } = e; const move = (to: PointerEvent) => { this.stand(this.x + to.clientX - clientX, this.y + to.clientY - clientY); this.moved(); ({ clientX, clientY } = to); };
      this.head.setPointerCapture(e.pointerId); this.head.addEventListener('pointermove', move);
      this.head.addEventListener('lostpointercapture', () => this.head.removeEventListener('pointermove', move), { once: true });
    });
    // The map gets nothing of what happens on the card. Keys go back to the game after a button was pressed with the pointer.
    for (const kind of ['pointerdown', 'wheel', 'click', 'dblclick'] as const) root.addEventListener(kind, e => e.stopPropagation(), { passive: true });
    root.addEventListener('contextmenu', e => e.preventDefault());
    root.addEventListener('click', e => { if (e.detail > 0) (e.target as Element).closest('button')?.blur(); });
    addEventListener('keydown', this.escape, { capture: true }); addEventListener('resize', this.fit);
    document.body.append(root); this.fit();
  }
  /** A button below what the card says, which stays when that is told anew. */
  press(says: string, does: () => void): void { const button = el('button', 'press', says); button.addEventListener('click', does); this.root.append(band('foot', button)); this.stand(this.x, this.y); }
  /** Told when the player has dragged it. */
  moved: () => void = () => {};
  private readonly fit = () => { this.zoom = scale(); this.root.style.setProperty('zoom', String(this.zoom)); this.stand(this.x, this.y); };
  private readonly escape = (e: KeyboardEvent) => { if (e.code !== 'Escape') return; e.preventDefault(); e.stopImmediatePropagation(); if (!this.back()) this.close(); };
  close(): void {
    if (this.over) return;
    this.over = true; if (open === this) open = undefined; removeEventListener('keydown', this.escape, { capture: true }); removeEventListener('resize', this.fit); this.root.remove(); this.closed();
  }

  /** Puts its corner at a place of the screen, as far as it fits there. */
  stand(x: number, y: number): void {
    const { root, zoom } = this, wide = root.offsetWidth * zoom, high = root.offsetHeight * zoom;
    x = Math.round(Math.max(Math.min(x, innerWidth - wide - EDGE), EDGE)); y = Math.round(Math.max(Math.min(y, innerHeight - high - BOTTOM * zoom), TOP));
    if (x === this.x && y === this.y && root.style.left) return;
    this.x = x; this.y = y; root.style.left = `${x / zoom}px`; root.style.top = `${y / zoom}px`;
  }
  /** Beside a place of the screen, which may be broad and then begins at `left`, on the side with room for it. */
  beside(x: number, y: number, left = x): void { const wide = this.root.offsetWidth * this.zoom; this.stand(x + BESIDE + wide + EDGE > innerWidth ? left - BESIDE - wide : x + BESIDE, y - 40); }
  get at(): readonly [number, number] { return [this.x, this.y]; }
  /** Its width on the screen. */ get wide(): number { return this.root.offsetWidth * this.zoom; }

  name(title: string, subtitle: string, ink: Ink): void { this.title.textContent = title; this.title.title = title; this.subtitle.textContent = subtitle; this.root.dataset.ink = ink; }
  tell({ title, subtitle, ink, parts }: Telling): void { this.name(title, subtitle, ink); this.body.replaceChildren(...parts.map(draw)); this.stand(this.x, this.y); }
}

export const band = (as: string, ...inside: Child[]) => el('div', `band ${as}`, ...inside);
/** One of the marks, `filled` from the left as far as it goes. */
function mark(name: string, wide: number, side: number, filled = 1): HTMLElement {
  const i = plain(`marks/${name}`); i.classList.add('mark'); i.style.width = `${wide}px`; i.style.height = `${side}px`; i.style.setProperty('--side', `${side}px`); i.style.setProperty('--filled', `${filled * 100}%`);
  return i;
}
function drawn(m: Marks): HTMLElement {
  if ('share' in m) { const bar = el('i'); bar.style.width = `${Math.min(Math.max(m.share, 0), 1) * 100}%`; return el('span', 'meter', bar); }
  if ('people' in m) {
    // Children stand smaller, and an elder's stick takes room.
    const [adults, children, elders, none] = m.people, high = adults + children + elders + none <= 10 ? 22 : 18, wide = high * (elders ? 0.59 : 0.5);
    const some = (n: number, name: string, tall: number) => Array.from({ length: n }, () => mark(name, wide, high * tall));
    return el('span', 'marks people', ...[some(adults, 'person', 1), some(children, 'person', 0.7), some(elders, 'elder', 0.94), some(none, 'person_empty', 1)].flat().slice(0, CROWD));
  }
  const n = Math.min(Math.max(m.full ?? Math.ceil(m.days), 1), SHELF), side = n > 4 ? 13 : 18, name = SHARED[m.stock] ?? m.stock;
  const all = el('span', 'marks', ...Array.from({ length: n }, (_, i) => mark(STOCKS.has(name) ? name : 'box', side, side, Math.min(Math.max(m.days - i, 0), 1)))); all.style.gap = `${n > 4 ? 3 : 5}px`;
  return all;
}
function draw(p: Part): HTMLElement {
  if ('notice' in p) return band(`notice ${p.tone}`, p.notice);
  if ('cells' in p) {
    const all = band(p.ruled ? 'cells' : 'cells bare', ...p.cells.map(([label, value, tip]) => { const c = el('div', '', el('span', '', label), el('b', '', value)); if (tip) c.title = tip; return c; }));
    if (p.wide) all.style.gridTemplateColumns = p.wide.map(w => `${w}fr`).join(' '); return all;
  }
  const all = 'line' in p ? band('line', el('span', '', p.line), el('b', '', p.value))
    : band('row', el('div', '', el('span', '', p.row), el('b', '', p.value)), p.marks && drawn(p.marks), Boolean(p.side) && el('div', 'side', Boolean(p.sideLabel) && el('span', '', p.sideLabel), p.side), Boolean(p.note) && el('p', '', p.note));
  if (p.tone) all.classList.add(p.tone); if (p.tip) all.title = p.tip;
  return all;
}
