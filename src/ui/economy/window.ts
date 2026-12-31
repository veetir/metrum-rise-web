// SPDX-License-Identifier: GPL-3.0-or-later
/** The economy window: the bar with its five pages, the place it stands in, and the second's refresh. Closed, nothing of it is left on the page. */
import '../menu.css';
import './economy.css';
import { coloured, el, plain, scale } from '../dom.ts';
import { Budget, Education, Policy, Population, Services, type Host } from './pages.ts';
import type { EconomyOverview, EconomySource } from './source.ts';
import { moment } from './wish.ts';

const KEEP = 'metrum.economy', REFRESH = 1000, WIDE = 960, LEAST = 200, EDGE = 10, TOP = 58;
const PAGES = [['Budget', 'budget'], ['Services', 'power'], ['Policy', 'policy'], ['Population', 'population'], ['Education', 'education']] as const;
type Page = (typeof PAGES)[number][0];

// Kept from one opening to the next.
let page: Page = 'Budget', days = 7, chosen = '', open: (() => void) | undefined;
function placed(): { x: number; y: number } | undefined { try { const at = JSON.parse(localStorage.getItem(KEEP) ?? ''); return Number.isFinite(at.x + at.y) ? at : undefined; } catch { return undefined; } }

/** Opens the window with the figures of `source`, in place of one that is open; gives what closes it. `closed` is called when it does, by whatever way. */
export function openEconomy(source: EconomySource, closed: () => void = () => {}): () => void {
  open?.();
  const before = document.activeElement as HTMLElement | null, byKeys = Boolean(before?.matches(':focus-visible'));
  const root = el('div'), bar = el('div', 'bar'), sheet = el('div', 'sheet'), said = el('div', 'said'); root.id = 'economy'; root.role = 'dialog'; root.ariaLabel = 'Economy'; said.role = 'status'; said.hidden = true;
  let overview: EconomyOverview | undefined, asked = 0, asking: Page | undefined, quiet = 0, at = placed(), over = false;

  const host: Host = {
    get days() { return days; }, get chosen() { return chosen; },
    range: next => { days = next; fill(); }, choose: policy => { if (policy !== chosen) { chosen = policy; fill(); } },
    say: why => { if (over) return; said.textContent = why; said.hidden = false; clearTimeout(quiet); quiet = window.setTimeout(() => { said.hidden = true; }, 4000); },
    fund: value => source.set_economy_service_funding('electricity', value), set: (policy, value) => source.set_economy_policy_value(policy, value),
  };
  const pages = { Budget: new Budget(host), Services: new Services(host), Policy: new Policy(host), Population: new Population(), Education: new Education() };
  // The axis is measured in the window's own letters.
  const letters = Promise.all([400, 600, 700].map(weight => document.fonts.load(`${weight} 15px Menu`))).catch(() => {});

  const appear = (name: Page) => { pages[name].root.hidden = false; };
  const fill = () => { if (overview && (page === 'Budget' || page === 'Services' || page === 'Policy')) { pages[page].fill(overview, overview.history.slice(-days), asked); appear(page); } };
  /** Asks for what the open page shows; what comes after it was left or closed is dropped. */
  const refresh = async () => {
    if (asking === page || document.hidden) return;
    const name = page, from = moment(); asking = name;
    try {
      if (name === 'Population') { const people = await source.get_population_overview(); await letters; if (!over && page === name) { pages[name].fill(people); appear(name); } }
      else if (name === 'Education') { const [learning, lacking] = await Promise.all([source.get_education_overview(), source.get_schooling_warnings()]); await letters; if (!over && page === name) { pages[name].fill(learning, lacking.children); appear(name); } }
      else { const next = await source.get_economy_overview(); await letters; if (!over && from > asked) { overview = next; asked = from; fill(); } }
    } catch (why) { console.error(why); host.say('No figures from the city'); }
    if (asking === name) asking = undefined;
  };

  const tabs = PAGES.map(([name, icon]) => { const b = el('button', '', coloured(icon), name); b.role = 'tab'; b.addEventListener('click', () => turn(name)); return [name, b] as const; });
  const turn = (next: Page) => {
    page = next; sheet.scrollTop = 0;
    for (const [name, b] of tabs) { b.ariaSelected = String(name === next); b.tabIndex = name === next ? 0 : -1; pages[name].root.hidden = true; }
    fill(); void refresh();
  };
  const list = el('div', 'tabs', ...tabs.map(([, b]) => b)); list.role = 'tablist';
  list.addEventListener('keydown', e => {
    const now = tabs.findIndex(([name]) => name === page), to = { ArrowRight: now + 1, ArrowLeft: now + tabs.length - 1, Home: 0, End: tabs.length - 1 }[e.key]; if (to === undefined) return;
    e.preventDefault(); const [name, b] = tabs[to % tabs.length]!; turn(name); b.focus();
  });
  const cross = el('button', 'cross', plain('close')); cross.ariaLabel = 'Close'; cross.addEventListener('click', () => close());
  bar.append(list, cross); for (const [name] of PAGES) { const { root: one } = pages[name]; one.role = 'tabpanel'; one.ariaLabel = name; one.classList.add('page'); sheet.append(one); }
  root.append(bar, sheet, said);

  /** Stands where it was left, as far as that is on the screen; what does not fit under the bar scrolls. */
  const fit = () => {
    const zoom = scale(), wide = WIDE * zoom; root.style.setProperty('zoom', String(zoom)); const high = bar.offsetHeight * zoom;
    const x = Math.min(Math.max(at?.x ?? (innerWidth - wide) / 2, 0), innerWidth - wide), y = Math.min(Math.max(at?.y ?? TOP, 0), Math.max(innerHeight - high - LEAST * zoom, 0));
    root.style.left = `${x / zoom}px`; root.style.top = `${y / zoom}px`; sheet.style.maxHeight = `${Math.max((innerHeight - y - high - EDGE) / zoom, LEAST)}px`;
  };
  bar.addEventListener('pointerdown', e => {
    if ((e.target as Element).closest('button') || e.button !== 0) return;
    const r = root.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top, move = (to: PointerEvent) => { at = { x: to.clientX - dx, y: to.clientY - dy }; fit(); };
    bar.setPointerCapture(e.pointerId); bar.addEventListener('pointermove', move);
    bar.addEventListener('lostpointercapture', () => {
      bar.removeEventListener('pointermove', move); const now = root.getBoundingClientRect(); at = { x: now.left, y: now.top };
      // Without room to keep it, it opens in the middle next time.
      try { localStorage.setItem(KEEP, JSON.stringify(at)); } catch {}
    }, { once: true });
  });
  // The map gets nothing of what happens on the window. Keys go back to the game after a button was pressed with the pointer.
  for (const kind of ['pointerdown', 'wheel', 'keydown', 'click', 'dblclick'] as const) root.addEventListener(kind, e => e.stopPropagation(), { passive: true });
  root.addEventListener('contextmenu', e => e.preventDefault());
  root.addEventListener('click', e => { if (e.detail > 0) (e.target as Element).closest('button')?.blur(); });
  const escape = (e: KeyboardEvent) => { if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); } };
  addEventListener('keydown', escape, { capture: true }); addEventListener('resize', fit);
  const every = setInterval(() => void refresh(), REFRESH);

  const close = () => {
    if (over) return;
    over = true; open = undefined; clearInterval(every); clearTimeout(quiet); removeEventListener('keydown', escape, { capture: true }); removeEventListener('resize', fit);
    const inside = root.contains(document.activeElement); root.remove(); if (inside && byKeys) before?.focus(); closed();
  };
  document.body.append(root); turn(page); fit(); if (byKeys) tabs.find(([name]) => name === page)![1].focus();
  return open = close;
}
