// SPDX-License-Identifier: GPL-3.0-or-later
/** The bottom menu: the bar of categories, the panel or strip above it, and their keys. */
import './menu.css';
import type { Drawing, Way } from '../play/simbuild.ts';
import { STRENGTHS, type Shaper } from '../play/shaper';
import type { SimPlanter } from '../play/simplanter';
import type { SimMarker } from '../play/simmarker';
import type { SimZoner } from '../play/simzoner';
import { SHAPES, type Strength } from '../world/terrain.ts';
import { find, itemsOf, listFor, PAGES, type Group, type Item, type List } from './catalogue.ts';
import { roadPicture } from './road_picture.ts';
import type { OwnId } from '../roads/kinds.ts';
import { coloured, photo, el, image, plain, scale, type Child } from './dom.ts';
import { back, CLOSED, pick, press, showAll, toggle, type Category, type Entry, type Open } from './state.ts';

export interface Host {
  /** What is in hand now, nothing when it was put down. */
  take(item: Item | undefined, bulldoze: boolean): void;
  /** Opens the window where a road type is made, or changed: one of the player's. */ make(what: 'road' | 'path' | OwnId): void;
  readonly drawing: Drawing; /** How roads are drawn has changed; one under way is let go unless `keep`. */ redraw(keep?: boolean): void; readonly shaper: Shaper; readonly planter: SimPlanter; readonly zoner: SimZoner; readonly marker: SimMarker;
}

const ENTRIES: readonly [Entry, string, string, string][] = [['roads', 'Roads', 'R', 'KeyR'], ['zoning', 'Zoning', 'Z', 'KeyZ'], ['buildings', 'Buildings', '', ''], ['terrain', 'Terrain', 'Y', 'KeyY'], ['bulldoze', 'Bulldoze', 'B', 'KeyB']];
const TOOLS: Record<string, readonly [Category, string]> = { KeyX: ['roads', 'type:walkway'], KeyO: ['roads', 'roundabout'], KeyV: ['roads', 'edit_road'], KeyE: ['terrain', 'remove'] };
const WAYS: readonly [Way, string, string][] = [
  ['straight', 'Straight', 'Two clicks: start and end.'], ['curve', 'Curve', 'Three clicks: start, the corner to bend round, end.'],
  ['spline', 'S-curve', 'Four clicks: start, a point it leaves towards, a point it arrives from, end.'], ['freeform', 'Freeform', "Click the road's points, and the last one again to finish. Drag the points and handles into place, then click or press Enter to build it."]];

const SIZES = 'Ctrl and the wheel change the size.';
const SHAPE_WORDS = { raise: `Hold to raise. The right button lowers. ${SIZES}`, lower: `Hold to lower. The right button raises. ${SIZES}`, flatten: `Hold to bring the ground to the height where you press. ${SIZES}`, smooth: `Hold to even out bumps. ${SIZES}`, ramp: `Click both ends, then hold to grade the ground between them. ${SIZES}` };

export class Menu {
  private open: Open = CLOSED; private readonly lists: Partial<Record<Category, string>> = {}; private step = 10;
  private readonly root: HTMLElement; private readonly tip: HTMLElement; private readonly host: Host;
  private sheet: HTMLElement | undefined; private readonly entries = new Map<Entry, HTMLButtonElement>(); private wait = 0; private repeat = 0;

  constructor(root: HTMLElement, tip: HTMLElement, host: Host) {
    this.root = root; this.tip = tip; this.host = host;
    const bar = el('div', 'bar');
    for (const [id, name, key] of ENTRIES) {
      const b = el('button', id, coloured(id), name, key && el('kbd', '', key)); this.entries.set(id, b);
      b.addEventListener('click', () => this.go(press(this.open, id)));
      if (id === 'bulldoze') bar.append(el('i'));
      bar.append(b);
    }
    root.append(bar);
    const fit = () => root.style.setProperty('zoom', String(scale()));
    addEventListener('resize', fit); fit(); this.show();
    // A button pressed with the pointer gives the keys back to the game.
    root.addEventListener('click', () => (document.activeElement as HTMLElement | null)?.blur());
    addEventListener('pointerup', () => clearTimeout(this.repeat)); addEventListener('blur', () => clearTimeout(this.repeat));
  }

  get hidden(): boolean { return Boolean(this.root.hidden); }
  set hidden(on: boolean) { this.root.hidden = on; if (on) this.go(CLOSED); }

  /** Esc, or a right click with no road under way. */
  back(): void { this.go(back(this.open)); }
  /** A tool is in hand. */
  get holds(): boolean { return Boolean(this.open.picked) || this.open.bulldoze; }
  /** Nothing is open or in hand. */
  get closed(): boolean { return !this.open.category && !this.open.bulldoze; }

  /** A key without modifiers; true when it was the menu's. */
  key(code: string): boolean {
    const entry = ENTRIES.find(e => e[3] === code), tool = TOOLS[code], digit = /^Digit([1-9])$/.exec(code), { category, full } = this.open;
    if (entry) this.go(press(this.open, entry[0]));
    else if (tool) this.go(toggle(this.open, ...tool));
    else if (digit && category && full) { const item = itemsOf(this.list(category)).filter(i => !i.unnumbered)[Number(digit[1]) - 1]; if (item) this.go(pick(category, item.key)); }
    else if (code === 'KeyT' && category === 'roads') this.level();
    else return false;
    return true;
  }

  private list(category: Category): List { const id = this.lists[category] = listFor(category, this.lists[category], this.open.picked); return PAGES[category].lists.find(l => l.id === id)!; }

  private go(next: Open): void {
    const makes = next.picked && next.category && find(next.category, next.picked)?.makes; if (makes) { this.host.make(makes); return; }
    const before = this.open; this.open = next;
    if (next.picked !== before.picked && next.category) this.list(next.category);
    if (next.picked !== before.picked || next.bulldoze !== before.bulldoze) this.host.take(next.picked && next.category ? find(next.category, next.picked) : undefined, next.bulldoze);
    this.show();
  }

  private show(): void {
    this.hush();
    const { category, full, picked, bulldoze } = this.open;
    for (const [id, b] of this.entries) b.setAttribute('aria-pressed', String(id === 'bulldoze' ? bulldoze : id === category));
    this.sheet?.remove(); this.sheet = undefined; this.host.zoner.open(category === 'zoning');
    if (!category) return;
    const item = picked ? find(category, picked) : undefined;
    this.sheet = full || !item ? this.panel(category) : this.strip(item);
    this.root.prepend(this.sheet);
  }

  private cross(): HTMLElement { const b = el('button', 'cross', plain('close')); b.ariaLabel = 'Close'; b.addEventListener('click', () => this.go(CLOSED)); return b; }

  private panel(category: Category): HTMLElement {
    const page = PAGES[category], now = this.list(category), wide = page.lists.length > 1, sheet = el('div', wide ? 'panel wide' : 'panel');
    if (page.height) sheet.style.height = `${page.height}px`;
    if (wide) {
      const rows = el('div', 'lists');
      for (const l of page.lists) {
        const count = l.count ?? itemsOf(l).length, on = l.item ? this.open.picked === l.item.key : l === now && !(this.open.picked === 'remove');
        const b = el('button', l.item ? 'removes' : '', el('span', 'well', coloured(l.icon)), el('b', '', l.title), !l.item && count > 0 && el('span', '', String(count))); b.setAttribute('aria-pressed', String(on));
        b.addEventListener('click', () => { if (l.item) this.go(pick(category, l.item.key)); else { this.lists[category] = l.id; if (this.open.picked && !itemsOf(l).some(i => i.key === this.open.picked)) this.go({ category, full: true, bulldoze: false }); else this.show(); } });
        if (l.item) { rows.append(el('hr')); this.explain(b, l.title, '', l.item.cap); }
        rows.append(b);
      }
      sheet.append(rows);
    }
    const area = el('div', 'tiles'); let number = 0, line = el('div', 'line'); area.append(line);
    const tile = (item: Item) => {
      const b = el('button', `tile ${item.shape}${item.removes ? ' removes' : ''}`, this.picture(item, item.unnumbered ? 0 : ++number), el('b', '', item.name),
        (item.size || item.price) && el('span', 'meta', el('span', '', item.size ?? ''), el('span', '', item.price ?? '')));
      b.setAttribute('aria-pressed', String(item.by ? this.host.zoner.by === item.by : item.key === this.open.picked)); b.addEventListener('click', () => { if (item.by) { this.zoneBy(item.by); this.show(); } else this.go(pick(category, item.key)); });
      if (item.cap || item.full) this.explain(b, item.full ?? item.name, '', item.cap);
      return b;
    };
    const group = (g: Group) => {
      if (g.startsLine) { line = el('div', 'line'); area.append(line); }
      line.append(el('div', 'group', g.title !== undefined && el('h3', g.ink ?? '', g.title), el('div', '', ...g.items.map(tile))));
    };
    now.groups.forEach(group);
    sheet.append(area, this.cross());
    return sheet;
  }

  private picture(item: Item, number = 0): HTMLElement {
    const inside = item.road || item.cycling ? roadPicture(item.road ?? 'cycling', 106, 48) : item.photo ? photo(item.photo, item.icon) : item.picture ? image(item.picture, 'whole') : coloured(item.icon!, 'glyph');
    if (inside instanceof HTMLCanvasElement) inside.style.objectFit = 'cover';
    const box = el('span', item.icon ? 'pic dark' : 'pic', inside, number > 0 && number < 10 && el('em', '', String(number)));
    if (item.ground) box.style.background = item.ground;
    return box;
  }

  private strip(item: Item): HTMLElement {
    const all = el('button', 'option', plain('up'), 'Show all'); all.addEventListener('click', () => this.go(showAll(this.open)));
    return el('div', 'strip', this.picture(item), el('div', 'what', el('b', '', item.full ?? item.name), (item.size || item.price) && el('div', '', el('span', '', item.size ?? ''), el('span', '', item.price ?? ''))),
      ...(item.road ? [el('hr'), this.roadOptions()] : item.shapes ? [el('hr'), this.shapeOptions()] : item.plants && !('line' in item.plants) ? [el('hr'), this.plantOptions()] : item.zone ? [el('hr'), this.zoneOptions()] : item.mark === 'roundabout' ? [el('hr'), this.ringOptions()] : item.note ? [el('hr'), el('div', 'options idle', item.note)] : []), el('hr'), item.key.startsWith('type:own:') && this.changer(item), all, this.cross());
  }

  private changer(item: Item): HTMLElement { const b = el('button', 'option', 'Edit type'); b.addEventListener('click', () => this.host.make(item.key.slice('type:'.length) as OwnId)); return b; }
  /** The road types have changed: takes up the one with this key anew, or shows the open list. */
  anew(key?: string): void { if (key) { this.go(CLOSED); this.go(pick('roads', key)); } else { this.lists.roads = 'own'; this.go({ category: 'roads', full: true, bulldoze: false }); this.show(); } }
  /** Takes up a tool by its key, as if its tile was pressed. */
  use(category: Category, key: string): void { this.go(pick(category, key)); }
  /** Shows the strip's options as they are now. */
  renew(): void { const { picked, category } = this.open, item = picked && category && find(category, picked); if (item) this.sheet?.querySelector('.options')?.replaceWith(...(item.shapes ? [this.shapeOptions()] : item.plants && !('line' in item.plants) ? [this.plantOptions()] : item.zone ? [this.zoneOptions()] : item.mark === 'roundabout' ? [this.ringOptions()] : [])); }
  /** The next or the last tool of the open list. */
  turn(by: number): void {
    const { picked, category } = this.open;
    if (!picked || !category) return;
    const all = itemsOf(this.list(category)).filter(i => i.plants), now = all.findIndex(i => i.key === picked);
    if (all.length > 1) this.go(pick(category, all[(now + by + all.length) % all.length]!.key));
  }

  private ringOptions(): HTMLElement {
    const { marker } = this.host, by = (sign: number) => { const b = el('button', '', sign < 0 ? '−' : '+'); b.ariaLabel = sign < 0 ? 'Smaller' : 'Larger'; b.addEventListener('click', () => marker.widen(sign)); return b; };
    const steps = el('span', 'steps', by(-1), el('span', '', `${Math.round(marker.size.diameter)} m`), by(1)); this.explain(steps, 'Diameter', 'The two keys right of P change it too.');
    return el('div', 'options', el('div', '', 'Diameter', steps));
  }

  private zoneBy(by: 'street' | 'block'): void { const { zoner } = this.host; zoner.by = by; zoner.change(); }
  private zoneOptions(): HTMLElement {
    const option = (by: 'street' | 'block', name: string, about: string) => { const b = el('button', 'option pick', plain(by), name); b.setAttribute('aria-pressed', String(this.host.zoner.by === by)); b.addEventListener('click', () => { this.zoneBy(by); this.renew(); }); this.explain(b, name, about); return b; };
    return el('div', 'options', el('div', '', el('span', 'choice', option('street', 'Street', 'Drag along a street. Holding Ctrl takes the whole block.'), option('block', 'Block', 'Click to zone all free land round a block.'))));
  }

  private plantOptions(): HTMLElement {
    const { planter } = this.host, size = el('span', '', planter.ones ? 'One' : `${planter.wide} m`), by = (sign: number) => { const b = el('button', '', sign < 0 ? '−' : '+'); b.ariaLabel = sign < 0 ? 'Smaller' : 'Larger'; b.addEventListener('click', () => { planter.widen(sign); this.renew(); }); return b; };
    const steps = el('span', 'steps', by(-1), size, by(1)), all = el('div', 'options', el('div', '', 'Brush', steps)); this.explain(steps, 'Brush size', this.open.picked?.startsWith('plant:') ? `${SIZES} The smallest plants one at a time.` : SIZES); return all;
  }

  private shapeOptions(): HTMLElement {
    const { shaper } = this.host, button = (as: string, on: boolean, does: () => void, ...inside: Child[]) => { const b = el('button', `option ${as}`, ...inside); b.setAttribute('aria-pressed', String(on)); b.addEventListener('click', does); return b; };
    const strengths = STRENGTHS.map((name, i) => { const b = button('pick', shaper.strength === i, () => { shaper.strength = i as Strength; this.renew(); }, name); this.explain(b, name, 'How fast the ground moves.', 'G'); return b; });
    const follow = button('tick', shaper.follow, () => { shaper.follow = !shaper.follow; this.renew(); }, el('span', 'box'), 'Move roads with the ground');
    this.explain(follow, 'Move roads with the ground', 'The roads settle on the new ground when the button is let go. Off, they are left as they are.');
    return el('div', 'options',
      el('div', '', el('span', 'choice', ...SHAPES.map(s => { const name = s[0]!.toUpperCase() + s.slice(1), b = button('pick', this.open.picked === `shape:${s}`, () => this.use('terrain', `shape:${s}`), plain(s), name); this.explain(b, name, SHAPE_WORDS[s]); return b; }))),
      el('div', '', el('span', 'choice', ...strengths), follow));
  }

  /** Roads on the ground, or straight from height to height. */
  private level(): void { const { drawing } = this.host; drawing.level = !drawing.level; this.host.redraw(true); this.hush(); this.sheet?.querySelector('.options')?.replaceWith(this.roadOptions()); }

  private roadOptions(): HTMLElement {
    const { drawing } = this.host, change = (what: () => void) => { what(); this.host.redraw(); const fresh = this.roadOptions(); this.hush(); this.sheet?.querySelector('.options')?.replaceWith(fresh); };
    const option = (name: string, on: boolean, does: () => void, about = '', icon?: string) => { const b = el('button', 'option pick', icon && plain(icon), name); b.setAttribute('aria-pressed', String(on)); b.addEventListener('click', () => change(does)); if (about) this.explain(b, name, about); return b; };
    const tick = (name: string, on: boolean, does: () => void, about: string, cap?: string) => { const b = el('button', 'option tick', el('span', 'box'), name); b.setAttribute('aria-pressed', String(on)); b.addEventListener('click', () => change(does)); this.explain(b, name, about, cap); return b; };
    const levels = el('button', 'option tick', el('span', 'box'), 'Bridges and tunnels'); levels.setAttribute('aria-pressed', String(drawing.level)); levels.addEventListener('click', () => this.level());
    this.explain(levels, 'Bridges and tunnels', 'Runs the road straight from the height of one end to that of the other: a bridge over low ground, a tunnel through a hill. Page Up and Page Down raise and lower the end.', 'T');
    const label = el('span', '', `${this.step} m`), by = (sign: number) => {
      const b = el('button', '', sign < 0 ? '−' : '+'), one = () => { this.step = Math.min(Math.max(this.step + sign, 1), 100); drawing.step = this.step; label.textContent = `${this.step} m`; this.host.redraw(); };
      b.ariaLabel = sign < 0 ? 'Shorter' : 'Longer';
      const again = (after: number) => { this.repeat = window.setTimeout(() => { one(); again(70); }, after); };
      b.addEventListener('pointerdown', () => { clearTimeout(this.repeat); one(); again(400); }); b.addEventListener('click', e => { if (e.detail === 0) one(); });
      return b;
    };
    return el('div', 'options',
      el('div', '', el('span', 'choice', ...WAYS.map(([way, name, about]) => option(name, drawing.way === way, () => { drawing.way = way; }, about, way))),
        tick('Continuous', drawing.continuous, () => { drawing.continuous = !drawing.continuous; }, 'Continue each new road in the direction the last one ended.'),
        levels),
      el('div', '', tick('Snap to roads', drawing.snap, () => { drawing.snap = !drawing.snap; }, 'Snap to road junctions, ends and centrelines.'),
        tick('Guide lines', drawing.guides, () => { drawing.guides = !drawing.guides; }, "Snap to the extensions of dead ends, square to nearby junctions and to the stroke's start."),
        'Angle', el('span', 'choice', ...[0, 15, 30, 45, 90].map(a => option(a ? `${a}°` : 'Free', drawing.angle === a, () => { drawing.angle = a; }))),
        tick('Length step', drawing.step > 0, () => { drawing.step = drawing.step ? 0 : this.step; }, "Round the stroke's length to steps. Shift draws free."), el('span', drawing.step ? 'steps' : 'steps off', by(-1), label, by(1))));
  }

  /** A card above the button once the pointer rests on it. */
  private explain(on: HTMLElement, name: string, about: string, cap?: string): void {
    on.addEventListener('pointerenter', () => {
      clearTimeout(this.wait);
      this.wait = window.setTimeout(() => {
        const { tip } = this, zoom = Number(this.root.style.getPropertyValue('zoom')), r = on.getBoundingClientRect();
        tip.replaceChildren(el('b', '', name, cap !== undefined && el('kbd', '', cap)), about); tip.className = about ? '' : 'alone';
        tip.style.setProperty('zoom', String(zoom)); tip.style.display = 'block';
        const w = tip.offsetWidth * zoom, h = tip.offsetHeight * zoom, x = Math.min(Math.max(r.left + (r.width - w) / 2, 6), innerWidth - w - 6);
        tip.style.left = `${x / zoom}px`; tip.style.top = `${(r.top - h) / zoom - 12}px`;
      }, 150);
    });
    on.addEventListener('pointerleave', () => this.hush());
  }
  private hush(): void { clearTimeout(this.wait); this.tip.style.display = 'none'; }
}
