// SPDX-License-Identifier: GPL-3.0-or-later
/** The phone in a car, as in the game (job_phone.gd): the jobs there are, and the one under way. The drive goes on under it. */
import '../menu.css';
import './phone.css';
import type { Jobs, Kind, Offer } from '../../drive/jobs.ts';
import { coloured, el, scale } from '../dom.ts';

const FACES: Record<Kind, readonly [icon: string, tint: string]> = { taxi: ['agents', '#b88f24'], food: ['commercial', '#d95947'], goods: ['industrial', '#4585cc'], patient: ['healthcare', '#cc2e29'], hearse: ['cross', '#5c6175'] };
const KEEP = 'metrum.jobs', PEEK = 4500;

export class JobPhone {
  private readonly root = el('div'); private readonly page = el('div', 'page'); private readonly head = el('h1'); private readonly said = el('div', 'said'); private readonly jobs: Jobs; private readonly buzz: () => void;
  private rows: HTMLButtonElement[] = []; private at = 0; private falls = 0; private quiet = 0; private peeks = false;
  constructor(jobs: Jobs, buzz: () => void) {
    this.jobs = jobs; this.buzz = buzz; const { root, said } = this; jobs.wants = localStorage.getItem(KEEP) !== 'off';
    root.id = 'jobs'; root.role = 'dialog'; root.ariaLabel = 'Jobs'; root.dataset.at = 'down'; said.role = 'status'; said.hidden = true; const shut = el('button', 'shut'); shut.innerHTML = '<svg viewBox="0 0 14 22"><path d="M2 6l10 10M12 6L2 16"/></svg>'; shut.ariaLabel = 'Close'; shut.addEventListener('click', () => this.close()); root.append(el('header', '', this.head, shut), this.page, said);
    for (const kind of ['pointerdown', 'wheel', 'dblclick'] as const) root.addEventListener(kind, e => e.stopPropagation(), { passive: true });
    root.addEventListener('contextmenu', e => e.preventDefault());
    root.addEventListener('click', e => { if (root.dataset.at === 'peek') { e.stopPropagation(); this.open(); } else if (e.detail > 0) (e.target as Element).closest('button')?.blur(); }, { capture: true });
    const fit = () => { const z = String(Math.min(scale(), innerHeight / 620)); root.style.setProperty('zoom', z); root.style.setProperty('--z', z); }; addEventListener('resize', fit); fit(); document.body.append(root);
  }
  get up(): boolean { return this.root.dataset.at === 'up'; }
  toggle(): void { if (this.up) this.close(); else this.open(); }
  open(): void { clearTimeout(this.falls); this.root.dataset.at = 'up'; this.at = 0; this.show(); }
  close(): void { clearTimeout(this.falls); this.root.dataset.at = 'down'; this.peeks = false; }
  /** A shift began: it looks up once when it has something. */
  begin(): void { this.peeks = true; this.show(); }
  say(why: string): void { this.said.textContent = why; this.said.hidden = false; clearTimeout(this.quiet); this.quiet = window.setTimeout(() => { this.said.hidden = true; }, 4000); }
  /** Up and down the list. */
  step(by: number): void { const n = this.rows.length; if (n) { this.at = (this.at + by + n) % n; this.mark(); } }
  choose(): void { this.rows[this.at]?.click(); }

  /** The offers or the job are others now. */
  show(): void {
    const { jobs, page, root } = this, { job, work } = jobs;
    if (this.peeks && jobs.offers.length && root.dataset.at === 'down') { this.peeks = false; root.dataset.at = 'peek'; this.buzz(); this.falls = window.setTimeout(() => { if (root.dataset.at === 'peek') this.close(); }, PEEK); }
    this.head.textContent = work === 'patient' ? 'Calls' : work === 'hearse' ? 'The deceased' : 'Jobs'; this.rows = []; const parts: HTMLElement[] = [];
    if (job) { const [icon, tint] = FACES[job.kind], b = el('button', 'do', 'Give up'), card = el('div', 'thing', el('div', 'row card', this.badge(icon, tint), el('span', 'words', el('b', '', job.title), el('span', '', job.detail))), el('div', 'deeds', b)); b.addEventListener('click', () => { jobs.giveUp(); }); this.rows.push(b); parts.push(card); }
    for (const o of jobs.offers) parts.push(this.row(o));
    if (!job && !jobs.offers.length) parts.push(el('div', 'none', work === 'taxi' && !jobs.wants ? 'Switched off' : jobs.none));
    if (work === 'taxi') { const b = el('button', 'switch', coloured('agents'), el('span', '', 'Taxi and deliveries'), el('i')); b.role = 'switch'; b.ariaChecked = String(jobs.wants); b.addEventListener('click', () => { jobs.wants = !jobs.wants; localStorage.setItem(KEEP, jobs.wants ? 'on' : 'off'); this.show(); }); parts.push(el('div', 'switches card', b)); this.rows.push(b); }
    page.replaceChildren(...parts); this.at = Math.min(this.at, Math.max(this.rows.length - 1, 0)); this.mark();
  }
  private badge(icon: string, tint: string): HTMLElement { const b = el('span', 'badge', coloured(icon)); b.style.setProperty('--tint', tint); return b; }
  private row(o: Offer): HTMLElement {
    const b = el('button', 'row', this.badge(...FACES[o.kind]), el('span', 'words', el('b', '', o.title), el('span', '', o.detail), el('span', '', o.way)), el('span', 'pay', coloured('money'), String(o.fare)));
    b.addEventListener('click', () => { this.jobs.accept(o); this.close(); }); this.rows.push(b); return el('div', 'thing', b);
  }
  private mark(): void { this.rows.forEach((r, i) => r.classList.toggle('at', i === this.at)); if (this.up) this.rows[this.at]?.scrollIntoView({ block: 'nearest' }); }
}
