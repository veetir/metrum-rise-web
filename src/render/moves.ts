// SPDX-License-Identifier: GPL-3.0-or-later
/** What the drawing itself keeps of each car and person between the steps it is handed: where they are in this frame, how far they went, and how far they have faded in or out. */
import { MOST, type Pair } from '../life/moving.ts';

/** Seconds to fade in or out. */
const FADE = 0.5;
const turned = (from: number, to: number, share: number): number => { let d = (to - from) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI; return from + d * share; };

export class Moves {
  /** The ids drawn now, `count` of them. All other lists go by id. */ readonly ids = new Uint16Array(MOST); count = 0;
  readonly kind = new Uint8Array(MOST); readonly flags = new Uint8Array(MOST); readonly paint = new Uint8Array(MOST); readonly at = new Float32Array(MOST * 3); readonly heading = new Float32Array(MOST); readonly steer = new Float32Array(MOST); readonly speed = new Float32Array(MOST);
  /** How far the nose points up. */ readonly pitch = new Float32Array(MOST); /** Metres gone since it came. */ readonly gone = new Float64Array(MOST); /** 0 unseen to 1. */ readonly there = new Float32Array(MOST);
  private readonly was = new Int16Array(MOST); private readonly is = new Uint8Array(MOST); private readonly has = new Uint8Array(MOST);

  /** Goes on to the place between two steps that this frame shows. `seconds`: real ones, for the fading. */
  step({ before, now }: Pair, share: number, seconds: number, phases?: Float32Array): void {
    const { at, was, is, has, ids } = this; was.fill(-1); is.fill(0);
    for (let i = 0; i < before.count; i++) was[before.id[i]!] = i;
    for (let i = 0; i < now.count; i++) {
      const id = now.id[i]!, w = was[id]!, k = id * 3; is[id] = 1;
      let x = now.place[i * 3]!, y = now.place[i * 3 + 1]!, z = now.place[i * 3 + 2]!, h = now.heading[i]!, s = now.steer[i]!;
      if (w >= 0) { const p = before.place, u = 1 - share; x = p[w * 3]! * u + x * share; y = p[w * 3 + 1]! * u + y * share; z = p[w * 3 + 2]! * u + z * share; h = turned(before.heading[w]!, h, share); if (!phases) s = before.steer[w]! * u + s * share; }
      if (phases) {
        const to = now.flags[i]!, from = w < 0 ? to : before.flags[w]!;
        phases[id] = ((from + ((to - from + 256) % 256) * share) % 256) / 256;
      }
      if (!has[id]) { has[id] = 1; ids[this.count++] = id; this.there[id] = 0; this.gone[id] = 0; this.pitch[id] = 0; } else {
        const dx = x - at[k]!, dz = z - at[k + 2]!, far = Math.hypot(dx, dz);
        if (far > 0.001 && far < 20) { const up = Math.atan((y - at[k + 1]!) / far), first = this.gone[id] === 0; this.gone[id]! += far; this.pitch[id]! += (Math.min(Math.max(up, -0.3), 0.3) - this.pitch[id]!) * (first ? 1 : Math.min(far / 1.5, 1)); }
      }
      at[k] = x; at[k + 1] = y; at[k + 2] = z; this.heading[id] = h; this.steer[id] = s; this.speed[id] = now.speed[i]!; this.kind[id] = now.kind[i]!; this.flags[id] = now.flags[i]!; this.paint[id] = now.paint[i]!;
    }
    for (let n = this.count - 1; n >= 0; n--) {
      const id = ids[n]!, t = this.there[id]! + (is[id] ? seconds : -seconds) / FADE; this.there[id] = Math.min(t, 1);
      if (t <= 0 && !is[id]) { has[id] = 0; ids[n] = ids[--this.count]!; }
    }
  }
}
