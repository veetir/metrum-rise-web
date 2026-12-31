// SPDX-License-Identifier: GPL-3.0-or-later
/** The list of cars and their colours. A choice counts at once; a click on a name says that it is meant. */
export interface Offer { name: string; /** Red, green and blue, 0 to 1; one or none is no choice. */ paints: readonly (readonly number[])[] }

export class CarMenu {
  readonly box = document.createElement('div'); at = 0; paint = 0;
  private readonly rows: HTMLElement[]; private readonly swatches = document.createElement('div'); private readonly offers: readonly Offer[]; private readonly chosen: (clicked: boolean) => void;
  constructor(offers: readonly Offer[], chosen: (clicked: boolean) => void) {
    this.offers = offers; this.chosen = chosen; this.box.className = 'cars'; this.box.hidden = true; this.swatches.className = 'paints';
    this.rows = offers.map(({ name }, i) => { const b = document.createElement('button'); b.textContent = name; b.addEventListener('click', () => { b.blur(); this.choose(i, i === this.at ? this.paint : 0, true); }); return b; });
    this.box.append(...this.rows, this.swatches); this.show();
  }
  get open() { return !this.box.hidden; }
  set open(on: boolean) { this.box.hidden = !on; }
  /** Down and right are over 0. */
  step(rows: number, paints: number): void {
    const n = this.offers.length, many = this.offers[this.at]!.paints.length;
    if (rows) this.choose((this.at + rows + n) % n, 0); else if (paints && many > 1) this.choose(this.at, (this.paint + paints + many) % many);
  }
  /** Shows a choice without making it. */
  set(at: number, paint: number): void { this.at = Math.min(at, this.offers.length - 1); this.paint = Math.min(paint, Math.max(this.offers[this.at]!.paints.length - 1, 0)); this.show(); }
  private choose(at: number, paint: number, clicked = false): void { this.at = at; this.paint = paint; this.show(); this.chosen(clicked); }
  private show(): void {
    this.rows.forEach((r, i) => r.setAttribute('aria-pressed', String(i === this.at)));
    const { paints } = this.offers[this.at]!;
    this.swatches.replaceChildren(...(paints.length > 1 ? paints : []).map((p, i) => { const b = document.createElement('button'); b.style.background = `rgb(${p.map(v => Math.round(v * 255)).join()})`; b.setAttribute('aria-pressed', String(i === this.paint)); b.setAttribute('aria-label', `Colour ${i + 1}`); b.addEventListener('click', () => { b.blur(); this.choose(this.at, i); }); return b; }));
  }
}
