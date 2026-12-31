// SPDX-License-Identifier: GPL-3.0-or-later
/** The city view's phone, as in the game (city_phone.gd): what the player can act on, and the city's money, people and zones.
 *  When something new comes while it is down it peeks up and buzzes, unless its bell is off. */
import '../menu.css';
import './phone.css';
import { coloured, el, image, plain, scale } from '../dom.ts';
import { counted, grouped, KINDS, Ringer, rowsOf, SILENT, zoneLine, type CityNews, type Deed, type Figure, type Kind, type Place, type Row, type Zone } from './source.ts';

export interface PhoneHost {
  news(): Promise<CityNews>;
  look(at: Place): void;
  /** Whether what a button says can be done at all; if not there is no button. */
  can(deed: Deed): boolean;
  /** Does it; gives why not when it did not work. */
  act(deed: Deed, row: Row): Promise<string | undefined>;
  economy(): void;
  /** Whether the dead are left for the player to fetch. */
  tellOfDead(on: boolean): void;
  buzz(): void;
  /** Whether it may ring now, the bell aside. */
  mayRing(): boolean;
  /** Whether it holds news nobody has looked at, for the light on its button. */
  light(on: boolean): void;
}
const FACES: Record<Kind, readonly [icon: string, tint: string, from: string, mutes: string]> = {
  dead: ['cross', '#5c6175', 'Undertaker', 'Deaths'], jam: ['junction', '#c24d3d', 'Police', 'Traffic jams'], stranded: ['agents', '#3880b8', 'Police', 'Stranded people'],
  closing: ['commercial', '#c24d3d', 'Owner', 'Closures'], cut_off: ['agents', '#3880b8', 'Job seekers', 'Ways to work'], loss: ['budget', '#c24d3d', 'Treasurer', 'City money'], bins: ['waste', '#3d945c', 'Residents', 'Garbage'],
  graves: ['cross', '#5c6175', 'Cemetery', 'Full cemetery'], hearses: ['cross', '#5c6175', 'Cemetery', 'Late hearses'], school: ['education', '#b88f24', 'Parents', 'School places'],
  jobs: ['job_slots', '#b88f24', 'Employers', 'Open jobs'], lots: ['residential', '#4585cc', 'Residents', 'New homes'], shops: ['commercial', '#4575cc', 'Residents', 'New shops'],
};
const ZONES: readonly (readonly [Zone, name: string, tint: string])[] = [['residential', 'Homes', '#3d945c'], ['commercial', 'Shops', '#4575cc'], ['industrial', 'Industry', '#b88f24']];
/** Icon and name of each figure; the last three are steps on the way to a building, told only while something is in them. */
const FIGURES: readonly (readonly [Figure, icon: string, name: string, step?: true])[] = [
  ['housing_needed', 'housing_needed', 'Homes wanted'], ['shops_needed', 'commercial', 'Shops needed'], ['jobs_needed', 'job_slots', 'Jobs needed'], ['vacant_homes', 'residential', 'Vacant homes'], ['job_slots', 'job_slots', 'Open jobs'],
  ['free_lots', 'free_lots', 'Free lots'], ['candidates', 'candidates', 'Buildable lots'], ['selected', 'selected', 'Chosen to build', true], ['queued', 'queued', 'Waiting to build', true], ['constructing', 'constructing', 'Being built', true]];
const KEEP = 'metrum.phone', OPEN = 1000, DOWN = 4000, PEEK = 4500, ASK = 10000, TOLD = 3000;
const chevron = (d: string) => { const s = el('span'); s.innerHTML = `<svg viewBox="0 0 14 22"><path d="${d}"/></svg>`; return s.firstElementChild!; };
const button = (as: string, does: () => void, ...inside: Parameters<typeof el>[2][]) => { const b = el('button', as, ...inside); b.addEventListener('click', does); return b; };
interface Kept { bell: boolean; hearse: boolean; muted: Kind[] }
const kept = (): Kept => { const usual: Kept = { bell: true, hearse: true, muted: [] }; try { return { ...usual, ...JSON.parse(localStorage.getItem(KEEP) ?? '{}') as Partial<Kept> }; } catch { return usual; } };

export class Phone {
  private readonly root = el('div'); private readonly head = el('h1'); private readonly page = el('div', 'page'); private readonly said = el('div', 'said');
  private readonly bell: HTMLButtonElement; private readonly back: HTMLButtonElement; private readonly tabs: readonly [HTMLButtonElement, HTMLButtonElement];
  private readonly host: PhoneHost; private readonly ringer = new Ringer(); private readonly unseen = new Set<Kind>(); private readonly has = kept();
  private view: 'to_do' | 'city' | 'bells' | Zone = 'to_do'; private before: Phone['view'] = 'to_do'; private news: CityNews | undefined; private chosen: Kind | undefined; private peeked: Kind | undefined; private told: readonly [string, string] | undefined;
  private shown = ''; private round = 0; private timer = 0; private falls = 0; private quiet = 0; private untold = 0; private lit = false; private tells: boolean | undefined;

  constructor(host: PhoneHost) {
    this.host = host; const { root, said } = this;
    root.id = 'phone'; root.role = 'dialog'; root.ariaLabel = 'Phone'; root.dataset.at = 'down'; said.role = 'status'; said.hidden = true;
    this.back = button('back', () => this.go(this.view === 'bells' ? this.before : 'city'), chevron('M10 3L3 11l7 8')); this.back.ariaLabel = 'Back';
    this.bell = button('bell', () => { this.before = this.view; this.go('bells'); }); this.bell.ariaLabel = this.bell.title = 'Notifications';
    this.tabs = [button('', () => this.go('to_do'), plain('to_do'), 'To do'), button('', () => this.go('city'), plain('city'), 'City')]; for (const t of this.tabs) t.role = 'tab';
    const nav = el('nav', '', ...this.tabs); nav.role = 'tablist'; const shut = button('shut', () => this.close(), chevron('M2 6l10 10M12 6L2 16')); shut.ariaLabel = 'Close'; root.append(el('header', '', this.back, this.head, this.bell, shut), this.page, said, nav);
    // The map gets nothing of what happens on the phone, and the keys go back to the game.
    for (const kind of ['pointerdown', 'wheel', 'dblclick'] as const) root.addEventListener(kind, e => e.stopPropagation(), { passive: true });
    root.addEventListener('contextmenu', e => e.preventDefault());
    root.addEventListener('click', e => { const on = (e.target as Element).closest('button'); if (root.dataset.at === 'peek' && !on?.closest('.deeds')) { e.stopPropagation(); this.open(); } else if (e.detail > 0) on?.blur(); }, { capture: true });
    addEventListener('keydown', e => { if (e.code === 'Escape' && this.up) { e.preventDefault(); e.stopImmediatePropagation(); this.close(); } }, { capture: true });
    const fit = () => { const z = String(Math.min(scale(), innerHeight / 620)); root.style.setProperty('zoom', z); root.style.setProperty('--z', z); }; addEventListener('resize', fit); fit();
    document.body.append(root); this.forget();
  }

  get up(): boolean { return this.root.dataset.at === 'up'; }
  /** Its right edge on the screen. */
  get right(): number { return this.root.getBoundingClientRect().right; }
  toggle(): void { if (this.up) this.close(); else this.open(); }
  open(): void { clearTimeout(this.falls); this.root.dataset.at = 'up'; this.told = this.chosen = undefined; this.go('to_do'); void this.ask(); }
  close(): void { clearTimeout(this.falls); this.root.dataset.at = 'down'; this.glow(); }
  /** Another city was loaded. */
  forget(): void { this.close(); this.news = undefined; this.shown = ''; this.page.replaceChildren(); this.unseen.clear(); this.ringer.settle(performance.now() / 1000); void this.ask(); }

  private go(view: Phone['view']): void { this.view = view; this.page.scrollTop = 0; this.show(); }
  /** Asks the city now, and again a while after it has answered. An answer that was overtaken by another question is dropped. */
  private async ask(): Promise<void> {
    clearTimeout(this.timer); const round = ++this.round;
    if (!document.hidden) try { const news = await this.host.news(); if (round !== this.round) return; this.news = news; this.listen(news); } catch (why) { if (round !== this.round) return; console.error(why); this.say('No news from the city'); }
    this.timer = window.setTimeout(() => void this.ask(), this.up ? OPEN : DOWN);
  }
  private listen(news: CityNews): void {
    const tells = this.has.bell && this.has.hearse; if (tells !== this.tells) { this.tells = tells; this.host.tellOfDead(tells); }
    const rows = rowsOf(news).filter(r => !this.muted(r.kind)), kind = this.ringer.hear(rows, this.has.bell && !this.up && this.host.mayRing(), performance.now() / 1000);
    for (const k of this.ringer.fresh) this.unseen.add(k);
    for (const k of this.unseen) if (!rows.some(r => r.kind === k)) this.unseen.delete(k);
    if (kind) { this.view = 'to_do'; this.told = this.chosen = undefined; this.peeked = kind; this.root.dataset.at = 'peek'; this.root.classList.toggle('asks', kind === 'dead'); this.host.buzz(); this.fall(kind === 'dead' ? ASK : PEEK); }
    this.show();
  }
  /** Not from under the pointer. */
  private fall(after: number): void { clearTimeout(this.falls); this.falls = window.setTimeout(() => { if (this.root.matches(':hover')) this.fall(1000); else this.close(); }, after); }
  private glow(): void { const on = this.root.dataset.at === 'down' && this.unseen.size > 0; if (on !== this.lit) { this.lit = on; this.host.light(on); } }
  private say(why: string): void { this.said.textContent = why; this.said.hidden = false; clearTimeout(this.quiet); this.quiet = window.setTimeout(() => { this.said.hidden = true; }, 4000); }
  private tell(what: string, then: string): void { this.told = [what, then]; clearTimeout(this.untold); this.untold = window.setTimeout(() => { this.told = undefined; this.show(); }, TOLD); }
  private keep(): void { localStorage.setItem(KEEP, JSON.stringify(this.has)); this.show(); void this.ask(); }

  /** A wish never rings, so there is nothing to mute. */
  private muted(kind: Kind): boolean { return !SILENT.has(kind) && (kind === 'dead' ? !this.has.hearse : this.has.muted.includes(kind)); }
  private mute(kind: Kind): void {
    const { has } = this, on = !this.muted(kind);
    if (kind === 'dead') has.hearse = !on; else has.muted = on ? [...has.muted, kind] : has.muted.filter(k => k !== kind);
    // On its own page the switch says it already.
    if (this.view !== 'bells') this.tell(`${FACES[kind][3]} ${on ? 'muted' : 'unmuted'}`, has.bell ? on ? "Won't ring" : 'Will ring again' : on ? 'Moved to the bottom' : 'Moved back up');
    this.chosen = undefined; this.keep();
  }

  private show(): void {
    const { view, bell, tabs, told, has, up } = this, zone = ZONES.find(z => z[0] === view);
    if (up && view === 'to_do') this.unseen.clear();
    this.glow(); this.back.hidden = !zone && view !== 'bells'; bell.hidden = view === 'bells'; const under = view === 'bells' ? this.before : view; tabs[0].ariaSelected = String(under === 'to_do'); tabs[1].ariaSelected = String(under !== 'to_do'); tabs[0].classList.toggle('news', this.unseen.size > 0);
    const { news } = this, rows = news ? rowsOf(news) : [];
    // Anything is made again only when it says something else, so that nothing is lost under the pointer.
    const text = JSON.stringify([view, told, has, up || this.peeked, this.chosen, !news ? '' : view === 'to_do' ? [rows, rows.map(r => r.deed && this.host.can(r.deed.does))] : zone ? news.growth[zone[0]] : [news.money, news.people, news.growth]]);
    if (text === this.shown) return;
    this.shown = text; this.head.className = told ? 'told' : ''; this.head.replaceChildren(told?.[0] ?? zone?.[1] ?? (view === 'to_do' ? 'To do' : view === 'bells' ? 'Notifications' : 'City'), ...(told ? [el('small', '', told[1])] : []));
    bell.replaceChildren(plain(has.bell ? 'bell' : 'bell_off')); bell.classList.toggle('off', !has.bell);
    if (view === 'bells') this.page.replaceChildren(...this.bells());
    else if (news) this.page.replaceChildren(...(view === 'to_do' ? this.things(rows) : zone ? this.zone(news.growth[zone[0]]) : this.city(news)));
    this.page.querySelector('[aria-expanded=true]')?.parentElement!.scrollIntoView({ block: 'nearest' });
  }
  private things(rows: readonly Row[]): HTMLElement[] {
    const { up } = this, listed = up ? [...rows.filter(r => !this.muted(r.kind)), ...rows.filter(r => this.muted(r.kind))] : rows.filter(r => r.kind === this.peeked);
    return listed.length ? listed.map(r => this.thing(r, up)) : [el('div', 'none', 'Nothing right now')];
  }
  private thing(r: Row, up: boolean): HTMLElement {
    const [icon, , from] = FACES[r.kind], open = up && this.chosen === r.kind, muted = this.muted(r.kind), { deed } = r;
    const row = button('row', () => { this.chosen = r.kind; if (r.at) this.host.look(r.at); this.show(); }, el('span', 'badge', coloured(icon)), el('span', 'words', el('small', '', from), el('b', '', r.title), el('span', '', r.detail))); row.ariaExpanded = String(open);
    const go = deed && this.host.can(deed.does) && button('do', () => { void this.host.act(deed.does, r).then(why => { if (why) { if (!this.up) this.open(); this.say(why); } else this.close(); }, why => { console.error(why); this.say('That did not work'); }); }, deed.text);
    const deeds = open && (go || !SILENT.has(r.kind)) ? el('div', 'deeds', go, !SILENT.has(r.kind) && button('', () => this.mute(r.kind), muted ? 'Unmute' : 'Mute'))
      : !up && r.kind === 'dead' && el('div', 'deeds asks', go, button('', () => { this.unseen.delete(r.kind); this.close(); }, 'Not now'), button('', () => { this.unseen.delete(r.kind); this.has.hearse = false; this.close(); this.keep(); }, "Don't ask again"));
    const all = el('div', muted ? 'thing muted' : 'thing', row, deeds); all.style.setProperty('--tint', FACES[r.kind][1]); return all;
  }
  /** Everything that can ring, whether or not there is any of it now. */
  private bells(): HTMLElement[] {
    const { has } = this, line = (icon: string, name: string, on: boolean, does: () => void) => { const b = button('switch', does, coloured(icon), el('span', '', name), el('i')); b.role = 'switch'; b.ariaChecked = String(on); return b; };
    const kinds = el('div', has.bell ? 'card switches' : 'card switches off', ...KINDS.filter(k => !SILENT.has(k)).map(k => line(FACES[k][0], FACES[k][3], !this.muted(k), () => this.mute(k))));
    return [el('div', 'card switches', line(has.bell ? 'bell' : 'bell_off', 'Phone rings', has.bell, () => { has.bell = !has.bell; this.keep(); })), kinds];
  }
  private city({ money, people, growth }: CityNews): HTMLElement[] {
    const on = () => chevron('M4 5l6 6-6 6');
    return [button('row card money', () => this.host.economy(), image('/ui/icons/money.svg'), el('span', 'words', el('b', '', 'Economy'), el('strong', '', grouped(money)), el('span', '', plain('agents'), counted(people, 'person', 'people'))), on()),
      ...ZONES.map(([zone, name, tint]) => {
        const g = growth[zone], full = el('i'), bar = el('span', 'level', full); full.style.width = `${Math.min(1, Math.max(0, g.bar)) * 100}%`;
        const row = button('row card zone', () => this.go(zone), el('span', 'badge', coloured(zone)), el('span', 'words', el('b', '', name), el('span', '', zoneLine(zone, g)), bar), on()); row.style.setProperty('--tint', tint); return row;
      })];
  }
  private zone({ figures, notes }: Growth): HTMLElement[] {
    const lines = FIGURES.flatMap(([key, icon, name, step]) => { const n = figures[key]; return n === undefined || (step && n === 0) ? [] : [el('div', n > 0 ? '' : 'nil', plain(icon), name, el('b', '', grouped(n)))]; });
    return [...(lines.length ? [el('div', 'card figures', ...lines)] : []), ...notes.map(n => el('div', 'card note', lines.length > 0 && plain('warning'), n))];
  }
}
type Growth = CityNews['growth'][Zone];
