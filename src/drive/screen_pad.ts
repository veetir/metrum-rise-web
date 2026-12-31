// SPDX-License-Identifier: GPL-3.0-or-later
/** A stick and buttons on a phone's screen, read as one more controller. */
import { coloured } from '../ui/dom.ts';
import { HANDHELD } from '../ui/handheld.ts';
import { PAD, type Raw } from './pads.ts';
import { clamp } from './sums.ts';
import './screen_pad.css';

export type Going = 'car' | 'foot' | 'air' | 'scooter' | 'ski';
type Key = readonly [name: string, button: number];
const LEAVE: Key = ['City', PAD.start], CHANGE: Key = ['Change', PAD.top], OUT: Key = ['Get out', PAD.right];
/** What each way of going has: under the right thumb, the most used last, and along the top. */
const KEYS: Readonly<Record<Going, { thumb: readonly Key[]; top: readonly Key[] }>> = {
  car: { thumb: [['Handbrake', PAD.rightShoulder], ['Brake', PAD.leftTrigger], ['Gas', PAD.rightTrigger]], top: [['Jobs', PAD.leftShoulder], ['Horn', PAD.leftStick], OUT, CHANGE, LEAVE] },
  foot: { thumb: [['Get in', PAD.right], ['Run', PAD.bottom]], top: [CHANGE, LEAVE] },
  air: { thumb: [['Down', PAD.left], ['Up', PAD.bottom]], top: [OUT, CHANGE, LEAVE] },
  scooter: { thumb: [['Hop', PAD.rightTrigger], ['Boost', PAD.leftShoulder], ['Brake', PAD.left], ['Gas', PAD.bottom]], top: [['Get off', PAD.right], CHANGE, LEAVE] },
  ski: { thumb: [['Brake', PAD.leftTrigger], ['Gas', PAD.rightTrigger]], top: [CHANGE, LEAVE] },
};
/** The pictures that are not called what the button is. */
const ICONS: Readonly<Record<string, string>> = { 'Get off': 'get_out', Up: 'go_up', Down: 'go_down' };
/** The stick is at its end this far from where the thumb came down. */
const REACH = 52;

class ScreenPad implements Raw {
  readonly id = 'screen'; readonly mapping = 'standard'; readonly axes = [0, 0, 0, 0]; readonly buttons = Array.from({ length: 16 }, () => ({ value: 0, pressed: false }));
  private readonly box = document.createElement('div'); private readonly stick = document.createElement('div'); private readonly keys = document.createElement('div'); private going: Going | undefined;
  constructor() {
    const { box, stick, axes } = this, ring = document.createElement('i'), knob = document.createElement('b'); box.id = 'pad'; box.hidden = true; stick.className = 'stick'; ring.append(knob); stick.append(ring); box.append(stick, this.keys); document.body.append(box);
    let finger = -1, x = 0, y = 0; const rest = () => { finger = -1; axes[0] = axes[1] = 0; ring.removeAttribute('style'); knob.removeAttribute('style'); };
    stick.addEventListener('pointerdown', e => { if (finger >= 0) return; finger = e.pointerId; stick.setPointerCapture(finger); x = e.clientX; y = e.clientY; ring.style.left = `${x}px`; ring.style.top = `${y - stick.getBoundingClientRect().top}px`; });
    stick.addEventListener('pointermove', e => { if (e.pointerId !== finger) return; const dx = e.clientX - x, dy = e.clientY - y, k = Math.min(REACH / Math.max(Math.hypot(dx, dy), 1), 1); axes[0] = clamp(dx * k / REACH, -1, 1); axes[1] = clamp(dy * k / REACH, -1, 1); knob.style.transform = `translate(${dx * k}px,${dy * k}px)`; });
    for (const end of ['pointerup', 'pointercancel'] as const) stick.addEventListener(end, e => { if (e.pointerId === finger) rest(); });
    // A page that goes out of sight hears of no finger lifted.
    addEventListener('visibilitychange', () => { rest(); this.letGo(); });
  }
  /** Shows the controls for a way of going, or none. */
  show(going: Going | undefined): void {
    if (going === this.going) return; this.going = going; this.box.hidden = !going; this.letGo(); this.axes.fill(0); if (!going) return;
    this.keys.replaceChildren(...(['thumb', 'top'] as const).map(where => { const row = document.createElement('div'); row.className = where; row.append(...KEYS[going][where].map(k => this.key(k))); return row; }));
    document.documentElement.style.setProperty('--keys', `${(this.keys.lastElementChild as HTMLElement).offsetWidth}px`);
  }
  private letGo(): void { for (const b of this.buttons) { b.value = 0; b.pressed = false; } }
  private key([name, button]: Key): HTMLElement {
    const b = document.createElement('button'), of = this.buttons[button]!, push = (on: boolean) => { of.value = Number(on); of.pressed = on; b.toggleAttribute('data-on', on); }; let presses = 0; b.append(coloured(`pad_${ICONS[name] ?? name.toLowerCase().replace(' ', '_')}`)); b.ariaLabel = name; b.dataset.key = name;
    // The quickest tap is still seen by one frame.
    b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); presses++; push(true); }); for (const end of ['pointerup', 'pointercancel'] as const) b.addEventListener(end, () => { const mine = ++presses; requestAnimationFrame(() => requestAnimationFrame(() => { if (mine === presses) push(false); })); }); return b;
  }
}
/** Only a phone has it. */
export const screenPad = HANDHELD ? new ScreenPad() : undefined;
/** All controllers, the one on the screen among them. */
export const padsNow = (): readonly (Raw | null)[] => (screenPad ? [...navigator.getGamepads(), screenPad] : navigator.getGamepads());
