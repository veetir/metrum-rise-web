// SPDX-License-Identifier: GPL-3.0-or-later
/** What a keyboard does for a tool, as buttons on a phone. */
import './handheld.css';
import { el } from './dom.ts';
const press = (code: string, key = '', ctrlKey = false) => { for (const what of ['keydown', 'keyup']) dispatchEvent(new KeyboardEvent(what, { code, key, ctrlKey, bubbles: true, cancelable: true })); };
export class HandBar {
  private readonly root = el('div');
  constructor() {
    const { root } = this; root.id = 'hand'; root.hidden = true;
    for (const [name, does] of [['Undo', () => press('KeyZ', 'z', true)], ['Cancel', () => press('Escape')], ['Build', () => press('Enter')]] as const) { const b = el('button', '', name); b.addEventListener('click', () => { b.blur(); does(); }); root.append(b); }
    document.body.append(root);
  }
  /** `next`: what the last button does now, if anything. */
  show(on: boolean, next: string): void { const build = this.root.children[2] as HTMLElement; if (this.root.hidden === on) this.root.hidden = !on; if (build.hidden === Boolean(next)) build.hidden = !next; if (next && build.textContent !== next) build.textContent = next; }
}
