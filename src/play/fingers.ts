// SPDX-License-Identifier: GPL-3.0-or-later
/** Fingers over the city. One moves the map, or works as the mouse where a tool has something to drag; a tap is a click; two tilt the view, pinch and turn it, and never move it. */
import type { Overlook } from './overlook';

/** A finger that has gone less than this has not moved. */
const STILL = 9;
/** Two fingers have turned about each other, radians, or come apart, as a logarithm, once they have by more than this; while they tilt the view, by so many times more. */
const TURNED = 0.2, SPREAD = 0.12, SURER = 3;
interface Finger { x: number; y: number }

export class Fingers {
  private readonly canvas: HTMLElement; private readonly over: Overlook; private readonly on: () => boolean; private readonly tool: (x: number, y: number) => boolean;
  private readonly down = new Map<number, Finger>(); private doing: 'nothing' | 'waits' | 'mouse' | 'map' = 'nothing'; private from: Finger = { x: 0, y: 0 };
  /** Of two fingers: how far each has gone up or down that the other has not yet, and how much they have turned and spread. */
  private readonly went = [0, 0]; private turned = 0; private spread = 0; private tilted = 0; private turns = false; private pinches = false;
  /** `on`: the city is what they touch; `tool`: what is in hand is dragged from there. */
  constructor(canvas: HTMLElement, over: Overlook, on: () => boolean, tool: (x: number, y: number) => boolean) {
    this.canvas = canvas; this.over = over; this.on = on; this.tool = tool;
    for (const what of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const) canvas.addEventListener(what, e => {
      if (e.pointerType !== 'touch') return;
      if (!this.on()) { this.down.clear(); this.doing = 'nothing'; return; }
      e.preventDefault(); e.stopImmediatePropagation(); this[what](e);
    }, { capture: true });
    // A lifted finger leaves the page; what it last touched is still meant.
    canvas.addEventListener('pointerleave', e => { if (e.pointerType === 'touch') e.stopImmediatePropagation(); }, { capture: true });
  }
  private mouse(what: string, id: number, { x, y }: Finger, buttons: number): void { this.canvas.dispatchEvent(new PointerEvent(what, { pointerId: id, pointerType: 'mouse', clientX: x, clientY: y, button: what === 'pointermove' ? -1 : 0, buttons, bubbles: true, cancelable: true })); }
  private pointerdown(e: PointerEvent): void {
    this.canvas.setPointerCapture(e.pointerId); this.down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.down.size === 1) { this.from = { x: e.clientX, y: e.clientY }; this.doing = 'waits'; }
    // A second finger says that the first meant the map.
    else { if (this.doing === 'mouse') this.mouse('pointercancel', e.pointerId, this.from, 0); this.doing = 'map'; this.meet(); }
  }
  /** Two fingers begin: what lies between them stays there. */
  private meet(): void { const [p, q] = [...this.down.values()] as [Finger, Finger]; this.went.fill(0); this.turned = this.spread = this.tilted = 0; this.turns = this.pinches = false; this.over.grasp((p.x + q.x) / innerWidth - 1, 1 - (p.y + q.y) / innerHeight); }
  private pointermove(e: PointerEvent): void {
    const f = this.down.get(e.pointerId); if (!f) return; const x = e.clientX, y = e.clientY, dx = x - f.x, dy = y - f.y;
    if (this.down.size === 1) {
      if (this.doing === 'waits') { if (Math.hypot(x - this.from.x, y - this.from.y) < STILL) return; this.doing = this.tool(this.from.x, this.from.y) ? 'mouse' : 'map'; if (this.doing === 'mouse') { this.mouse('pointermove', e.pointerId, this.from, 0); this.mouse('pointerdown', e.pointerId, this.from, 1); } }
      f.x = x; f.y = y; if (this.doing === 'mouse') this.mouse('pointermove', e.pointerId, f, 1); else this.over.slide(dx, dy);
      return;
    }
    const [p, q] = [...this.down.values()] as [Finger, Finger], other = f === p ? q : p, was = Math.hypot(f.x - other.x, f.y - other.y), turned = Math.atan2(f.y - other.y, f.x - other.x); f.x = x; f.y = y;
    const is = Math.hypot(x - other.x, y - other.y), turn = Math.atan2(y - other.y, x - other.x) - turned, angle = Math.atan2(Math.sin(turn), Math.cos(turn));
    // What both have gone up or down tilts the view; what only one has is a turn or a pinch.
    const { went } = this, me = f === p ? 0 : 1; went[me] = went[me]! * dy < 0 ? dy : went[me]! + dy;
    if (went[0]! * went[1]! > 0) { const both = Math.sign(went[0]!) * Math.min(Math.abs(went[0]!), Math.abs(went[1]!)); went[0]! -= both; went[1]! -= both; this.over.turn(0, both); this.tilted += Math.abs(both); }
    if (was < 20 || is < 20) return;
    // Fingers side by side are never quite still to each other: a turn and a pinch each begin once they are meant.
    const sure = this.tilted > STILL ? SURER : 1; this.turned += angle; this.spread += Math.log(is / was); this.turns ||= Math.abs(this.turned) > TURNED * sure; this.pinches ||= Math.abs(this.spread) > SPREAD * sure;
    if (this.turns || this.pinches) this.over.twist(this.turns ? angle : 0, this.pinches ? was / is : 1);
  }
  private pointerup(e: PointerEvent): void {
    const f = this.down.get(e.pointerId); if (!f) return; this.down.delete(e.pointerId); const at = { x: e.clientX, y: e.clientY };
    if (this.doing === 'waits') { this.mouse('pointermove', e.pointerId, at, 0); this.mouse('pointerdown', e.pointerId, at, 1); this.mouse('pointerup', e.pointerId, at, 0); } else if (this.doing === 'mouse') this.mouse('pointerup', e.pointerId, at, 0);
    if (!this.down.size) this.doing = 'nothing';
  }
  private pointercancel(e: PointerEvent): void { this.down.delete(e.pointerId); if (this.doing === 'mouse') this.mouse('pointercancel', e.pointerId, this.from, 0); this.doing = this.down.size ? 'map' : 'nothing'; }
}
