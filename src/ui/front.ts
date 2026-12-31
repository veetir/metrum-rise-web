// SPDX-License-Identifier: GPL-3.0-or-later
/** The menu the game opens with, and pauses to: go on, the maps and their cities, the saves, the settings. The city stands behind it. */
import './menu.css';
import './front.css';
import type { MapEntry } from '../world/maps.ts';
import { coloured, el, image, plain, scale, type Child } from './dom.ts';
import { homeTip } from './handheld.ts';
import type { Save } from '../sim/shelf.ts';
import { keepSettings, type Settings } from './settings.ts';

export interface FrontHost {
  readonly map: string; readonly maps: readonly MapEntry[]; readonly settings: Settings;
  /** What stands on a map, in a few words; nothing when nobody has built there. */
  about(map: string): string | undefined;
  /** Why the city on the open map could not be loaded; nothing when it was. */
  refused(): string;
  play(map: string): void; clear(map: string): void;
  /** The player's saves, the newest first. */
  saves(): Promise<readonly Save[]>;
  /** The name offered for a save of the city that is open; none when it cannot be saved. */
  offered(): string | undefined;
  /** These say in a line why they could not. */
  save(name: string): Promise<string>; load(save: Save): Promise<string>; remove(save: Save): Promise<string>;
  /** Gives the player a save as a file, or the open city by a name; and puts a city from a file among the saves. */
  give(what: Save | string): Promise<string>; take(file: File): Promise<string>;
  /** The settings have changed. */
  apply(): void;
  /** The menu has come up or gone. */
  shown(on: boolean): void;
}
type Page = 'maps' | 'saves' | 'settings';
const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'short' });

export class Front {
  up = false;
  /** The game has just been opened. */
  title = false;
  private page: Page | undefined; private sheet: HTMLElement | undefined; private sure = '';
  private readonly root: HTMLElement; private readonly host: FrontHost; private readonly head = el('h1', '', 'Metrum Rise'); private readonly tabs: readonly (readonly [Page, HTMLButtonElement])[];

  constructor(root: HTMLElement, host: FrontHost) {
    this.root = root; this.host = host; root.hidden = true;
    const press = (icon: string, name: string, does: () => void) => { const b = el('button', '', coloured(icon), name); b.addEventListener('click', does); return b; };
    const tab = (page: Page, name: string) => [page, press(page, name, () => this.turn(this.page === page ? undefined : page))] as const;
    this.tabs = [tab('maps', 'Maps'), tab('saves', 'Saves'), tab('settings', 'Settings')];
    root.append(this.head, homeTip() ?? '', el('div', 'bar', press('continue', 'Continue', () => this.play(host.map)), ...this.tabs.map(([, b]) => b)));
    const fit = () => root.style.setProperty('zoom', String(scale())); addEventListener('resize', fit); fit();
    document.addEventListener('fullscreenchange', () => this.turn(this.page));
    // While it is up the game gets no keys, and nothing behind it is pressed.
    addEventListener('keydown', e => {
      if (!this.up) return;
      if (e.code === 'Escape' && !e.repeat) { if (this.page) this.turn(undefined); else if (!this.title) this.close(); }
      e.stopImmediatePropagation();
    }, { capture: true });
    root.addEventListener('contextmenu', e => e.preventDefault());
  }

  open(title: boolean): void { this.title = title; this.head.hidden = !title; this.up = true; this.root.hidden = false; this.turn(undefined); this.host.shown(true); }
  close(): void { this.up = this.title = false; this.root.hidden = true; this.host.shown(false); }

  private turn(page: Page | undefined): void {
    if (page !== this.page) this.sure = '';
    this.page = page; this.sheet?.remove(); this.sheet = page && (page === 'maps' ? this.maps() : page === 'saves' ? this.saves() : this.settings());
    for (const [p, b] of this.tabs) b.setAttribute('aria-pressed', String(p === page));
    if (this.sheet) { const cross = el('button', 'cross', plain('close')); cross.ariaLabel = 'Close'; cross.addEventListener('click', () => this.turn(undefined)); this.sheet.append(cross); this.root.lastElementChild!.before(this.sheet); }
  }

  /** A city that could not be loaded stays until the player removes it. */
  private play(map: string): void { if (map === this.host.map && this.host.refused()) this.turn('maps'); else this.host.play(map); }

  private maps(): HTMLElement {
    const { host } = this, wrong = el('div', 'wrong', host.refused()); wrong.hidden = !host.refused();
    return el('div', 'panel maps', wrong, ...host.maps.map(({ id, name, km }) => {
      const city = host.about(id), go = el('button', '', el('span', 'pic', image(`/ui/maps/${id}.jpg`, 'photo')), el('b', '', name), el('span', 'meta', el('span', '', city ?? 'Empty'), el('span', '', `${km} km`)));
      go.setAttribute('aria-current', String(id === host.map)); go.addEventListener('click', () => this.play(id));
      const sure = this.sure === id, again = city !== undefined && el('button', sure ? 'again sure' : 'again', sure ? 'Remove this city' : 'Start over');
      if (again) again.addEventListener('click', () => { if (sure) host.clear(id); this.sure = sure ? '' : id; this.turn('maps'); });
      return el('div', 'map', go, again);
    }));
  }

  private saves(): HTMLElement {
    const { host } = this, list = el('div', 'list'), wrong = el('div', 'wrong'), offered = host.offered(), sheet = el('div', 'panel saves'), rest: HTMLElement[] = [wrong, list];
    wrong.hidden = true; let all: readonly Save[] = [], busy = false;
    const act = async (does: () => Promise<string>) => { if (busy) return; busy = true; const why = await does(); busy = false; wrong.textContent = why; wrong.hidden = !why; this.sure = ''; await show(); };
    /** A button that is pressed again when it would take something away. */
    const button = (key: string, name: string, sure: string | undefined, does: () => Promise<string>) => {
      const asks = sure !== undefined && this.sure === key, b = el('button', asks ? 'option sure' : 'option', asks ? sure : name);
      b.addEventListener('click', () => { if (sure === undefined || asks) void act(does); else { this.sure = key; draw(); } }); return b;
    };
    const draw = () => {
      list.replaceChildren(...all.map(s => {
        const { name: map } = host.maps.find(m => m.id === s.of) ?? { name: s.of }, city = host.about(s.of);
        return el('div', 'save', el('span', 'pic', image(`/ui/maps/${s.of}.jpg`, 'photo')), el('div', 'words', el('b', '', s.name), el('span', '', `${map}, day ${s.day}, ${s.residents} ${s.residents === 1 ? 'resident' : 'residents'}`)),
          el('div', 'words when', el('span', '', DATE.format(s.at)), el('span', '', `${(s.bytes / 1e6).toFixed(1)} MB`)),
          button(`load ${s.name}`, 'Load', city && `Replace the city on ${map}`, () => host.load(s)), button(`give ${s.name}`, 'To file', undefined, () => host.give(s)), button(`remove ${s.name}`, 'Remove', 'Remove this save', () => host.remove(s)));
      }));
      if (!all.length) list.append(el('div', 'none', 'No saves yet'));
      if (field) { const { value } = field, called = value.trim(), there = all.some(s => s.name === called); put.replaceChildren(button('save', 'Save', there ? 'Replace the old save' : undefined, () => host.save(called)), button('give', 'To file', undefined, () => host.give(called))); for (const b of put.children) (b as HTMLButtonElement).disabled = !called; }
    };
    const show = async () => { all = await host.saves(); draw(); };
    const file = el('input'), from = el('button', 'option', 'Open a file'); file.type = 'file'; file.hidden = true;
    file.addEventListener('change', () => { const [one] = file.files!; if (one) void act(() => host.take(one)); file.value = ''; }); from.addEventListener('click', () => file.click());
    const put = el('span', 'put'); let field: HTMLInputElement | undefined;
    if (offered !== undefined) {
      field = el('input'); field.type = 'text'; field.maxLength = 40; field.value = offered; field.ariaLabel = 'Name'; field.addEventListener('input', () => { if (this.sure === 'save') this.sure = ''; draw(); });
      field.addEventListener('focus', () => field!.select());
    }
    rest.unshift(el('div', 'new', field ?? el('span', 'gap'), put, from, file));
    sheet.append(el('div', '', ...rest)); void show(); return sheet;
  }

  private settings(): HTMLElement {
    const { host } = this, { settings: s } = host, row = (name: string, ...what: Child[]) => el('div', 'set', name, el('span', 'choice', ...what));
    const change = (to: Partial<Settings>) => { Object.assign(s, to); keepSettings(s); host.apply(); };
    const tick = (name: string, on: boolean, does: () => void) => { const b = el('button', 'option tick', el('span', 'box')); b.ariaLabel = name; b.setAttribute('aria-pressed', String(on)); b.addEventListener('click', does); return row(name, b); };
    const volume = el('input'); volume.type = 'range'; volume.min = '0'; volume.max = '1'; volume.step = '0.05'; volume.value = String(s.volume); volume.ariaLabel = 'Sound'; volume.addEventListener('input', () => change({ volume: Number(volume.value) }));
    const pick = (key: Settings['sharpness'], name: string) => { const b = el('button', 'option pick', name); b.setAttribute('aria-pressed', String(s.sharpness === key)); b.addEventListener('click', () => { change({ sharpness: key }); this.turn('settings'); }); return b; };
    return el('div', 'panel settings', el('div', '', row('Sound', volume), row('Picture', pick('fast', 'Fast'), pick('normal', 'Normal'), pick('sharp', 'Sharp')),
      document.fullscreenEnabled && tick('Fullscreen', Boolean(document.fullscreenElement), () => { void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(why => console.error(why)); }),
      tick('Frame rate', s.rate, () => { change({ rate: !s.rate }); this.turn('settings'); })));
  }
}
