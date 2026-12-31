// SPDX-License-Identifier: GPL-3.0-or-later
/** Draws the garbage bins of the yards, their sheds, and the sacks and litter beside them (garbage_bins.gd): in full near the eye, simpler further away, none far off. Also those in a helper's hands and those that fall. */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { attribute, cameraPosition, cos, equal, float, mix, normalize, positionGeometry, select, sin, varying, vec3, vec4, faceDirection } from 'three/tsl';
import type { Helper } from '../drive/helper';
import { smoothstep } from '../drive/sums';
import { FAR, KIND, SACKS, type Placed, type YardBin, type YardBins } from '../drive/yard_bins';
import type { Warm } from './buildings';
import { glossy, hazed, sunlight, type F, type V3 } from './light';
import { Rows } from './rows';
import { Shades } from './shades';

const NEAR = 32, MOVED = 5, FULL = ['bin_240_green', 'bin_240_brown', 'bin_660_green', 'shed'], LOW = ['bin_240_low', 'bin_240_low', 'bin_660_low', 'shed_low'];
/** By the numbers that the simulation gives them; the first five are sacks, which have a simpler model too. */
const PIECES = ['sack_black', 'sack_black_b', 'sack_grey', 'bag_white', 'sack_torn', 'paper_ball', 'milk_carton', 'coffee_cup', 'bottle_brown', 'bottle_green', 'bottle_plastic', 'can', 'can_crushed', 'newspaper', 'pizza_box', 'pizza_box_open'], BAGS = 5, WHITE = 3;
/** Where the sacks lie in the frame of a small bin, a large one and a shed, the third on top of the others; and where one rides on a bin. */
const LIE = [[[0.24, 0, 0.70], [-0.33, 0, 0.74], [-0.03, 0.5, 0.70]], [[0.30, 0, 0.76], [-0.29, 0, 0.72], [0.02, 0.5, 0.72]], [[1.05, 0, 3.02], [1.64, 0, 3.06], [1.34, 0.5, 3.02]]] as const, RIDES = [[0, 1.05], [0.1, 1.16]] as const;
/** How far sacks move aside for a bin that lies, and how far a shed's door turns. */
const ASIDE = 0.17, DOOR = 1.75;
/** A box of the size of each kind, across, up and along; and of one that lies. */
const BOX = [[0.58, 1.02, 0.72], [0.58, 1.02, 0.72], [1.26, 1.12, 0.77], [3.64, 2.4, 5.24]] as const, DOWN = [0.6, 0.74, 1.08] as const, DOWN_BIG = [1.38, 0.8, 1.18] as const;
const HINGES: Readonly<Record<string, readonly number[]>> = { bin_240: [0, 1, -0.374, 1], bin_660: [0, 1.105, -0.385, 1], shed: [-0.56, 0, 2.57, 2] };

function material(side: THREE.Side): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ side }), place = attribute<'vec4'>('place', 'vec4'), look = attribute<'vec4'>('look', 'vec4'), hinge = attribute<'vec4'>('hinge', 'vec4'), solid = attribute<'vec4'>('solid', 'vec4');
  const pitched = (v: V3, angle: F): V3 => { const c = cos(angle), s = sin(angle); return vec3(v.x, v.y.mul(c).sub(v.z.mul(s)), v.y.mul(s).add(v.z.mul(c))) as V3; }, turned = (v: V3, angle: F): V3 => { const c = cos(angle), s = sin(angle); return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s))) as V3; };
  // A lid falls open and a door swings about its hinge, the whole is tipped about its foot and then turned.
  const open = (v: V3): V3 => turned(pitched(v, select(equal(hinge.w, 1), look.z.negate(), 0) as F), select(equal(hinge.w, 2), look.z.negate(), 0) as F), stands = (v: V3): V3 => turned(pitched(v, look.y as F), place.w as F);
  const at = stands(open(positionGeometry.sub(hinge.xyz) as unknown as V3).add(hinge.xyz) as V3).add(place.xyz) as V3; m.positionNode = at;
  const paint = varying(attribute<'vec4'>('paint', 'vec4')), seen = varying(at) as unknown as V3, brown = varying(look.x), rough = varying(solid.w) as unknown as F, out = normalize(varying(stands(open(solid.xyz as unknown as V3)))) as V3;
  m.colorNode = vec4(hazed(glossy(mix(paint.xyz, vec3(0.155, 0.075, 0.035), brown.mul(paint.w)) as V3, (side === THREE.DoubleSide ? out.mul(faceDirection) : out) as V3, normalize(cameraPosition.sub(seen)) as V3, rough, float(0) as F, sunlight(seen), float(1) as F), seen), 1);
  return m;
}

/** A model's parts in one, with what each is painted with. */
async function shapeOf(name: string): Promise<THREE.InstancedBufferGeometry> {
  const { scene } = await new GLTFLoader().loadAsync(`/models/bins/${name}.glb`), at: number[] = [], solid: number[] = [], paint: number[] = [], hinge: number[] = [], index: number[] = [], v = new THREE.Vector3(), about = Object.entries(HINGES).find(([kind]) => name.startsWith(kind))?.[1]; scene.updateMatrixWorld(true);
  scene.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return; const g = o.geometry as THREE.BufferGeometry, p = g.getAttribute('position'), n = g.getAttribute('normal'), c = g.getAttribute('color'), { color, roughness, name: made } = o.material as THREE.MeshStandardMaterial, from = at.length / 3; let moves = false; for (let k: THREE.Object3D | null = o; k; k = k.parent) if (/_lid|_door/.test(k.name)) moves = true;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); at.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).transformDirection(o.matrixWorld); solid.push(v.x, v.y, v.z, roughness); paint.push(...(c ? [c.getX(i), c.getY(i), c.getZ(i)] : color.toArray()), made === 'bin_green' ? 1 : 0); hinge.push(...(moves && about ? about : [0, 0, 0, 0])); }
    const own = g.getIndex(); for (let i = 0; i < (own?.count ?? p.count); i++) index.push(from + (own ? own.getX(i) : i));
  });
  const g = new THREE.InstancedBufferGeometry(); g.setIndex(index); for (const [key, a, n] of [['position', at, 3], ['solid', solid, 4], ['paint', paint, 4], ['hinge', hinge, 4]] as const) g.setAttribute(key, new THREE.Float32BufferAttribute(a, n)); return g;
}

/** One model, as often as it stands somewhere. */
class Batch {
  readonly mesh: THREE.Mesh; private readonly rows: Rows;
  constructor(geometry: THREE.InstancedBufferGeometry, material: THREE.Material) { this.mesh = new THREE.Mesh(geometry, material); this.rows = new Rows(this.mesh, ['place', 'look'], 32); }
  add(x: number, y: number, z: number, yaw: number, tip = 0, lid = 0, brown = false): void { const { rows } = this, i = rows.next(), a = rows.array; a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = yaw; a[i + 4] = brown ? 1 : 0; a[i + 5] = tip; a[i + 6] = lid; a[i + 7] = 0; }
  put(p: Placed, brown = false): void { this.add(p.x, p.y, p.z, p.yaw, p.tip, p.lid, brown); }
  done(): void { this.rows.done(); }
}

export class GarbageBins {
  readonly group = new THREE.Group(); private readonly near: readonly Batch[]; private readonly far: readonly Batch[]; private readonly pieces: readonly Batch[]; private readonly simple: readonly Batch[]; /** What moves, by kind, and the sacks that ride along. */ private readonly loose: readonly Batch[]; private readonly riding: readonly Batch[];
  private readonly shades: Shades; private readonly still = new Shades(); private round = -1; private readonly at = new THREE.Vector3(Infinity, 0, 0); private moved = false; private readonly all: readonly Batch[];
  private constructor(shapes: ReadonlyMap<string, THREE.InstancedBufferGeometry>, shades: Shades) {
    this.shades = shades; const hard = material(THREE.FrontSide), soft = material(THREE.DoubleSide), of = (names: readonly string[], m: THREE.Material, again = false) => names.map(n => new Batch(again ? shapes.get(n)!.clone() : shapes.get(n)!, m));
    this.near = of(FULL, hard); const low = new Map([...new Set(LOW)].map(n => [n, of([n], hard)[0]!])); this.far = LOW.map(n => low.get(n)!); this.pieces = of(PIECES, soft); this.simple = of(PIECES.slice(0, BAGS).map(n => `${n}_low`), soft); this.loose = of(FULL, hard, true); this.riding = of(PIECES.slice(0, WHITE + 1), soft, true);
    this.all = [...this.near, ...low.values(), ...this.pieces, ...this.simple, ...this.loose, ...this.riding]; this.group.add(this.still.mesh, ...this.all.map(b => b.mesh));
  }
  /** `shades`: those of all that moves. */
  static async load(shades: Shades): Promise<GarbageBins> { const names = [...new Set([...FULL, ...LOW, ...PIECES, ...PIECES.slice(0, BAGS).map(n => `${n}_low`)])]; return new GarbageBins(new Map(await Promise.all(names.map(async n => [n, await shapeOf(n)] as const))), shades); }
  async ready(warm: Warm): Promise<void> { await Promise.all(this.all.map(async ({ mesh }) => { const g = mesh.geometry as THREE.InstancedBufferGeometry; g.instanceCount = 1; mesh.visible = true; await warm.mesh(mesh); mesh.visible = false; g.instanceCount = 0; })); this.round = -1; }

  /** One frame. `helpers` hold some of them. */
  show(eye: THREE.Vector3, yard: YardBins, helpers: readonly Helper[]): void {
    if (yard.round !== this.round || this.at.distanceTo(eye) > MOVED) { this.round = yard.round; this.at.copy(eye); this.draw(yard); }
    const { loose, riding, shades } = this; let moves = false;
    for (const b of yard.moving) if (Math.hypot(b.x - eye.x, b.z - eye.z) < FAR && !b.held) { moves = true; loose[b.kind]!.put(b.pose); const [w, h, l] = b.kind === KIND.big ? DOWN_BIG : DOWN; shades.add(b.x, b.y, b.z, b.yaw, w, h, l, 0, 1, -1, 1, 0.16); }
    for (const { held, hut } of helpers) {
      if (hut) { moves = true; const [x, y, z, yaw] = hut.at; loose[KIND.shed]!.add(x, y, z, yaw, 0, DOOR * smoothstep(0, 1, hut.open)); this.shade(shades, KIND.shed, x, y, z, yaw, 1); }
      for (const h of held) {
        moves = true; const { kind } = h.bin; loose[kind]!.put(h); this.shade(shades, kind, h.x, h.y, h.z, h.yaw, 1 - Math.min(Math.abs(h.tip), 1));
        if (h.sack && (!h.bin.fall || h.tip < 0.01)) { const [u, up] = RIDES[kind === KIND.big ? 1 : 0]!, s = Math.sin(h.yaw), c = Math.cos(h.yaw), ahead = up * Math.sin(h.tip); riding[kind === KIND.big ? sackOf(h.key, h.bin.place, 0) : WHITE]!.add(h.x + c * u + s * ahead, h.y + up * Math.cos(h.tip), h.z - s * u + c * ahead, h.yaw, h.tip); }
      }
    }
    if (moves || this.moved) { for (const b of loose) b.done(); for (const b of riding) b.done(); } this.moved = moves;
  }
  private shade(shades: Shades, kind: number, x: number, y: number, z: number, yaw: number, there: number): void { const [w, h, l] = BOX[kind]!; shades.add(x, y, z, yaw, w, h, l, 0, there, -1, 1, 0.16); }

  private draw(yard: YardBins): void {
    const { at, near, far, still } = this; let shed: YardBin | undefined, outside = 0;
    for (const b of yard.all()) {
      if (b.kind === KIND.shed) { shed = b; outside = 0; }
      const [x, y, z] = b.home, away = Math.hypot(x - at.x, y - at.y, z - at.z), low = away > NEAR; if (away > FAR) continue;
      if (away < SACKS) {
        if (!b.held) for (let i = 0; i < b.litter.length; i += 5) { const [px, py, pz, turn, piece] = b.litter.slice(i, i + 5) as [number, number, number, number, number]; ((low ? this.simple[piece] : undefined) ?? this.pieces[piece])?.add(px, py, pz, turn); }
        // Those of a shed's bins lie outside it together.
        if (b.shed && b.shed === shed) for (let n = 0; n < b.sacks && outside < 3; n++, outside++) this.sack(b, shed.home, shed.yaw, 2, outside, 0, low);
        else if (!b.held) for (let n = 0; n < b.sacks; n++) this.sack(b, b.home, b.yaw, b.kind === KIND.big ? 1 : 0, n, b.fall ? ASIDE : 0, low);
      }
      if (b.held || b.motion) continue;
      (low ? far : near)[b.kind]!.put(b.pose, low && b.kind === KIND.brown); if (away > SACKS && b.kind !== KIND.shed) continue;
      if (b.fall) { const [w, h, l] = b.kind === KIND.big ? DOWN_BIG : DOWN; still.add(b.x, b.y, b.z, b.fall[3], w, h, l, 0, 1, -1, 1, 0.16); } else if (!b.shed) this.shade(still, b.kind, x, y, z, b.yaw, 1);
    }
    for (const b of this.all) if (!this.loose.includes(b) && !this.riding.includes(b)) b.done(); still.done();
  }
  private sack(b: YardBin, [x, y, z]: readonly [number, number, number], yaw: number, by: number, n: number, aside: number, low: boolean): void {
    const [u, up, v] = LIE[by]![n]!, s = Math.sin(yaw), c = Math.cos(yaw), px = x + c * (u + aside) + s * v, pz = z - s * (u + aside) + c * v, turn = px * 7.3 + pz * 5.1 + n * 2.4;
    (low ? this.simple : this.pieces)[sackOf(b.key, b.place, n)]!.add(px, y + up, pz, turn - Math.floor(turn / (Math.PI * 2)) * Math.PI * 2); if (!low && !up) this.still.add(px, y, pz, turn, 0.5, 0.45, 0.5, 0, 1, -1, 1, 0.16);
  }
}
/** Which sack lies beside a bin: always the same one, and the third is white. */
function sackOf(key: string, place: number, n: number): number { if (n === 2) return WHITE; let h = 0x811c9dc5 ^ place * 3 + n; for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193); return [0, 1, 0, 1, 2, 0, 1, 2][(h ^ h >>> 15) & 7]!; }
