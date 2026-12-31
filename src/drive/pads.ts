// SPDX-License-Identifier: GPL-3.0-or-later
/** Controllers, all with the buttons of a standard one, also where the browser does not know the pad. Buttons are named by where they are. */
import { clamp } from './sums.ts';

export const PAD = { bottom: 0, right: 1, left: 2, top: 3, leftShoulder: 4, rightShoulder: 5, leftTrigger: 6, rightTrigger: 7, back: 8, start: 9, leftStick: 10, rightStick: 11, up: 12, down: 13, dpadLeft: 14, dpadRight: 15 } as const;
const BUTTONS = 16, DEAD = 0.15;
/** A cheap pad that browsers know only by its numbers: where each standard button is on it. Its cross comes as an axis that goes around. */
const PLAIN = { ids: ['2563', '0575'], buttons: [1, 2, 0, 3, 4, 5, 6, 7, 8, 9, 10, 11] } as const, CROSS = [-1, -5 / 7, -3 / 7, -1 / 7, 1 / 7, 3 / 7, 5 / 7, 1];
export interface Raw { readonly id: string; readonly mapping: string; readonly axes: readonly number[]; readonly buttons: readonly { readonly value: number; readonly pressed: boolean }[] }

/** From the edge of the dead zone, 0, to the end, 1. */
const past = (v: number) => Math.sign(v) * Math.max(Math.abs(v) - DEAD, 0) / (1 - DEAD);

export class Pads {
  /** The sticks, -1 to 1, right and down; and how far each button is pushed. */ x = 0; y = 0; lookX = 0; lookY = 0; readonly push = new Float32Array(BUTTONS);
  private readonly was = new Uint8Array(BUTTONS); private readonly is = new Uint8Array(BUTTONS); private fresh = true;

  /** Reads all pads once a frame. */
  read(pads: readonly (Raw | null)[]): void {
    this.x = this.y = this.lookX = this.lookY = 0; this.push.fill(0); this.was.set(this.is);
    for (const p of pads) {
      if (!p) continue;
      const plain = p.mapping !== 'standard'; if (plain && !PLAIN.ids.every(n => p.id.includes(n))) continue;
      this.x += past(p.axes[0] ?? 0); this.y += past(p.axes[1] ?? 0); this.lookX += past(p.axes[2] ?? 0); this.lookY += past(p.axes[3] ?? 0);
      for (let i = 0; i < BUTTONS; i++) { const b = p.buttons[plain && i < 12 ? PLAIN.buttons[i]! : i]; if (b) this.push[i] = Math.max(this.push[i]!, b.value, b.pressed ? 1 : 0); }
      if (plain) for (let k = 0; k < CROSS.length; k++) if (Math.abs((p.axes[9] ?? 2) - CROSS[k]!) < 0.1) {
        // From straight up it goes around by eighths.
        if (k === 7 || k < 2) this.push[PAD.up] = 1; if (k > 0 && k < 4) this.push[PAD.dpadRight] = 1; if (k > 2 && k < 6) this.push[PAD.down] = 1; if (k > 4 && k < 8) this.push[PAD.dpadLeft] = 1;
      }
    }
    this.x = clamp(this.x, -1, 1); this.y = clamp(this.y, -1, 1); this.lookX = clamp(this.lookX, -1, 1); this.lookY = clamp(this.lookY, -1, 1);
    for (let i = 0; i < BUTTONS; i++) this.is[i] = this.push[i]! > 0.5 ? 1 : 0;
    if (this.fresh) { this.was.set(this.is); this.fresh = false; }
  }
  /** Buttons held when a drive begins do nothing until they are let go. */
  begin(): void { this.fresh = true; }
  held(button: number): boolean { return this.is[button] === 1; }
  pressed(button: number): boolean { return this.is[button] === 1 && this.was[button] === 0; }
  trigger(button: number): number { return Math.max(past(this.push[button]!), 0); }
}
