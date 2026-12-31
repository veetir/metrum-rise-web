// SPDX-License-Identifier: GPL-3.0-or-later
/** An eye behind a vehicle, and how the player turns it away from straight behind. */
import { clamp, wrap } from './sums.ts';

const MOST_UP = 0.1, LOWEST_LOOK = -0.9, STICK = [1.9, 0.5] as const, EASE = 3.2;

export class Look {
  /** Of the eye, and what it looks along. */ x = 0; y = 0; z = 0; yaw = 0; pitch = -0.2; fov = 60;
  /** The view turned by the player, from straight behind; and the look back. */ aside = 0; up = 0; back = false;
  private spinX = 0; private spinY = 0; private onStick = false;
  protected straight(): void { this.aside = this.up = this.spinX = this.spinY = 0; this.back = this.onStick = false; }
  /** Turned by the mouse, radians: it stays there. */
  turn(aside: number, up: number): void { this.aside = wrap(this.aside + aside); this.up = clamp(this.up + up, LOWEST_LOOK, MOST_UP); }
  /** Turned by the stick, each way -1 to 1: it swings back when that is let go. */
  lean(x: number, y: number, seconds: number): void {
    if (x || y) this.onStick = true;
    if (!this.onStick) return;
    // Finer near the middle; a spring at its critical damping, exact at any step.
    const l = Math.min(Math.hypot(x, y), 1), toX = -x * l * STICK[0], toY = -y * l * (y > 0 ? STICK[1] : MOST_UP), fade = Math.exp(-EASE * seconds);
    const ox = this.aside - toX, oy = this.up - toY, dx = (this.spinX + ox * EASE) * seconds, dy = (this.spinY + oy * EASE) * seconds;
    this.spinX = (this.spinX - dx * EASE) * fade; this.spinY = (this.spinY - dy * EASE) * fade; this.aside = toX + (ox + dx) * fade; this.up = toY + (oy + dy) * fade;
    this.onStick = !!(x || y) || Math.abs(this.aside) + Math.abs(this.up) > 0.01;
  }
}
