// SPDX-License-Identifier: GPL-3.0-or-later
/** The simulation's state as it lies in one block of memory: `State` in the game's `rust/web/src/lib.rs`, field for field. */
import { MOST, type Step } from '../life/moving.ts';

const HEAD = 80, MOVERS = 4 + MOST * 29;
export const STATE_BYTES = HEAD + 2 * MOVERS;

class Laid implements Step {
  readonly place: Float32Array; readonly heading: Float32Array; readonly speed: Float32Array; readonly steer: Float32Array;
  readonly id: Uint16Array; readonly kind: Uint8Array; readonly flags: Uint8Array; readonly paint: Uint8Array; private readonly size: Uint32Array;
  constructor(block: ArrayBuffer, at: number) {
    this.size = new Uint32Array(block, at, 1); at += 4;
    this.place = new Float32Array(block, at, MOST * 3); at += MOST * 12;
    this.heading = new Float32Array(block, at, MOST); at += MOST * 4;
    this.speed = new Float32Array(block, at, MOST); at += MOST * 4;
    this.steer = new Float32Array(block, at, MOST); at += MOST * 4;
    this.id = new Uint16Array(block, at, MOST); at += MOST * 2;
    this.kind = new Uint8Array(block, at, MOST); at += MOST;
    this.flags = new Uint8Array(block, at, MOST); at += MOST;
    this.paint = new Uint8Array(block, at, MOST);
  }
  get count(): number { return this.size[0]!; }
  set count(n: number) { this.size[0] = n; }
}

/** The weather as the simulation has it (`Weather` in `headless/weather.rs`); `src/world/weather.ts` says what each means. */
export interface Sky { /** -1 while the schedule moves it, else which the player chose. */ readonly chosen: number; readonly cloudsX: number; readonly cloudsZ: number; readonly coverage: number; readonly depth: number; readonly highX: number; readonly highZ: number; readonly ice: number; readonly clock: number; readonly windX: number; readonly windZ: number; readonly rain: number; /** The ground stays wet after a shower. */ readonly after: boolean }
class Told implements Sky {
  private readonly on: Int32Array; private readonly n: Float32Array;
  constructor(block: ArrayBuffer, at: number) { this.on = new Int32Array(block, at, 1); this.n = new Float32Array(block, at + 4, 12); }
  get chosen(): number { return this.on[0]!; }
  get cloudsX(): number { return this.n[0]!; } get cloudsZ(): number { return this.n[1]!; }
  get coverage(): number { return this.n[2]!; } get depth(): number { return this.n[3]!; }
  get highX(): number { return this.n[4]!; } get highZ(): number { return this.n[5]!; } get ice(): number { return this.n[6]!; }
  get clock(): number { return this.n[7]!; } get windX(): number { return this.n[8]!; } get windZ(): number { return this.n[9]!; }
  get rain(): number { return this.n[10]!; } get after(): boolean { return this.n[11]! > 0; }
}

export class State {
  readonly sky: Sky; readonly bytes: Uint8Array; readonly cars: Step; readonly people: Step; private readonly real: Float64Array; private readonly whole: Uint32Array;
  constructor(block = new ArrayBuffer(STATE_BYTES)) {
    this.bytes = new Uint8Array(block); this.real = new Float64Array(block, 0, 2); this.whole = new Uint32Array(block, 16, 3); this.sky = new Told(block, 28);
    this.cars = new Laid(block, HEAD); this.people = new Laid(block, HEAD + MOVERS);
  }
  /** Of the day, with its fraction. */ get minute(): number { return this.real[0]!; }
  get money(): number { return this.real[1]!; }
  get day(): number { return this.whole[0]!; }
  get residents(): number { return this.whole[1]!; }
  get buildings(): number { return this.whole[2]!; }
}
