// SPDX-License-Identifier: GPL-3.0-or-later
/** What a job draws in the city: the way on the road, the lit kerb to stop at, the people of the job and the full bins. */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { abs, attribute, clamp, cos, exp, float, fract, fwidth, max, mix, positionGeometry, sin, smoothstep, uniform, varying, vec2, vec3 } from 'three/tsl';
import type { Bay, Jobs, Person } from '../drive/jobs';
import { ROOM, type Way } from '../drive/way';
import type { Warm } from './buildings';
import { CrewView, stand } from './crew_view';
import type { Figure } from './figure';
import { daylight, hazed, lit, sunlight, time, type F, type V2, type V3 } from './light';
import { Rows } from './rows';
import { lifted, square, type Shades } from './shades';

const ACCENT = new THREE.Color(0x61cce0), YELLOW = new THREE.Color(0xffce05), ink = (c: THREE.Color) => vec3(c.r, c.g, c.b) as V3;
/** How bright paint of light is: as bright as the day, and still seen at night. */
const glows = (colour: V3): V3 => colour.mul(daylight.mul(0.75).add(0.10)) as V3;
/** The way: half its width, over the ground, how far apart its arrows are and how fast they run; metres of it that are drawn. */
const HALF = 0.85, OVER = 0.14, ARROW = 5, RUNS = 6, DRAWN = 180;
/** Half a lit kerb along and across; the checks of the finish line. */
const LONG = 6, WIDE = 1.5, CHECK = [0.5, 1.1] as const;
/** Beyond this nobody of a job is drawn, metres. */
const SEEN = 260, /** How far who is ill bends. */ ACHE = 0.4;
const flat = () => new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
export interface Heights { height(x: number, z: number, under: number): number }

/** The way with its arrows. */
class Ribbon {
  readonly mesh: THREE.Mesh; private round = -1; private readonly at: THREE.BufferAttribute; private readonly along: THREE.BufferAttribute; private readonly done = uniform(0); private readonly whole = uniform(0);
  constructor() {
    const g = new THREE.BufferGeometry(), index = new Uint32Array((ROOM - 1) * 6); for (let i = 0; i < ROOM - 1; i++) { const a = i * 2; index.set([a, a + 1, a + 3, a, a + 3, a + 2], i * 6); }
    this.at = new THREE.BufferAttribute(new Float32Array(ROOM * 6), 3); this.along = new THREE.BufferAttribute(new Float32Array(ROOM * 4), 2); g.setAttribute('position', this.at); g.setAttribute('along', this.along); g.setIndex(new THREE.BufferAttribute(index, 1));
    const m = flat(), own = varying(attribute<'vec2'>('along', 'vec2')) as unknown as V2, u = own.x, v = own.y; m.positionNode = lifted(positionGeometry as unknown as V3);
    // Arrows run ahead; where they are finer than the picture they are an even shade.
    const at = v.add(abs(u).mul(1.1)).sub(time.mul(RUNS)).div(ARROW), fine = max(fwidth(at).mul(ARROW), 0.001), aside = max(fwidth(u), 0.001), band = (x: F, half: number, soft: F): F => float(1).sub(smoothstep(soft.negate(), soft, abs(x).sub(half))) as F;
    const edge = band(u as F, 0.92, aside as F), arrow = mix(band(fract(at).sub(0.5).mul(ARROW) as F, 0.42, fine as F), float(0.3), smoothstep(0.8, 2.4, fine)).mul(edge), ahead = v.sub(this.done), left = this.whole.sub(v);
    m.colorNode = glows(ink(ACCENT)); m.opacityNode = arrow.mul(0.9).add(edge.mul(0.1)).mul(smoothstep(3, 9, ahead)).mul(float(1).sub(smoothstep(85, 170, ahead))).mul(smoothstep(2.5, 5, left));
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.visible = false;
  }
  show(way: Way): void {
    const { mesh, at, along } = this, { n } = way; mesh.visible = n > 1; if (n < 2) return;
    if (way.round !== this.round) {
      this.round = way.round; const p = way.points, a = at.array as Float32Array, b = along.array as Float32Array;
      for (let i = 0; i < n; i++) {
        const o = Math.max(i - 1, 0) * 3, e = Math.min(i + 1, n - 1) * 3, dx = p[e]! - p[o]!, dz = p[e + 2]! - p[o + 2]!, l = Math.hypot(dx, dz) || 1, x = -dz / l * HALF, z = dx / l * HALF, k = i * 6, c = i * 3;
        a[k] = p[c]! - x; a[k + 1] = a[k + 4] = p[c + 1]! + OVER; a[k + 2] = p[c + 2]! - z; a[k + 3] = p[c]! + x; a[k + 5] = p[c + 2]! + z; b[i * 4] = -1; b[i * 4 + 2] = 1; b[i * 4 + 1] = b[i * 4 + 3] = i * way.step;
      }
      for (const [t, wide] of [[at, 6], [along, 4]] as const) { t.clearUpdateRanges(); t.addUpdateRange(0, n * wide); t.needsUpdate = true; } this.whole.value = way.length;
    }
    this.done.value = way.done; const first = Math.max(Math.floor(way.done / way.step), 0), last = Math.min(Math.ceil((way.done + DRAWN) / way.step), n - 1); mesh.geometry.setDrawRange(first * 6, Math.max(last - first, 0) * 6);
  }
}

/** Kerbs that light up, one or many. */
class Bays {
  readonly mesh: THREE.Mesh; private readonly rows: Rows;
  constructor() {
    const m = flat(), place = attribute<'vec4'>('place', 'vec4'), way = attribute<'vec4'>('way', 'vec4'), corner = positionGeometry.xz.mul(vec2(WIDE + 0.5, LONG)), own = varying(corner) as unknown as V2, ends = varying(way.z);
    // Its right side is the kerb's, its front where one drives.
    m.positionNode = lifted(vec3(place.x.add(way.x.mul(corner.y)).sub(way.y.mul(corner.x)), place.y.add(place.w.mul(corner.y)).add(0.05), place.z.add(way.y.mul(corner.y)).add(way.x.mul(corner.x))) as V3);
    const from = float(WIDE).sub(own.x), ahead = own.y.add(LONG).div(2 * LONG), both = smoothstep(0, 0.3, ahead).mul(float(1).sub(smoothstep(0.7, 1, ahead))), line = exp(from.div(0.13).mul(from.div(0.13)).negate());
    const spill = exp(max(from, 0).div(-WIDE * 1.1)).mul(float(1).sub(smoothstep(WIDE * 1.4, WIDE * 2, from))).mul(smoothstep(-0.7, 0, from)), beat = cos(ahead.mul(1.5).sub(time.mul(0.55)).mul(Math.PI * 2)).mul(0.5).add(0.5), swell = beat.mul(beat).mul(beat);
    const glow = clamp(both.mul(line.mul(swell.mul(0.35).add(0.65)).add(spill.mul(swell.mul(0.40).add(0.55)))), 0, 0.95);
    // The chequered line of a finish; past a check's size it is grey.
    const at = vec2(own.x.add(WIDE).div(CHECK[0]), own.y.div(CHECK[1])), soft = max(fwidth(at), vec2(0.001)), wave = clamp(abs(fract(at.mul(0.5)).sub(0.5)).sub(0.25).mul(2).div(soft), -0.5, 0.5).mul(2), check = wave.x.mul(wave.y).mul(0.5).add(0.5), row = clamp(vec2(WIDE, 1.5 * CHECK[1]).sub(abs(own)).div(soft.mul(vec2(...CHECK))).add(0.5), 0, 1), on = row.x.mul(row.y).mul(0.92).mul(ends);
    const tint = mix(ink(YELLOW), ink(ACCENT), ends), white = vec3(0.9) as V3; m.colorNode = mix(glows(tint as V3), glows(mix(vec3(0.02), white, check) as V3), on); m.opacityNode = max(glow, on);
    this.mesh = new THREE.Mesh(square(), m); this.mesh.renderOrder = 4; this.rows = new Rows(this.mesh, ['place', 'way'], 20);
  }
  add(b: Bay, city: Heights): void {
    if (!b.on) return; const { rows } = this, i = rows.next(), a = rows.array, y = city.height(b.x, b.z, b.y + 1.5), up = city.height(b.x + b.dx * 5, b.z + b.dz * 5, y + 2), down = city.height(b.x - b.dx * 5, b.z - b.dz * 5, y + 2);
    a[i] = b.x; a[i + 1] = y; a[i + 2] = b.z; a[i + 3] = (up - down) / 10; a[i + 4] = b.dx; a[i + 5] = b.dz; a[i + 6] = b.finish ? 1 : 0; a[i + 7] = 0;
  }
  done(): void { this.rows.done(); }
}

/** Full bins by the way: the small ones, green or brown, and the large ones. */
export class Bins {
  readonly mesh: THREE.Mesh; private readonly rows: Rows;
  private constructor(geometry: THREE.InstancedBufferGeometry) {
    const m = new THREE.MeshBasicNodeMaterial(), place = attribute<'vec4'>('place', 'vec4'), look = attribute<'vec4'>('look', 'vec4'), c = cos(place.w), s = sin(place.w), hinge = attribute<'vec3'>('hinge', 'vec3'), about = (v: V3, angle: F): V3 => { const ca = cos(angle), sa = sin(angle); return vec3(v.x, v.y.mul(ca).sub(v.z.mul(sa)), v.y.mul(sa).add(v.z.mul(ca))) as V3; };
    // The lid falls open about its hinge, the whole bin is tipped about its foot and then turned.
    const lid = look.z.mul(hinge.z).negate() as F, axis = vec3(0, hinge.xy), turned = (v: V3): V3 => { const p = about(v, look.y as F); return vec3(p.x.mul(c).add(p.z.mul(s)), p.y, p.z.mul(c).sub(p.x.mul(s))) as V3; };
    const at = turned(about(positionGeometry.sub(axis) as unknown as V3, lid).add(axis) as V3).add(place.xyz) as V3; m.positionNode = at; const own = varying(attribute<'vec4'>('paint', 'vec4')), normal = varying(turned(about(attribute<'vec3'>('normal', 'vec3') as unknown as V3, lid))), brown = varying(look.x);
    const seen = varying(at) as unknown as V3; m.colorNode = hazed(lit(mix(own.xyz, vec3(0.155, 0.075, 0.035), brown.mul(own.w)) as V3, normal.normalize() as V3, sunlight(seen)), seen);
    this.mesh = new THREE.Mesh(geometry, m); this.rows = new Rows(this.mesh, ['place', 'look'], 160);
  }
  static small(): Promise<Bins> { return Bins.load('bin_240', [1, -0.374]); }
  static large(): Promise<Bins> { return Bins.load('bin_660', [1.105, -0.385]); }
  private static async load(name: string, axis: readonly [number, number]): Promise<Bins> {
    const { scene } = await new GLTFLoader().loadAsync(`/models/bins/${name}.glb`), at: number[] = [], normal: number[] = [], paint: number[] = [], hinge: number[] = [], v = new THREE.Vector3(); scene.updateMatrixWorld(true);
    scene.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return; const g = (o.geometry as THREE.BufferGeometry).toNonIndexed(), p = g.getAttribute('position'), n = g.getAttribute('normal'), { color } = o.material as THREE.MeshStandardMaterial, green = color.g > color.r * 1.2 ? 1 : 0; let lid = 0; for (let k: THREE.Object3D | null = o; k; k = k.parent) if (/_lid/.test(k.name)) lid = 1;
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); at.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).transformDirection(o.matrixWorld); normal.push(v.x, v.y, v.z); paint.push(color.r, color.g, color.b, green); hinge.push(...axis, lid); }
    });
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3)); g.setAttribute('paint', new THREE.Float32BufferAttribute(paint, 4)); g.setAttribute('hinge', new THREE.Float32BufferAttribute(hinge, 3)); return new Bins(g);
  }
  add(x: number, y: number, z: number, yaw: number, brown: boolean, tip = 0, lid = 0): void { const { rows } = this, i = rows.next(), a = rows.array; a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = yaw; a[i + 4] = brown ? 1 : 0; a[i + 5] = tip; a[i + 6] = lid; a[i + 7] = 0; }
  done(): void { this.rows.done(); }
}

/** A bin with its shade. */
export function putBin(small: Bins, large: Bins, shades: Shades, kind: number, x: number, y: number, z: number, yaw: number, tip: number, lid: number): void {
  const big = kind === 2; (big ? large : small).add(x, y, z, yaw, kind === 1, tip, lid); shades.add(x, y, z, yaw, big ? 1.26 : 0.58, big ? 1.12 : 1.02, big ? 0.77 : 0.72, 0, 1 - Math.min(Math.abs(tip), 1), -1, 1, 0.16);
}

export class JobMarks {
  readonly group = new THREE.Group(); private readonly ribbon = new Ribbon(); private readonly bays = new Bays(); private readonly mark: THREE.Mesh; private readonly figures: readonly Figure[]; private readonly small: Bins; private readonly large: Bins; private readonly shades: Shades; private seconds = 0; readonly crew: CrewView;
  private constructor(figures: readonly Figure[], small: Bins, large: Bins, shades: Shades, crew: CrewView) {
    this.crew = crew; this.figures = figures; this.small = small; this.large = large; this.shades = shades;
    const m = new THREE.MeshBasicNodeMaterial(); m.colorNode = glows(ink(YELLOW)).mul(1.3); this.mark = new THREE.Mesh(new THREE.OctahedronGeometry(1).scale(0.22, 0.31, 0.22), m); this.mark.visible = false;
    this.group.add(crew.group, this.ribbon.mesh, this.bays.mesh, this.mark, small.mesh, large.mesh);
  }
  /** A man and a woman of their own are `figures`. */
  static async load(figures: readonly Figure[], shades: Shades): Promise<JobMarks> { return new JobMarks(figures, await Bins.small(), await Bins.large(), shades, await CrewView.load(shades)); }
  async ready(warm: Warm): Promise<void> { await this.crew.ready(warm); for (const o of this.group.children.slice(1) as THREE.Mesh[]) { const { visible } = o, g = o.geometry instanceof THREE.InstancedBufferGeometry ? o.geometry : undefined; if (g) g.instanceCount = 1; o.visible = true; await warm.mesh(o); o.visible = visible; if (g) g.instanceCount = 0; } }

  /** Draws a job as it stands now. */
  show(seconds: number, jobs: Jobs, city: Heights, eye: { x: number; z: number }): void {
    this.seconds += seconds; const { small, large, bays, shades } = this; this.ribbon.show(jobs.way); bays.add(jobs.bay, city); for (const k of jobs.kerbs) bays.add(k, city); bays.done(); this.mark.visible = false;
    for (const f of jobs.full) for (const b of f.bins) if (b.kind < 3 && !jobs.helper.holds(b)) putBin(small, large, shades, b.kind, b.at[0], b.at[1], b.at[2], b.yaw, 0, 0);
    for (const of of [jobs.helper.held, jobs.helper.left]) for (const b of of) putBin(small, large, shades, b.kind, b.x, b.y, b.z, b.yaw, b.tip, b.lid);
    small.done(); large.done();
    for (let i = 0; i < jobs.people.length; i++) this.person(seconds, jobs.people[i]!, this.figures[i]!, eye);
    this.crew.show(seconds, jobs, (x, z) => Math.hypot(x - eye.x, z - eye.z) < SEEN);
  }
  hide(): void { this.group.visible = false; this.crew.hide(); for (const f of this.figures) f.object.visible = false; }
  private person(seconds: number, p: Person, figure: Figure, eye: { x: number; z: number }): void {
    if (p.ill) { p.held = 'ache'; p.grip = 1; p.bow = ACHE; } if (!stand(figure, p, seconds, Math.hypot(p.x - eye.x, p.z - eye.z) < SEEN, this.shades)) return; if (p.wave > 0) figure.signal(p.wave, this.seconds); figure.object.updateMatrixWorld(true);
    if (p.marked) { this.mark.visible = true; this.mark.position.set(p.x, p.y + 2.35 + 0.05 * Math.sin(this.seconds * 3), p.z); this.mark.rotation.y = this.seconds; }
  }
}
