// SPDX-License-Identifier: GPL-3.0-or-later
/** The window's chart, one place a day. It is drawn again only when its days or figures change; the day pointed at tells its figures. */
import { el } from '../dom.ts';
import { named, ticks, type Drawn } from './figures.ts';

const WIDE = 924, COLUMN = 24, LETTERS = 15;
const pen = document.createElement('canvas').getContext('2d')!;
const measured = (text: string) => { pen.font = `${LETTERS}px Menu`; return pen.measureText(text).width; };
/** The rows of the box, by the day's place. */
export type Tell = (day: number) => readonly (readonly [name: string, value: string])[];

export class Chart {
  readonly root: HTMLElement; private readonly picture: SVGSVGElement; private readonly light: SVGRectElement; private readonly marks: SVGGElement; private readonly box = el('div', 'told');
  private readonly high: number; private drawn: Drawn = { days: [] }; private seen = ''; private left = 0; private at = -1; private tell: Tell = () => [];

  constructor(high: number, name: string) {
    this.high = high; this.root = el('div', 'chart'); this.root.tabIndex = 0; this.root.role = 'group'; this.root.ariaLabel = name;
    this.root.innerHTML = `<svg viewBox="0 0 ${WIDE} ${high}" aria-hidden="true"><rect class="lit" y="0" width="0" height="${high}"/><g></g></svg>`;
    this.picture = this.root.querySelector('svg')!; this.light = this.root.querySelector('rect')!; this.marks = this.root.querySelector('g')!; this.box.hidden = true; this.box.role = 'status'; this.root.append(this.box);
    this.root.addEventListener('pointermove', e => { const r = this.picture.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * WIDE; this.point(x < this.left ? -1 : Math.floor((x - this.left) / this.place)); });
    this.root.addEventListener('pointerleave', () => this.point(-1)); this.root.addEventListener('blur', () => this.point(-1));
    this.root.addEventListener('keydown', e => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key], last = this.drawn.days.length - 1;
      if (by) { e.preventDefault(); this.point(this.at < 0 ? last : Math.min(Math.max(this.at + by, 0), last)); }
    });
  }
  private get place(): number { return (WIDE - this.left) / this.drawn.days.length; }

  show(drawn: Drawn, axis: (value: number) => string, tell: Tell): void {
    const seen = JSON.stringify(drawn); this.tell = tell;
    if (seen === this.seen) return;
    const same = String(drawn.days) === String(this.drawn.days), at = same ? this.at : -1;
    this.seen = seen; this.drawn = drawn; if (drawn.days.length) this.draw(axis);
    this.at = NaN; this.point(at);
  }

  private draw(axis: (value: number) => string): void {
    const { days, up = [], down = [], line } = this.drawn, names = ticks(this.drawn), top = names[0]!, bottom = names.at(-1)!, floor = this.high - 22, ceiling = line ? 8 : 6;
    const y = (value: number) => Math.round(ceiling + ((top - value) / (top - bottom)) * (floor - ceiling)), said = names.map(axis);
    this.left = Math.ceil(Math.max(...said.map(measured))) + 9;
    const { left, place } = this, wide = Math.round(Math.min(COLUMN, place - 3)); let out = '';
    names.forEach((value, i) => {
      const zero = value === 0 && !line;
      out += `<rect class="${zero ? 'zero' : 'rule'}" x="${left}" y="${y(value)}" width="${WIDE - left}" height="1"/>`;
      // The zero line's name comes first where two would touch.
      if (zero || line || !names.includes(0) || Math.abs(y(value) - y(0)) >= LETTERS) out += `<text x="${left - 9}" y="${y(value) + 5}" text-anchor="end">${said[i]}</text>`;
    });
    days.forEach((day, i) => {
      const middle = left + place * (i + 0.5);
      for (const [way, columns] of [[1, up], [-1, down]] as const) {
        let stood = 0;
        for (const [colour, values] of columns) {
          const value = Math.max(values[i]!, 0); if (!value) continue;
          let from = y(stood * way); const to = y((stood += value) * way);
          // A thin gap between the parts of a stack.
          if (stood > value && Math.abs(to - from) > 3) from -= way;
          out += `<rect x="${Math.round(middle - wide / 2)}" y="${Math.min(from, to)}" width="${wide}" height="${Math.max(Math.abs(to - from), 1)}" fill="var(${colour})"/>`;
        }
      }
      if (named(days, i)) out += `<text x="${middle}" y="${this.high - 3}" text-anchor="middle">${days.length === 1 ? 'Day ' : ''}${day}</text>`;
    });
    if (line) { const at = line.map((value, i) => `${left + place * (i + 0.5)} ${y(value)}`), [x, high] = at.at(-1)!.split(' '); out += `<path d="M${at.join('L')}"/><circle cx="${x}" cy="${high}" r="4"/>`; }
    this.marks.innerHTML = out;
  }

  private point(day: number): void {
    if (!(day >= 0 && day < this.drawn.days.length)) day = -1;
    if (day === this.at) return;
    this.at = day; this.box.hidden = day < 0; this.light.setAttribute('width', day < 0 ? '0' : String(this.place));
    if (day < 0) return;
    const { left, place, box } = this, x = left + place * day, share = this.root.clientWidth / WIDE; this.light.setAttribute('x', String(x));
    box.replaceChildren(el('b', '', `Day ${this.drawn.days[day]}`), ...this.tell(day).map(([name, value]) => el('div', '', el('span', '', name), el('b', '', value))));
    // Beside the day, on the side with room.
    const after = (x + place + 6) * share; box.style.left = `${after + box.offsetWidth <= this.root.clientWidth ? after : Math.max((x - 6) * share - box.offsetWidth, 0)}px`;
  }
}
