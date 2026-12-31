// SPDX-License-Identifier: GPL-3.0-or-later
/** Zoned land in the simulation's city, as the game draws it: the free plots filled and framed, a band along the kerbs, and the stretch in hand. */
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, distance, max, mix, normalize, positionLocal, uniform, varying, vec3 } from 'three/tsl';
import type { P2 } from '../roads/path.ts';
import type { World } from '../world/world';
import { INK } from '../zoning/uses.ts';
import { between, plotsOf, type Chunked } from '../sim/plots.ts';
import { light, type F, type V3 } from './light';

type Ink = readonly [number, number, number];
const WHITE: Ink = [1, 1, 1], BLACK: Ink = [0.006, 0.006, 0.006], ink = (hex: string): Ink => new THREE.Color(hex).toArray() as unknown as Ink;
/** Colours by the game's number of a land use; 0 is what erasing leaves. */
const INKS: Readonly<Record<number, Ink>> = { 0: ink('#e2574c'), 1: ink(INK.home_low), 2: ink(INK.home_medium), 3: ink(INK.home_high), 4: ink(INK.shop_low), 5: ink(INK.shop_medium), 6: ink('#1c48a8'), 7: ink(INK.industrial), 10: ink(INK.keep_empty) };
const inkOf = (use: number): Ink => INKS[use] ?? WHITE, paler = ([r, g, b]: Ink, by: number): Ink => [r + (1 - r) * by, g + (1 - g) * by, b + (1 - b) * by];

/** What a line looks like: its colour, how strong it is at each distance from the line, in metres and at least in pixels, and its dashes in metres. */
interface Look { ink?: Ink; lanes: readonly (readonly [metres: number, pixels: number, strength: number])[]; dash?: readonly [on: number, off: number] }
const LOOK = { free: 0, unzoned: 1, built: 2, stretch: 3, hover: 4, kerb: 4, keep: 14, snap: 15, short: 16, preview: 17 } as const;
const frame = (strength: number): Look => ({ ink: WHITE, lanes: [[0, 0, strength], [0.35, 1.2, strength], [0.6, 2, 0]] });
const halo = (core: number, glow: number, wide: number): Look => ({ lanes: [[0, 0, core], [0.5, 1.5, core], [0.7, 2.2, glow], [wide, 6, 0]] });
const KERB: Look = { lanes: [[0, 0, 0.55], [1.4, 2.2, 0.55], [2, 3, 0]] };
const LOOKS: Readonly<Record<number, Look>> = {
  [LOOK.free]: frame(0.6), [LOOK.unzoned]: { ink: WHITE, lanes: [[0, 0, 0.35], [0.2, 1.2, 0.2]] }, [LOOK.built]: { ink: BLACK, lanes: [[0, 0, 0.35], [0.2, 1.3, 0.2]] }, [LOOK.stretch]: halo(1, 0.5, 3.5), [LOOK.hover]: halo(0.6, 0.35, 3),
  [LOOK.keep]: { ...KERB, dash: [6, 3] }, [LOOK.snap]: { ink: WHITE, lanes: [[0, 0, 1], [0.4, 3, 1], [0.6, 4, 0]] }, [LOOK.short]: { ...halo(0.8, 0.5, 2), dash: [6, 4] }, [LOOK.preview]: frame(0.3),
};
const FILL = 0.3, LIFT = 0.15, CELL = 6, STRIDE = 11;

/** Which chunk of the land: its two numbers. */
const nameOf = (x: number, z: number) => `${x},${z}`;
/** Collects corners: place, the way out from a line with its metres and pixels, colour and strength. */
class Sheet {
  readonly corners: number[] = []; readonly index: number[] = [];
  private readonly world: World;
  constructor(world: World) { this.world = world; }
  private corner(x: number, z: number, dx: number, dz: number, metres: number, pixels: number, [r, g, b]: Ink, strength: number): number {
    this.corners.push(x, Math.max(this.world.ground(x, z), this.world.level(x, z)) + LIFT, z, dx, dz, metres, pixels, r, g, b, strength); return this.corners.length / STRIDE - 1;
  }
  /** A line with its band on the left of the way it runs. */
  line(points: readonly P2[], closed: boolean, { ink: own, lanes, dash }: Look, colour: Ink): void {
    if (dash) {
      let long = 0; for (let i = 1; i < points.length; i++) long += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
      for (let s = 0; s < long; s += dash[0] + dash[1]) this.line(between(points, s, Math.min(s + dash[0], long)), false, { ...(own ? { ink: own } : {}), lanes }, colour);
      return;
    }
    const fine: P2[] = [];
    for (let i = 0; i < points.length - (closed ? 0 : 1); i++) { const a = points[i]!, b = points[(i + 1) % points.length]!, n = Math.max(Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / CELL), 1); for (let k = 0; k < n; k++) fine.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
    if (closed) fine.push(points[0]!); else if (points.length) fine.push(points.at(-1)!);
    const last = fine.length - 1; if (last < 1) return;
    const side = (i: number): P2 => { const a = fine[i]!, b = fine[i + 1]!, long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / long, -(b[0] - a[0]) / long]; };
    let row = 0;
    for (let i = 0; i <= last; i++) {
      const before = i ? side(i - 1) : closed ? side(last - 1) : side(0), after = i < last ? side(i) : closed ? side(0) : side(last - 1), x = before[0] + after[0], z = before[1] + after[1], square = Math.max(x * x + z * z, 0.5), dx = 2 * x / square, dz = 2 * z / square;
      const first = this.corners.length / STRIDE; for (const [metres, pixels, strength] of lanes) this.corner(fine[i]![0], fine[i]![1], dx, dz, metres, pixels, own ?? colour, strength);
      if (i) for (let k = 0; k < lanes.length - 1; k++) this.index.push(row + k, row + k + 1, first + k, row + k + 1, first + k + 1, first + k);
      row = first;
    }
  }
  /** An area, cut so that it lies on the ground. */
  area(points: readonly P2[], colour: Ink, strength: number): void {
    const made = new Map<string, number>(), at = ([x, z]: P2) => { const key = `${x},${z}`; let k = made.get(key); if (k === undefined) made.set(key, k = this.corner(x, z, 0, 0, 0, 0, colour, strength)); return k; };
    const cut = (a: P2, b: P2, c: P2): void => {
      const ab = Math.hypot(a[0] - b[0], a[1] - b[1]), bc = Math.hypot(b[0] - c[0], b[1] - c[1]), ca = Math.hypot(c[0] - a[0], c[1] - a[1]), long = Math.max(ab, bc, ca);
      if (long <= CELL * 1.5) { this.index.push(at(a), at(b), at(c)); return; }
      const [p, q, r] = long === ab ? [a, b, c] : long === bc ? [b, c, a] : [c, a, b], m: P2 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; cut(p, m, r); cut(m, q, r);
    };
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(points.map(([x, z]) => new THREE.Vector2(x, z)), [])) cut(points[a!]!, points[b!]!, points[c!]!);
  }
}

interface Chunk { words: Uint32Array; mesh?: THREE.Mesh | undefined }
const same = (a: Uint32Array, b: Uint32Array | undefined): boolean => !!b && a.length === b.length && a.every((w, i) => w === b[i]);

export class Zoned {
  readonly group = new THREE.Group();
  private readonly standing = new Map<string, Chunk>(); /** Shown in place of the standing ones. */ private readonly tried = new Map<string, Chunk>();
  private readonly hand: THREE.Mesh; private readonly material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }); private readonly world: World; private readonly day = uniform(1);
  constructor(world: World) {
    this.world = world; this.group.visible = false;
    const m = this.material, out = attribute<'vec4'>('out', 'vec4'), far = distance(cameraPosition, positionLocal), wide = max(out.z, out.w.mul(far).mul(PIXEL)) as F, place = positionLocal.add(vec3(out.x.mul(wide), 0, out.y.mul(wide))) as V3, tint = varying(attribute<'vec4'>('ink', 'vec4'));
    // Nearer to the eye than it is, it stays clear of the ground and what grows there, and a hill still hides it.
    m.positionNode = place.add(normalize(cameraPosition.sub(place)).mul(far.mul(0.004).add(0.35)));
    m.colorNode = tint.rgb; m.opacityNode = tint.a.mul(mix(0.4, 1, this.day)); this.hand = this.mesh(9); this.group.add(this.hand);
  }
  private mesh(order: number): THREE.Mesh { const mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material); mesh.renderOrder = order; mesh.visible = false; mesh.frustumCulled = false; return mesh; }
  private fill(mesh: THREE.Mesh, { corners, index }: Sheet): void {
    mesh.geometry.dispose(); const g = mesh.geometry = new THREE.BufferGeometry(); mesh.visible = index.length > 0; if (!mesh.visible) return;
    const all = new THREE.InterleavedBuffer(new Float32Array(corners), STRIDE);
    for (const [name, size, at] of [['position', 3, 0], ['out', 4, 3], ['ink', 4, 7]] as const) g.setAttribute(name, new THREE.InterleavedBufferAttribute(all, size, at));
    g.setIndex(index); g.computeBoundingSphere(); mesh.frustumCulled = true;
  }
  private draw(words: Uint32Array): THREE.Mesh {
    const sheet = new Sheet(this.world), { parcels, lines } = plotsOf(words), mesh = this.mesh(8);
    for (const { look, use, points } of parcels) { if (use && (look === LOOK.free || look === LOOK.preview)) sheet.area(points, inkOf(use), look === LOOK.free ? FILL : FILL / 2); sheet.line(points, true, LOOKS[look]!, WHITE); }
    for (const { look, points } of lines) sheet.line(points, false, LOOKS[look] ?? KERB, inkOf(look - LOOK.kerb));
    this.fill(mesh, sheet); this.group.add(mesh); return mesh;
  }
  private drop(chunk: Chunk | undefined): void { if (chunk?.mesh) { chunk.mesh.geometry.dispose(); this.group.remove(chunk.mesh); chunk.mesh = undefined; } }

  /** Takes a chunk as the city has it. */
  put(x: number, z: number, words: Uint32Array): void {
    const name = nameOf(x, z), had = this.standing.get(name); if (had && same(words, had.words)) return;
    this.drop(had); if (words.length) this.standing.set(name, { words: words.slice() }); else this.standing.delete(name);
  }
  /** Shows these chunks in place of the city's own, or none. */
  attempt(chunks: readonly Chunked[] | null): void {
    const next = new Map((chunks ?? []).map(([x, z, words]) => [nameOf(x, z), Uint32Array.from(words)]));
    for (const [name, chunk] of this.tried) if (!same(chunk.words, next.get(name))) { this.drop(chunk); this.tried.delete(name); }
    for (const [name, words] of next) if (!this.tried.has(name)) this.tried.set(name, { words });
  }
  /** The stretch in hand: looks and points, in the colour of a land use. */
  hold(lines: readonly (readonly [number, readonly P2[]])[], use: number): void {
    const sheet = new Sheet(this.world); for (const [look, points] of lines) sheet.line(points, false, LOOKS[look] ?? KERB, paler(inkOf(use), 0.3)); this.fill(this.hand, sheet);
  }
  show(on: boolean): void { this.group.visible = on; }

  /** Once a frame: draws what changed, the city's own chunks one at a time from the nearest on. */
  step(x: number, z: number): void {
    if (!this.group.visible) return;
    this.day.value = Math.min(Math.max((light.height + 3) / 18, 0), 1);
    for (const chunk of this.tried.values()) chunk.mesh ??= this.draw(chunk.words);
    let next: Chunk | undefined, best = Infinity;
    for (const [name, chunk] of this.standing) {
      const own = this.tried.get(name); if (chunk.mesh) { chunk.mesh.visible = !own; continue; } if (own) continue;
      const [i, j] = name.split(',').map(Number) as [number, number], off = Math.hypot((i + 0.5) * SIDE - x, (j + 0.5) * SIDE - z); if (off < best) { best = off; next = chunk; }
    }
    if (next) next.mesh = this.draw(next.words);
  }
}
/** Metres of a chunk's side; what a pixel is wide a metre away. */
const SIDE = 512, PIXEL = (2 * Math.tan(37.5 * Math.PI / 180)) / 1084;
