// SPDX-License-Identifier: GPL-3.0-or-later
/** Speed, gear and revs in the corner while driving: an arc of notches that fills with the revs. Drawn again only when what it shows is another. */
import { HANDHELD } from '../ui/handheld.ts';

const WIDE = 330, HIGH = 250, X = 120, Y = 78, RADIUS = 142, THICK = 17, FROM = 78, TO = -22, NOTCHES = 50, RED_SHARE = 0.88;
const RED = '226,30,47', ACCENT = '97,204,224';

export class Gauge {
  readonly canvas = document.createElement('canvas'); private readonly pen = this.canvas.getContext('2d')!;
  /** What stands on the page: the dial, or on a phone the speed alone. */
  readonly box: HTMLElement = HANDHELD ? document.createElement('div') : this.canvas; private readonly number = document.createElement('b');
  private red = 7200; private step = 2000; private full = 8000; private kmh = -1; private gear = -1; private lit = -1; private scale = 0;

  constructor() { this.box.className = 'gauge'; if (HANDHELD) this.box.append(this.number, 'km/h'); else this.canvas.style.cssText = `width:${WIDE}px;height:${HIGH}px`; }
  /** Fits the scale to an engine. */
  fit(red: number): void { this.red = red; this.step = red > 4000 ? 2000 : 500; this.full = Math.ceil(red / this.step * 1.05) * this.step; this.kmh = -1; }
  show(speed: number, gear: number, rpm: number): void {
    const kmh = Math.round(Math.abs(speed) * 3.6), lit = Math.round(Math.min(Math.max(rpm / this.full, 0), 1) * NOTCHES), scale = devicePixelRatio;
    if (HANDHELD) { if (kmh !== this.kmh) this.number.textContent = String(this.kmh = kmh); return; }
    if (kmh === this.kmh && gear === this.gear && lit === this.lit && scale === this.scale) return;
    if (scale !== this.scale) { this.scale = scale; this.canvas.width = WIDE * scale; this.canvas.height = HIGH * scale; }
    this.kmh = kmh; this.gear = gear; this.lit = lit; this.draw();
  }

  private draw(): void {
    const { pen, full } = this, redFrom = this.red * RED_SHARE / full, way = (share: number): [number, number] => { const a = (FROM + (TO - FROM) * share) * Math.PI / 180; return [Math.cos(a), Math.sin(a)]; };
    pen.setTransform(this.scale, 0, 0, this.scale, 0, 0); pen.clearRect(0, 0, WIDE, HIGH); pen.lineJoin = 'round';
    for (let i = 0; i < NOTCHES; i++) {
      const share = (i + 0.5) / NOTCHES, [c, s] = way(share), near = RADIUS - THICK * (0.55 + 0.45 * share), red = share > redFrom, on = i < this.lit;
      for (const [by, wide, colour] of [[1, 4.6, 'rgba(0,0,0,.55)'], [0, 3.4, red ? `rgba(${RED},${on ? 1 : 0.35})` : on ? `rgb(${ACCENT})` : 'rgba(255,255,255,.16)']] as const) {
        pen.strokeStyle = colour; pen.lineWidth = wide; pen.beginPath(); pen.moveTo(X + c * near + by, Y + s * near + by); pen.lineTo(X + c * RADIUS + by, Y + s * RADIUS + by); pen.stroke();
      }
    }
    for (let n = this.step; n <= full + 1; n += this.step) { const [c, s] = way(n / full); this.text(X + c * (RADIUS + 19), Y + s * (RADIUS + 19) + 6, this.step >= 1000 ? `${Math.round(n / 1000)}` : (n / 1000).toFixed(1), 17, n / full > redFrom ? `rgb(${RED})` : '#fff', 'center'); }
    const right = X + 88; this.text(right, Y + 62, `${this.kmh}`, 64, '#fff', 'right'); this.text(right, Y + 86, 'km/h', 18, '#b8b8b8', 'right'); this.text(right, Y + 4, this.gear ? `${this.gear}` : 'R', 34, `rgb(${ACCENT})`, 'right');
  }
  private text(x: number, y: number, text: string, size: number, colour: string, align: CanvasTextAlign): void {
    const { pen } = this; pen.font = `600 ${size}px Menu, sans-serif`; pen.textAlign = align; pen.strokeStyle = 'rgba(0,0,0,.55)'; pen.lineWidth = 5; pen.strokeText(text, x, y); pen.fillStyle = colour; pen.fillText(text, x, y);
  }
}
