// SPDX-License-Identifier: GPL-3.0-or-later
/** The way in and out of what the player goes by: to the driver's door, which opens for them, and into the seat, or out of it again. */
import { smoothstep, towards } from './sums.ts';

/** How one gets into a kind: the clip and its seconds, the door's hinge and the seat, right and back in the vehicle's frame, and where the clip begins from the seat. */
export interface Door { clip: string; takes: number; hinge?: readonly [number, number]; seat: readonly [number, number]; start: readonly [number, number] }
export const DOORS = {
  car: { clip: 'board_left', takes: 1.5, hinge: [-0.865, -0.918], seat: [-0.36, -0.02], start: [-0.8, 0.12] },
  lorry: { clip: 'climb_left', takes: 2.1, hinge: [-1.147, -3.5], seat: [-0.56, -2.74], start: [-1.15, 0] },
  van: { clip: 'van_left', takes: 1.6, hinge: [-1, -1.812], seat: [-0.43, -0.78], start: [-0.85, 0.1] },
  sweeper: { clip: 'sweeper_left', takes: 1.7, hinge: [-0.64, -1.27], seat: [0, -0.32], start: [-1.05, 0.1] },
  hearse: { clip: 'board_left', takes: 1.5, hinge: [-0.915, -1.455], seat: [-0.36, -0.52], start: [-0.8, 0.12] },
  helicopter: { clip: 'helicopter', takes: 1.7, seat: [0.38, -1.55], start: [0.87, 0.1] },
  /** Without a door that opens they fade by its left side. */ plain: { clip: '', takes: 0.35, seat: [0, 0], start: [0, 0] },
} as const satisfies Record<string, Door>;
const DOOR = 0.4, SETTLED = 0.14, SHUTS_FROM = 0.78, ROOM = 0.5, DOOR_ROOM = 1.1, BACK = 0.45, OPENS_AT = 1.8, THERE = 0.12, NEAR = 0.6, HELD_OFF = 0.2, LONGEST = 9;
/** Where a vehicle stands: its middle on the ground, and its heading. */
export interface Stood { x: number; y: number; z: number; heading: number; wide: number; long: number }

export class Seat {
  phase: 'away' | 'coming' | 'entering' | 'leaving' = 'away'; /** How far the door is open. */ open = 0;
  /** How far they are into the seat. */ share = 0;
  /** The figure on the way in: right, up and back in the vehicle's frame, and its turn from the vehicle's heading. */ readonly at = { x: 0, y: 0, z: 0, turn: 0 };
  /** The way to walk, at most 1 long. */ wayX = 0; wayZ = 0;
  door: Door = DOORS.plain; private on: Stood = { x: 0, y: 0, z: 0, heading: 0, wide: 1, long: 1 };
  private walked = 0; private nearest = Infinity; private held = 0; private points: (readonly [number, number])[] = []; private from = { x: 0, y: 0, z: 0, turn: 0 };

  get busy(): boolean { return this.phase !== 'away'; }
  /** Whether the seat holds the figure rather than their feet. */
  get holds(): boolean { return this.phase === 'entering' || this.phase === 'leaving'; }
  private get opens(): boolean { return this.door.clip !== ''; }
  private get start(): readonly [number, number] { const { door, on } = this; return this.opens ? [door.seat[0] + door.start[0], door.seat[1] + door.start[1]] : [-on.wide / 2 - ROOM, -0.1 * on.long]; }

  use(door: Door, on: Stood): void { this.door = door; this.on = on; }
  private world(u: number, v: number): [number, number] { const { x, z, heading } = this.on, c = Math.cos(heading), s = Math.sin(heading); return [x + u * c + v * s, z - u * s + v * c]; }
  private inside(x: number, z: number): [number, number] { const { on } = this, c = Math.cos(on.heading), s = Math.sin(on.heading), dx = x - on.x, dz = z - on.z; return [dx * c - dz * s, dx * s + dz * c]; }
  /** Beside the door, where they stand before they get in and once they are out. */
  beside(): [number, number] { return this.world(...this.start); }

  /** Someone at a place makes for the door. */
  come(x: number, z: number): void {
    this.phase = 'coming'; this.walked = this.held = 0; this.nearest = Infinity; const { on, start } = this, side = Math.sign(start[0]), [u, v] = this.inside(x, z), wide = on.wide / 2, end = (on.long / 2 + ROOM) * (v > start[1] ? 1 : -1), points = this.points = [] as (readonly [number, number])[];
    if (u * side < wide) { if (Math.abs(v) < Math.abs(end) - 0.2) points.push([-side * (wide + ROOM), end]); points.push([side * (wide + ROOM), end]); }
    if (this.opens) { if (v < start[1] + 0.2) points.push([side * (wide + DOOR_ROOM), start[1] + BACK]); points.push([start[0], start[1] + BACK]); }
    points.push(start);
  }
  /** They get out to stand at a place by the door. */
  leave(x: number, y: number, z: number): void { this.phase = 'leaving'; this.share = 1; const [u, v] = this.inside(x, z); this.from = { x: u, y: y - this.on.y, z: v, turn: 0 }; this.place(); }
  /** They sit there already. */
  sit(): void { this.share = 1; this.from = { x: this.start[0], y: 0, z: this.start[1], turn: 0 }; this.place(); }
  cancel(): void { this.phase = 'away'; }
  clear(): void { this.phase = 'away'; this.open = 0; }

  /** Moves the door, and who gets in or out, who stands at a place; whether they have just got in or out. */
  advance(seconds: number, x: number, y: number, z: number, heading: number): boolean {
    let wide = false, done = false;
    if (this.phase === 'coming') {
      this.lead(x, z); this.walked += seconds; const [bx, bz] = this.beside(), off = Math.hypot(bx - x, bz - z); wide = off < OPENS_AT;
      this.held = off < this.nearest - 0.005 ? 0 : this.held + seconds; this.nearest = Math.min(this.nearest, off);
      // The vehicle's side may hold them off a little.
      if (this.points.length === 1 && off < NEAR && this.held > HELD_OFF) this.points.length = 0;
      if ((!this.points.length && (!this.opens || this.open >= 0.9)) || this.walked > LONGEST) { this.phase = 'entering'; this.share = 0; const [u, v] = this.inside(x, z); this.from = { x: u, y: y - this.on.y, z: v, turn: heading - this.on.heading }; }
    } else if (this.phase === 'entering') { this.share = Math.min(this.share + seconds / this.door.takes, 1); wide = this.share < SHUTS_FROM; done = this.share >= 1; }
    else if (this.phase === 'leaving') { wide = true; if (this.open >= 0.8 || !this.opens) { this.share = Math.max(this.share - seconds / this.door.takes, 0); done = this.share <= 0; } }
    this.open = towards(this.open, wide && this.opens ? 1 : 0, seconds / DOOR); if (this.holds) this.place(); if (done) this.phase = 'away';
    return done;
  }
  private lead(x: number, z: number): void {
    this.wayX = this.wayZ = 0;
    while (this.points.length) {
      const [gx, gz] = this.world(...this.points[0]!), dx = gx - x, dz = gz - z, far = Math.hypot(dx, dz), last = this.points.length === 1;
      if (far > (last ? THERE : 0.35)) { const pace = last ? Math.min(Math.max(far / 0.5, 0.35), 1) : 1; this.wayX = dx / far * pace; this.wayZ = dz / far * pace; return; }
      this.points.shift();
    }
  }
  /** The clip begins at the start, so that is what goes over from where they stood. */
  private place(): void {
    const { at, from, door, share, start } = this; if (!this.opens) { at.x = from.x; at.y = from.y; at.z = from.z; at.turn = from.turn; return; }
    const settled = smoothstep(0, SETTLED, share); at.x = door.seat[0] + (from.x - start[0]) * (1 - settled); at.z = door.seat[1] + (from.z - start[1]) * (1 - settled);
    // From a pavement they go up less.
    at.y = from.y * (1 - smoothstep(0.3, 0.7, share)); at.turn = Math.atan2(Math.sin(from.turn), Math.cos(from.turn)) * (1 - settled);
  }
}
