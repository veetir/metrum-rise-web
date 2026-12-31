// SPDX-License-Identifier: GPL-3.0-or-later
/** Keys and the controller as the jet ski's controls. */
import { padsNow } from '../drive/screen_pad';
import { held } from './fly';
import type { Controls } from './scooter';
const down = (...keys: string[]) => Number(keys.some(k => held.has(k)));
export function controls(): Controls {
  const pad = padsNow().find(p => p?.mapping === 'standard'), stick = pad?.axes[0] ?? 0;
  const push = (i: number) => pad?.buttons[i]?.value ?? 0;
  const keys = down('KeyA', 'ArrowLeft') - down('KeyD', 'ArrowRight');
  const bent = Math.abs(stick) < 0.12 ? 0 : -Math.sign(stick) * ((Math.abs(stick) - 0.12) / 0.88) ** 1.5;
  return {
    gas: Math.min(Math.max(down('KeyW', 'ArrowUp') + push(7) - down('KeyS', 'ArrowDown') - push(6), -1), 1),
    turn: Math.min(Math.max(keys + bent, -1), 1), loose: Boolean(down('Space')) || push(0) > 0.5 };
}
