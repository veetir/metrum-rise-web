// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * A building site as the game shows one (docs/economy.md "Private construction"): which things stand, lie and
 * move on it when so much of the building is done. Where they are for a kind of building was worked out by the
 * game's own planner (tools/export_sites.py). All of it is in the frame of the lot, the street towards +z.
 */

/** The models by number, in the order of tools/export_sites.py. */
const NAMES = ['box', 'heap', 'digger', 'house', 'boom', 'stick', 'bucket', 'boom_ram_l_barrel', 'boom_ram_l_rod', 'boom_ram_r_barrel', 'boom_ram_r_rod', 'stick_ram_barrel', 'stick_ram_rod', 'bucket_ram_barrel', 'bucket_ram_rod', 'digger_low', 'house_low', 'boom_low', 'stick_low', 'bucket_low',
  'crane_base', 'crane_section', 'crane_top', 'crane_trolley', 'crane_rope', 'crane_hook', 'load', 'hut', 'hut_low', 'toilet', 'toilet_low', 'skip', 'skip_low', 'bricks', 'bricks_low', 'blocks', 'blocks_low', 'timber', 'timber_low', 'fence', 'fence_low', 'stair', 'mixer', 'rebar', 'lamp', 'barrow', 'hard_hat'] as const;
export type Shape = typeof NAMES[number] | 'net';
/** `net` is seen through; it is a box. */
export const SHAPES: readonly Shape[] = [...NAMES, 'net'];
export const S = Object.fromEntries(SHAPES.map((name, i) => [name, i])) as Record<Shape, number>;
/** The models that have a simpler shape for afar, which comes right after. */
const HAS_LOW = new Set(SHAPES.filter(name => SHAPES.includes(`${name}_low` as Shape)).map(name => S[name]).filter(s => SHAPES[s + 1]!.endsWith('_low')));
/** The jib's model is kept at half its size. */
const JIB = 2;

/** x, y, z, turn about the vertical, then the size along x, y and z and how far the end at +z is down. */
export const BOX = 8;
interface Thing { is: string; /** x, y, z, turn and size. */ at: number[]; /** Middle and half size of the ground it takes. */ room: number[] }
export interface Plan {
  top: number; timber: boolean; /** Of the building. */ middle: number[]; /** Middle and size. */ lot: number[];
  bars: number; /** How many boxes are slab and how many edge. */ floors: number[][]; lifts: { /** Posts, rails, decks, sheets. */ boxes: number[]; lane: number[] | null }[];
  things: Thing[]; /** Like a thing's `at`; the size is along the panel. */ fence: number[][]; /** Middle and half size. */ sides: number[][];
  /** From one end to the other. */ walk: number[] | null; gate: number[] | null; /** x, z and turn. */ helper: number[] | null;
  boxes: Float32Array; /** Where the boxes of each floor and lift start. */ floorAt: number[]; liftAt: number[];
}
/** One for each form its plot may take; many forms share one. */
export function plansOf(file: ArrayBuffer): readonly Plan[] {
  const wide = new Uint32Array(file, 0, 1)[0]!, { plots, forms, ...built } = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, wide))) as Plan & { plots: object[]; forms: number[] }, plan: Plan = built; plan.boxes = new Float32Array(file, 4 + wide);
  let at = plan.bars; const start = (n: number) => { const from = at; at += n; return from; }, sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  plan.floorAt = plan.floors.map(f => start(sum(f))); plan.liftAt = plan.lifts.map(l => start(sum(l.boxes)));
  if (at * BOX !== plan.boxes.length) throw new Error('A building site has other boxes than it says');
  const all = plots.map(plot => ({ ...plan, ...plot })); return forms.map(i => all[i]!);
}

type Tone = readonly [number, number, number];
const tone = (hex: number): Tone => [hex >> 16, hex >> 8 & 255, hex & 255].map(v => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as unknown as Tone;
export const SOIL = tone(0xa48b69);
const CONCRETE = tone(0xa6a49e), REBAR = tone(0x353437), WOOD = tone(0xc4a070), STEEL = tone(0x969a9e), DECK = tone(0x967c58), NET = tone(0x96ac9e), SHEET = tone(0xab906a), OWN: Tone = [1, 1, 1];
const NET_COVERS = 0.42, SHEET_COVERS = 0.25;

/** Takes what is drawn: its shape, place, turn, size, how far its end is down, its tone, and how much of what is behind it hides. */
export type Put = (shape: number, x: number, y: number, z: number, turn: number, wide: number, high: number, long: number, down: number, tone: Tone, covers: number) => void;
/** One that is being built: where its lot is, a number of its own, and how high the ground is at a place. */
export interface Place { x: number; y: number; z: number; yaw: number; key: number; ground(x: number, z: number): number }

/** Shares of the work: until the first the ground is made ready, then the walls go up until the second. */
const WALLS = 0.12, ROOF = 0.72;
/** How high the walls are when `p` of the work is done, metres. */
export const cutAt = (top: number, p: number): number => Math.min(Math.max((p - WALLS) / (ROOF - WALLS), 0), 1) * top;
export const hasWalls = (p: number): boolean => p > WALLS;
export const isRoofed = (p: number): boolean => p >= ROOF;
export function liftsAt(plan: Plan, p: number): number {
  if (p <= WALLS) return 0;
  const limit = Math.min(cutAt(plan.top, p) + 1.6, (plan.top + 2) * Math.min(Math.max((0.9 - p) / 0.1, 0), 1));
  return Math.min(plan.lifts.length, Math.max(Math.ceil((limit - 0.3) / 2), 0));
}

/** From when until when a thing is there; the second number is how far off it still is, 0 near, 1 or 2. */
const THERE: Record<string, readonly [Shape, number, number, number]> = {
  toilet: ['toilet', 0, 0.92, 1], lamp: ['lamp', 0, 0.92, 1], skip: ['skip', 0.10, 0.94, 1], rebar: ['rebar', 0, 0.45, 1], bricks: ['bricks', 0.08, 0.80, 1], blocks: ['blocks', 0.08, 0.80, 1], timber: ['timber', 0.08, 0.80, 1], mixer: ['mixer', 0.08, 0.80, 1],
};
const FENCED = 0.985, HUTS = 0.93, STACKED = 0.10, DIGS = 0.34, CRANE = [0.10, 0.86] as const;

let out: Put, ground: Place['ground'], lotX = 0, lotY = 0, lotZ = 0, lotYaw = 0, lotC = 1, lotS = 0;
const enter = (to: Put, { x, y, z, yaw, ground: g }: Place) => { out = to; ground = g; lotX = x; lotY = y; lotZ = z; lotYaw = yaw; lotC = Math.cos(yaw); lotS = Math.sin(yaw); };
/** How far the ground is over the lot's own height: only what is built on is level. */
const soil = (a: number, d: number): number => ground(lotX + a * lotC + d * lotS, lotZ - a * lotS + d * lotC) - lotY;
/** Puts what is somewhere on the lot where it is in the world. */
const put: Put = (shape, a, b, d, turn, wide, high, long, down, tone, covers) => { out(shape, lotX + a * lotC + d * lotS, lotY + b, lotZ - a * lotS + d * lotC, lotYaw + turn, wide, high, long, down, tone, covers); };

/** All that stands still. `tier`: 0 near, 1 past 120 m, 2 past 350 m. */
export function still(to: Put, plan: Plan | undefined, place: Place, p: number, tier: number): void {
  enter(to, place); const low = (shape: number) => (tier && HAS_LOW.has(shape) ? shape + 1 : shape);
  if (!plan) return;
  const { boxes: b, floors, floorAt, lifts, liftAt, timber, top } = plan;
  const boxes = (shape: number, from: number, n: number, paint: Tone, covers = 1, grown = 1) => { for (let k = from * BOX; k < (from + n) * BOX; k += BOX) put(shape, b[k]!, b[k + 1]! * grown, b[k + 2]!, b[k + 3]!, b[k + 4]!, b[k + 5]! * grown, b[k + 6]!, b[k + 7]!, paint, covers); };
  if (!hasWalls(p)) { boxes(S.box, floorAt[0]!, floors[0]![0]!, CONCRETE, 1, 1.5); if (!tier) boxes(S.box, 0, plan.bars, REBAR); } else {
    const cut = cutAt(top, p), pole = timber ? WOOD : STEEL;
    if (!isRoofed(p)) {
      const i = Math.floor(cut / 3), floor = floors[i];
      if (floor) {
        const [slab, band] = floor as [number, number], from = floorAt[i]!, y = i * 3, h = Math.max(cut - y, 0.01); boxes(S.box, from, slab, CONCRETE);
        for (let k = (from + slab) * BOX; k < (from + slab + band) * BOX; k += BOX) put(S.box, b[k]!, y + h / 2, b[k + 2]!, b[k + 3]!, b[k + 4]!, h, b[k + 6]!, 0, CONCRETE, 1);
      }
    }
    const shown = liftsAt(plan, p);
    for (let i = 0; i < shown; i++) {
      const [posts, rails, decks, sheets] = lifts[i]!.boxes as [number, number, number, number], from = liftAt[i]!;
      if (tier < 2) { boxes(S.box, from, posts, pole); boxes(S.box, from + posts + rails, decks, DECK); if (!tier) boxes(S.box, from + posts, rails, pole); }
      if (!timber && i * 2 < top * (0.82 - p) / 0.07) boxes(S.net, from + posts + rails + decks, sheets, NET, NET_COVERS); else if (tier === 2) boxes(S.net, from + posts + rails + decks, sheets, SHEET, SHEET_COVERS);
    }
  }
  const stand = (shape: number, [x, y, z, turn, size]: number[], up = 0) => { put(low(shape), x!, y! + up + soil(x!, z!), z!, turn!, size!, size!, size!, 0, OWN, 1); };
  if (p < FENCED && tier < 2) for (const [x, y, z, turn, long] of plan.fence) put(low(S.fence), x!, y! + soil(x!, z!), z!, turn!, long!, 1, 1, 0, OWN, 1);
  for (const { is, at, room } of plan.things) {
    if (is === 'crane') {
      if (p < CRANE[0] || p >= CRANE[1]) continue; const [x, , z, own] = at as [number, number, number, number], y = at[1]! + soil(x, z), base = Math.min(Math.min(room[2]!, room[3]!) * 2 / 5, 1);
      put(S.crane_base, x, y, z, own, base, 1, base, 0, OWN, 1); for (let i = 0; i < sectionsOf(top); i++) put(S.crane_section, x, y + FOOT + i * SECTION, z, own, 1, 1, 1, 0, OWN, 1); continue;
    }
    if (is === 'hut' || is === 'huts') { if (p < HUTS) { stand(S.hut, at); if (is === 'huts' && p > STACKED) { stand(S.hut, at, 2.82); stand(S.stair, at); } } continue; }
    if (is === 'digger' && p < 0.62 && tier < 2) {
      const size = 2.3 * (0.75 + Math.min(p, DIGS) * 0.75) * (p < 0.4 ? 1 : 1 - (p - 0.4) * 3) * at[4]!, c = Math.cos(at[3]!), s = Math.sin(at[3]!), dx = 5.1 * at[4]!, dz = 2.7 * at[4]!, x = at[0]! + dx * c + dz * s, z = at[2]! - dx * s + dz * c;
      put(S.heap, x, at[1]! + soil(x, z), z, at[3]!, size, size, size, 0, SOIL, 1); continue;
    }
    const there = THERE[is]; if (there && p >= there[1] && p < there[2] && tier <= there[3]) stand(S[there[0]], at);
  }
}

/** Share of the round, then degrees: the digger's house to its left, and boom, stick and bucket down from straight ahead of what carries each. */
const DIG = [[0, 0, -34, 62, 25], [0.16, 0, -14, 62, 10], [0.34, 0, -10, 104, 42], [0.46, 0, -40, 112, 74], [0.62, 62, -42, 92, 76], [0.72, 62, -42, 72, -5], [0.80, 62, -42, 72, -5], [1, 0, -34, 62, 25]] as const;
const RESTS = [0, -30, 100, 60] as const, DIG_S = 14, SWING_S = 46, SECTION = 3, FOOT = 1.2, PARTS = 13, LOW_PARTS = 5, DEGREE = Math.PI / 180;
const angles = [0, 0, 0, 0];
/** Side, height, ahead and how far down it looks, for each part, from where the house turns; the first is the tracks. */
const joints = new Float64Array(PARTS * 4);
const joint = (n: number, from: number, side: number, y: number, z: number, down: number) => { const f = from * 4, a = joints[f + 3]!, c = Math.cos(a), s = Math.sin(a), k = n * 4; joints[k] = joints[f]! + side; joints[k + 1] = joints[f + 1]! + y * c - z * s; joints[k + 2] = joints[f + 2]! + y * s + z * c; joints[k + 3] = a + down; };
/** A ram: its barrel on one part and its rod on another, each turned towards the other's pin. */
const ram = (n: number, a: number, ax: number, ay: number, az: number, b: number, bx: number, by: number, bz: number) => {
  joint(n, a, ax, ay, az, 0); joint(n + 1, b, bx, by, bz, 0); const k = n * 4, y = joints[k + 5]! - joints[k + 1]!, z = joints[k + 6]! - joints[k + 2]!;
  joints[k + 3] = Math.atan2(-y, z); joints[k + 7] = Math.atan2(y, -z);
};
/** The digger's parts at a time, or at rest. Joints and pins are those of the model. */
export const digger = { joints, turn: 0 };
export function dig(time: number | undefined): void {
  if (time === undefined) for (let k = 0; k < 4; k++) angles[k] = RESTS[k]!; else {
    const share = time / DIG_S % 1; let i = 1; while (i < DIG.length - 1 && share > DIG[i]![0]) i++;
    const a = DIG[i - 1]!, b = DIG[i]!; let q = Math.min(Math.max((share - a[0]) / (b[0] - a[0]), 0), 1); q = q * q * (3 - 2 * q);
    for (let k = 0; k < 4; k++) angles[k] = a[k + 1]! + (b[k + 1]! - a[k + 1]!) * q;
  }
  joints.fill(0); joints[5] = 0.92;
  joint(2, 1, -0.12, 0.66, 0.35, angles[1]! * DEGREE); joint(3, 2, 0, 0, 4.6, angles[2]! * DEGREE); joint(4, 3, 0, 0, 2.36, angles[3]! * DEGREE);
  ram(5, 1, 0.17, 0.30, 1.12, 2, 0.29, 0.72, 1.90); ram(7, 1, -0.41, 0.30, 1.12, 2, -0.29, 0.72, 1.90); ram(9, 2, 0, 1.17, 2, 3, 0, 0.26, -0.5); ram(11, 3, 0, 0.48, 0.54, 4, 0, 0.48, -0.03);
  digger.turn = angles[0]! * DEGREE;
}

/** How many pieces a mast has that stands clear of a roof so high. */
const sectionsOf = (top: number): number => Math.ceil((top + 4.5) / SECTION);
/** How the crane is turned, how far out the trolley is, how long the rope, and whether something hangs from it. */
export const crane = { foot: 0, turn: 0, far: 0, rope: 0, loaded: false };
/** The crane beside walls that are `cut` high, so long into its work. */
export function lift(time: number, top: number, cut: number, aim: number, mirrored: boolean): void {
  const q = time / SWING_S % 1, swing = (1 - Math.cos(q * 2 * Math.PI)) / 2, turn = swing * 1.5 - 1, foot = FOOT + sectionsOf(top) * SECTION;
  const lowered = Math.max(1 - Math.min(q, 1 - q) * 9, 1 - Math.abs(q - 0.5) * 9, 0), height = foot + 0.9, deepest = height - (q >= 0.2 && q < 0.8 ? cut + 3.4 : 3.4), hangs = q >= 0.25 && q <= 0.75 ? height - cut - 3.4 : height - 3.6;
  crane.foot = foot; crane.turn = aim + (mirrored ? -turn : turn); crane.far = 10 + swing * 9; crane.rope = Math.max(Math.min(6 + (hangs - 6) * lowered, deepest), 2.5); crane.loaded = q < 0.5;
}
/** Whether the crane is where it stays over night: on its way back with nothing on the hook. */
export const craneRests = (time: number): boolean => { const q = time / SWING_S % 1; return q >= 0.66 && q < 0.70; };

/** The digger and the crane, so many seconds into their work. */
export function machines(to: Put, plan: Plan, place: Place, p: number, tier: number, dug: number, swung: number): void {
  if (p >= CRANE[1]) return;
  enter(to, place);
  for (const { is, at } of plan.things) {
    const [x, , z, own, size] = at as [number, number, number, number, number], y = at[1]! + soil(x, z);
    if ((is === 'digger' || is === 'idle_digger') && p < DIGS) {
      // No two next to each other in step.
      dig(is === 'digger' ? dug + (place.key >>> 8 & 255) / 255 * DIG_S : undefined); const { joints: j, turn } = digger;
      for (let n = 0; n < (tier ? LOW_PARTS : PARTS); n++) {
        const k = n * 4, way = own + (n ? turn : 0), c = Math.cos(way), s = Math.sin(way), a = j[k]! * size, d = j[k + 2]! * size;
        put((tier ? S.digger_low : S.digger) + n, x + a * c + d * s, y + j[k + 1]! * size, z - a * s + d * c, way, size, size, size, j[k + 3]!, OWN, 1);
      }
    } else if (is === 'crane' && p >= CRANE[0]) {
      lift(swung, plan.top, cutAt(plan.top, p), Math.atan2(plan.middle[0]! - x, plan.middle[1]! - z), (place.key & 1) === 1); const { foot, turn, far, rope, loaded } = crane;
      
      const a = x + Math.sin(turn) * far, b = z + Math.cos(turn) * far, h = y + foot + 0.92;
      put(S.crane_top, x, y + foot, z, turn, JIB, JIB, JIB, 0, OWN, 1); put(S.crane_trolley, a, h, b, turn, 1, 1, 1, 0, OWN, 1); put(S.crane_rope, a, h - 0.12, b, turn, 1, rope, 1, 0, OWN, 1); put(S.crane_hook, a, h - 0.12 - rope, b, turn, 1, 1, 1, 0, OWN, 1);
      if (loaded) put(S.load, a, h - 3.62 - rope, b, turn, 1, 1, 1, 0, OWN, 1);
    }
  }
}

/** Where the digger's body is and how it is turned, for its shadow. */
export function body(plan: Plan, place: Place, p: number, dug: number): readonly [number, number, number, number, number] | undefined {
  const it = p < DIGS ? plan.things.find(t => t.is === 'digger' || t.is === 'idle_digger') : undefined; if (!it) return undefined;
  const [x, y, z, own, size] = it.at as [number, number, number, number, number], c = Math.cos(place.yaw), s = Math.sin(place.yaw);
  dig(it.is === 'digger' ? dug + (place.key >>> 8 & 255) / 255 * DIG_S : undefined); const wx = place.x + x * c + z * s, wz = place.z - x * s + z * c; return [wx, place.ground(wx, wz) + y, wz, place.yaw + own + digger.turn, size];
}

/** Paces of the one with the barrow and of the one on the scaffold, metres a second; how long the barrow is filled, and how long a turn takes. */
const PUSHES = 0.9, WALKS = 0.7, FILLS = 4, TURNS = 0.9;
/** From who pushes to the middle of the barrow, and the room behind and before the two. */
const AHEAD = 1.34, BEHIND = 0.45, BEFORE = 2.2;
/** Takes a worker: a number on this site, place, turn, metres walked, pace. */
export type Hire = (n: number, x: number, y: number, z: number, turn: number, gone: number, pace: number) => void;
/** Those at work `time` seconds into the day: one pushes a barrow, one walks the scaffold, one is by the digger, and one at the gate, by night too. */
export function crew(to: Put, hire: Hire, plan: Plan, place: Place, p: number, night: boolean, time: number): void {
  if (p < 0.02 || p >= 0.95) return;
  enter(to, place); const who = (n: number, x: number, y: number, z: number, turn: number, gone: number, pace: number) => { hire(n, lotX + x * lotC + z * lotS, lotY + y + (n < 3 ? soil(x, z) : 0), lotZ - x * lotS + z * lotC, lotYaw + turn, gone, pace); }, begun = time + (place.key % 97) / 97 * 40;
  if (plan.gate) who(0, plan.gate[0]!, 0.05, plan.gate[1]!, 0.4, 0, 0);
  if (night) return;
  if (plan.helper && p < DIGS) who(1, plan.helper[0]!, 0.05, plan.helper[1]!, plan.helper[2]!, 0, 0);
  if (plan.walk) {
    // Pushes it there and pulls it back the same way: there is no room to turn it round.
    const [x0, z0, x1, z1] = plan.walk as [number, number, number, number], far = Math.hypot(x1 - x0, z1 - z0), dx = (x1 - x0) / far, dz = (z1 - z0) / far, long = far - BEHIND - BEFORE, goes = long / PUSHES;
    let t = begun % (2 * (goes + FILLS)); const back = t > goes + FILLS; if (back) t -= goes + FILLS;
    const moves = t < goes, done = Math.min(t / goes, 1) * long, at = BEHIND + (back ? long - done : done), turn = Math.atan2(dx, dz), x = x0 + dx * at, z = z0 + dz * at;
    if (long > 0) { who(2, x, 0.05, z, turn, back ? long - done : done, moves ? PUSHES : 0); put(S.barrow, x + dx * AHEAD, 0.05 + soil(x + dx * AHEAD, z + dz * AHEAD), z + dz * AHEAD, turn, 1, 1, 1, 0, OWN, 1); }
  }
  // On the deck under the top one, whose posts and rails are round them.
  const level = liftsAt(plan, p) - 2, lane = level >= 0 ? plan.lifts[level]!.lane : null;
  if (lane) {
    const [x0, z0, x1, z1] = lane as [number, number, number, number], long = Math.hypot(x1 - x0, z1 - z0), goes = long / WALKS;
    let t = begun % (2 * (goes + TURNS)); const back = t > goes + TURNS; if (back) t -= goes + TURNS;
    const share = Math.min(t / goes, 1), q = Math.min(Math.max((t - goes) / TURNS, 0), 1), at = back ? 1 - share : share;
    who(3, x0 + (x1 - x0) * at, (level + 1) * 2, z0 + (z1 - z0) * at, Math.atan2(x1 - x0, z1 - z0) + (back ? Math.PI : 0) + q * q * (3 - 2 * q) * Math.PI, share * long, t < goes ? WALKS : 0);
  }
}

/** Middle and half size of all on the ground that nobody gets through. */
export function solids(plan: Plan, p: number): number[][] {
  const { boxes: b, floorAt, floors } = plan, found: number[][] = [], inside = 0.15;
  for (let k = floorAt[0]! * BOX; k < (floorAt[0]! + floors[0]![0]!) * BOX; k += BOX) { const along = Math.abs(Math.sin(b[k + 3]!)) > 0.5; found.push([b[k]!, b[k + 2]!, b[k + (along ? 6 : 4)]! / 2, b[k + (along ? 4 : 6)]! / 2]); }
  if (p < FENCED) found.push(...plan.sides);
  for (const { is, at, room } of plan.things) {
    if (is === 'digger' || is === 'idle_digger') { if (p < DIGS) found.push([at[0]!, at[2]!, 1.4 * at[4]!, 1.4 * at[4]!]); continue; }
    const [from, to] = is === 'crane' ? CRANE : is === 'hut' || is === 'huts' ? [0, HUTS] : is === 'rebar' || !THERE[is] ? [1, 1] : [THERE[is][1], THERE[is][2]];
    if (p >= from && p < to) found.push([room[0]!, room[1]!, room[2]! - inside, room[3]! - inside]);
  }
  return found;
}
/** The vehicles there: x, y, z and turn on the lot, whether it is the van, and its number. */
export const vehicles = (plan: Plan, p: number, night: boolean): { at: number[]; van: boolean; n: number }[] => plan.things.filter(({ is }) => (is === 'van' ? p >= 0.03 && p < 0.955 : is === 'car' && !night && p >= 0.03 && p < HUTS)).map(({ is, at }, n) => ({ at, van: is === 'van', n }));
