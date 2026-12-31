// SPDX-License-Identifier: GPL-3.0-or-later
/** Leaves and grit near the eye, one mesh a square of ground. Where they lie is worked out once a square; how passers stir them and how a sweeper takes them follows from the clock and the swept ground, on the graphics card. */
import { toLocal, type Building } from '../buildings/site.ts';
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cross, dFdx, dFdy, dot, float, mix, normalize, positionGeometry, positionWorld, sign, varying, wgslFn } from 'three/tsl';
import { trianglesIn } from '../drive/town.ts';
import type { SimCity } from '../play/simcity.ts';
import { squareAt } from '../world/plants.ts';
import { begin, lay, LEAVES_TO, MOST, PIECE, SIDE, sow, STONES_TO } from '../world/litter.ts';
import type { World } from '../world/world.ts';
import { hazed, lit, sunlight, time, wetted, type F, type V3 } from './light';
import { shared } from './shared.ts';
import { sweptSince } from './traces';

/** Squares a side that are held at once. */
const ACROSS = 8;
/** The air behind who passes (street_sweeper.gd): how far it lags, the pace that stirs most, how long it takes to calm, its reach at a walk and what a fast pace adds, metres, and a pace that is a jump. */
const LAG = 0.12, FULL = 6, CALMS = 0.7, REACH = [1.5, 2.2] as const, JUMP = 60;
/** The sweeper's suction mouth behind its middle, and over the ground. */
const MOUTH = [0.474, 0.12] as const;
/** A leaf of 1 m, curled, its stalk to the back (street_litter.gd); a stone is the same made small and thick. */
const LEAF = [0, 0, 0, 0, 0.10, 0.62, 0.30, 0.16, 0.26, 0.42, 0.24, -0.02, 0.24, 0.12, -0.34, 0, 0.22, -0.62, -0.24, 0.09, -0.34, -0.42, 0.20, -0.02, -0.30, 0.20, 0.26], FAN = Array.from({ length: 8 }, (_, i) => [0, i + 1, (i + 1) % 8 + 1]).flat();

/** Three random numbers of a piece. */
const DICE = 'let dice = fract(vec3f(turn.y * 7.13, turn.y * 31.7, turn.y * 131.3));';
const placed = wgslFn(/* wgsl */`
fn litterAt(p: vec3f, spot: vec4f, turn: vec4f, since: f32, now: f32, mouth: vec3f, stir: vec4f, eye: vec3f) -> vec3f {
  ${DICE}
  let size = abs(spot.w); let leaf = step(0.0, spot.w); let life = mix(0.45, 0.95, dice.x); let far = distance(eye, spot.xyz);
  if (since >= life || far > turn.w) { return spot.xyz; }
  var v = p * vec3f(1.0, mix(2.4, 1.0, leaf), 1.0) * size * min((turn.w - far) / turn.w * 6.0, 1.0);
  let c = cos(turn.xyz); let s = sin(turn.xyz);
  v = vec3f(c.z * v.x - s.z * v.y, s.z * v.x + c.z * v.y, v.z);
  v = vec3f(v.x, c.x * v.y - s.x * v.z, s.x * v.y + c.x * v.z);
  v = vec3f(c.y * v.x + s.y * v.z, v.y, c.y * v.z - s.y * v.x);
  let off = spot.xz - stir.xy; let force = stir.w * leaf * (1.0 - smoothstep(0.25, 1.0, length(off) / max(stir.z, 0.01))) * mix(0.35, 1.0, dice.x);
  if (force > 0.0) {
    // It lifts at one edge, shivers and slides a hand's width.
    let beat = now * mix(7.0, 12.0, dice.y) + dice.z * 6.283; let way = off / max(length(off), 0.05); let slide = (way * 0.22 + vec2f(-way.y, way.x) * 0.09 * sin(beat * 0.6)) * force;
    v = litterTurned(v, normalize(vec3f(-way.y, 0.3 * (dice.z - 0.5), way.x)), -force * (0.42 + 0.3 * sin(beat))) + vec3f(slide.x, force * (0.05 + 0.035 * sin(beat + 1.0)), slide.y);
  }
  if (since < 0.0) { return spot.xyz + v; }
  // Thrown sideways first, round with the brush, then drawn in.
  let age = since / life; let ease = age * age * (3.0 - 2.0 * age); let to = mouth - spot.xyz; let hop = 4.0 * age * (1.0 - age) * mix(0.10, 0.42, dice.y * dice.y) * mix(0.6, 1.0, leaf);
  let beside = vec2f(-to.z, to.x) * (dice.z - 0.5) * 0.7 * age * (1.0 - age);
  return spot.xyz + litterTurned(v, normalize(dice - 0.49), age * mix(6.0, 17.0, dice.z)) * (1.0 - 0.6 * ease) + vec3f(to.x * ease + beside.x, to.y * ease * ease + hop, to.z * ease + beside.y);
}
fn litterTurned(v: vec3f, axis: vec3f, angle: f32) -> vec3f { let c = cos(angle); return v * c + cross(axis, v) * sin(angle) + axis * dot(axis, v) * (1.0 - c); }`);
const toned = wgslFn(/* wgsl */`
fn litterTone(leaf: f32, turn: vec4f) -> vec3f {
  ${DICE}
  if (leaf < 0.0) { return vec3f(0.30, 0.27, 0.24) * mix(0.5, 1.4, dice.x); }
  var tones = array<vec3f, 6>(vec3f(0.36, 0.20, 0.035), vec3f(0.42, 0.27, 0.05), vec3f(0.20, 0.10, 0.03), vec3f(0.13, 0.075, 0.035), vec3f(0.30, 0.09, 0.025), vec3f(0.23, 0.17, 0.06));
  return tones[u32(dice.y * 5.999)] * mix(0.7, 1.25, dice.z);
}`);

interface Patch { mesh: THREE.Mesh; geometry: THREE.InstancedBufferGeometry; rows: THREE.InstancedInterleavedBuffer; /** The square it holds, by its number along x and z. */ i: number; j: number; stale: boolean; leaves: number; all: number }

export class Litter {
  readonly group = new THREE.Group(); private readonly patches: Patch[] = []; private readonly city: SimCity; private readonly world: World;
  private readonly mouth = shared(new THREE.Vector3()); private readonly stir = shared(new THREE.Vector4()); private wasX = NaN; private wasZ = NaN;
  private readonly open = (x: number, y: number, z: number): boolean => { if (this.world.ground(x, z) >= y + 1) return false; for (const b of this.washes) { const [u, v] = toLocal(b, x, z); if (Math.abs(u - 4) < 2.7 && v < -2 && v > -12.8) return false; } return true; };
  /** Car washes: their halls are open to the street, but nothing blows in. */ private washes: readonly Building[] = [];

  constructor(city: SimCity, world: World) {
    this.city = city; this.world = world; const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }), spot = attribute<'vec4'>('spot', 'vec4'), turn = attribute<'vec4'>('turn', 'vec4'), position = new THREE.Float32BufferAttribute(LEAF, 3);
    const at = placed({ p: positionGeometry, spot, turn, since: sweptSince(spot.xz), now: time, mouth: this.mouth, stir: this.stir, eye: cameraPosition }) as unknown as V3;
    // Towards the eye, which moves nothing in the picture: the paving never covers it from afar.
    m.positionNode = mix(cameraPosition, at, 0.9985); m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -6;
    const face = normalize(cross(dFdx(positionWorld), dFdy(positionWorld))), normal = face.mul(sign(dot(face, cameraPosition.sub(positionWorld)))) as V3;
    m.colorNode = hazed(lit(wetted(varying(toned({ leaf: spot.w, turn }) as unknown as V3) as unknown as V3, float(1) as F, 0.6), normal, sunlight()));
    for (let k = 0; k < ACROSS * ACROSS; k++) {
      const geometry = new THREE.InstancedBufferGeometry(), rows = new THREE.InstancedInterleavedBuffer(new Float32Array(MOST * PIECE), PIECE); geometry.setAttribute('position', position); geometry.setIndex(FAN);
      geometry.setAttribute('spot', new THREE.InterleavedBufferAttribute(rows, 4, 0)); geometry.setAttribute('turn', new THREE.InterleavedBufferAttribute(rows, 4, 4)); geometry.instanceCount = 0; geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), SIDE * 0.75 + 4);
      const mesh = new THREE.Mesh(geometry, m); mesh.visible = false; mesh.renderOrder = 0.6; mesh.matrixAutoUpdate = false; this.group.add(mesh); this.patches.push({ mesh, geometry, rows, i: NaN, j: NaN, stale: true, leaves: 0, all: 0 });
    }
  }
  /** The ground has changed here. */
  change(area: readonly [number, number, number, number]): void { for (const p of this.patches) if (area[0] < (p.i + 1) * SIDE + 1 && area[2] > p.i * SIDE - 1 && area[1] < (p.j + 1) * SIDE + 1 && area[3] > p.j * SIDE - 1) p.stale = true; }

  /** `passer`: who drives or walks there, if anybody. Works out one square a call, the nearest first, or `all`. */
  follow(seconds: number, eye: THREE.Vector3, passer?: { x: number; y: number; z: number }, heading = 0, all = false): void {
    this.pass(seconds, passer); if (passer) this.mouth.value.set(passer.x + Math.sin(heading) * MOUTH[0], passer.y + MOUTH[1], passer.z + Math.cos(heading) * MOUTH[0]);
    const high = eye.y - this.world.ground(eye.x, eye.z); this.group.visible = high < LEAVES_TO[1]; if (!this.group.visible) return;
    const i0 = Math.round(eye.x / SIDE) - ACROSS / 2, j0 = Math.round(eye.z / SIDE) - ACROSS / 2; let next: Patch | undefined, best = Infinity;
    for (let j = j0; j < j0 + ACROSS; j++) for (let i = i0; i < i0 + ACROSS; i++) {
      const p = this.patches[(j & ACROSS - 1) * ACROSS + (i & ACROSS - 1)]!, off = Math.hypot(Math.max(Math.abs((i + 0.5) * SIDE - eye.x) - SIDE / 2, 0), Math.max(Math.abs((j + 0.5) * SIDE - eye.z) - SIDE / 2, 0), Math.max(high, 0));
      if (p.i !== i || p.j !== j) { p.i = i; p.j = j; p.stale = true; p.all = 0; }
      if (p.stale && off < best && off < LEAVES_TO[1]) { best = off; next = p; }
      // Stones come last in a square, so afar only its leaves are drawn, and of those fewer and fewer.
      const n = off < STONES_TO[1] ? p.all : Math.ceil(p.leaves * Math.min((LEAVES_TO[1] - off) / (LEAVES_TO[1] - LEAVES_TO[0]), 1)); p.mesh.visible = n > 0; p.geometry.instanceCount = Math.max(n, 0);
    }
    if (next) { this.fill(next); if (all) this.follow(0, eye, passer, heading, true); }
  }
  private pass(seconds: number, at?: { x: number; z: number }): void {
    const { value: s } = this.stir; if (!at) { this.wasX = NaN; s.w = Math.max(s.w - seconds / CALMS, 0); return; }
    let pace = Math.hypot(at.x - this.wasX, at.z - this.wasZ) / Math.max(seconds, 0.001); this.wasX = at.x; this.wasZ = at.z; if (!(pace < JUMP)) { pace = 0; s.x = at.x; s.y = at.z; }
    const t = 1 - Math.exp(-seconds / LAG), to = Math.min(pace / FULL, 1), by = seconds / CALMS; s.x += (at.x - s.x) * t; s.y += (at.z - s.y) * t; s.z = REACH[0] + Math.min(pace / 12, 1) * REACH[1]; s.w += Math.min(Math.max(to - s.w, -by), by);
  }
  private fill(p: Patch): void {
    const x = p.i * SIDE, z = p.j * SIDE, near = [squareAt(x + 1, z + 1), 0, 0, 0, 0, 0, 0, 0, 0]; let any = false, k = 1; p.stale = false; begin();
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (i || j) near[k++] = squareAt(x + i * SIDE + 1, z + j * SIDE + 1);
    for (const { mesh, box, road } of this.city.floors.values()) {
      if (box[0] > x + SIDE + 1 || box[2] < x - 1 || box[1] > z + SIDE + 1 || box[3] < z - 1) continue;
      // Those of the squares around are for its rim.
      for (const square of near) { const list = trianglesIn(mesh, square); if (list.length) { any = true; lay(mesh, list, road, x, z); } }
    }
    this.washes = this.city.buildings.filter(b => b.type === 'autopesu'); const to = p.rows.array as Float32Array, { leaves, all } = any ? sow(x, z, this.open, to) : { leaves: 0, all: 0 }; p.leaves = leaves; p.all = all; if (!all) return;
    let low = Infinity, high = -Infinity; for (let n = 1; n < all * PIECE; n += PIECE) { const y = to[n]!; if (y < low) low = y; if (y > high) high = y; }
    p.geometry.boundingSphere!.center.set(x + SIDE / 2, (low + high) / 2, z + SIDE / 2); p.geometry.boundingSphere!.radius = SIDE * 0.75 + 4 + (high - low) / 2; p.rows.clearUpdateRanges(); p.rows.addUpdateRange(0, all * PIECE); p.rows.needsUpdate = true;
  }
}
