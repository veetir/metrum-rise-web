// SPDX-License-Identifier: GPL-3.0-or-later
/** The smoke and noise map views: the button in the top bar, and the legend under it with the two to choose from. */
import './views.css';
import { bytes, lay, type View } from '../render/views.ts';
import { el } from './dom.ts';

export class Views {
  /** 0 none, else the simulation's number of the view. */ private shown = 0; private day = -1; private asked = 0; private views: readonly (View | null)[] = [];
  private readonly button: HTMLElement; private readonly root = el('div'); private readonly ask: (mode: number) => Promise<View | null>;
  constructor(button: HTMLElement, ask: (mode: number) => Promise<View | null>) {
    this.button = button; this.ask = ask; this.root.id = 'views'; this.root.hidden = true; document.body.append(this.root); button.hidden = false;
    button.addEventListener('click', () => { button.blur(); this.show(this.shown ? 0 : 1); });
  }
  get open(): boolean { return this.shown > 0; }
  /** Opens a view, or closes the open one. */
  show(mode: number): void {
    if (mode === this.shown) return;
    const opened = !this.shown; this.shown = mode; this.button.setAttribute('aria-pressed', String(mode > 0));
    if (!mode) { this.day = -1; this.views = []; this.asked++; this.root.hidden = true; lay(undefined); } else if (!opened) this.draw();
  }
  /** Once a frame: an open view is renewed as a day begins. */
  step(day: number): void {
    if (!this.shown || day === this.day) return;
    this.day = day; const asked = ++this.asked;
    void Promise.all([1, 2].map(mode => this.ask(mode))).then(views => { if (asked === this.asked) { this.views = views; this.draw(); } });
  }
  private draw(): void {
    const view = this.views[this.shown - 1]; lay(view ?? undefined); this.root.hidden = !view; if (!view) return;
    const tabs = this.views.map((v, i) => { const b = el('button', '', v?.name ?? ''); b.setAttribute('aria-pressed', String(i + 1 === this.shown)); b.addEventListener('click', () => { b.blur(); this.show(i + 1); }); return b; });
    const inks = bytes(view.colours), last = inks.length / 4 - 1, [from] = view.words[0]!, first = Math.round(from * last), bar = el('div', 'levels');
    // Opaque: on the ground the light ones let it show through.
    bar.style.background = `linear-gradient(90deg,${Array.from({ length: last - first + 1 }, (_, i) => `rgb(${inks.slice((first + i) * 4, (first + i) * 4 + 3).join(' ')})`).join()})`;
    // Each word is as wide as its levels are long, so it begins where they do.
    const words = el('div', 'words', ...view.words.map(([at, word], i) => { const one = el('span', '', word); one.style.flexGrow = String((view.words[i + 1]?.[0] ?? 1) - at); return one; }));
    this.root.replaceChildren(el('div', 'tabs', ...tabs), bar, words);
  }
}
