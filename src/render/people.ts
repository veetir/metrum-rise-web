// SPDX-License-Identifier: GPL-3.0-or-later
/** Draws the people: one batch for each figure and distance, with their walk read from a picture of it, each with clothes, size and body of their own. */
import { cornersOf } from './corners.ts';
import * as THREE from 'three/webgpu';
import { attribute, cos, faceDirection, float, floor, Fn, If, interleavedGradientNoise, ivec2, mix, normalize, positionLocal, positionWorld, screenCoordinate, sin, smoothstep, step, textureLoad, varying, vec3 } from 'three/tsl';
import { sharedArray } from './shared.ts';
import type { Person } from '../drive/city_people.ts';
import { opening } from '../life/umbrella.ts';
import { hold, umbrellas } from './umbrellas.ts';
import { bikes } from './bikes';
import { MOST, type Pair } from '../life/moving.ts';
import type { Warm } from './buildings';
import figures from '../../made/figures.json' with { type: 'json' };
import { hazed, lit, sunlight, type F, type V3 } from './light';
import { Moves } from './moves.ts';
import { Rows } from './rows';
import type { Shades } from './shades';

/** Metres up to which each shape is drawn; the game draws people up to the last. */
const FAR = [18, 70, 1000] as const, FADE = 850;
/** Steps' poses in the picture, and its rows for a figure: the poses, then heavy, old and muscular. */
const POSES = 30, ROWS = 33, REACT = 180;
/** Walk cycles for each metre, and the light left inside clothes. */
const CYCLE = 0.8, INSIDE = 0.45;
/** How much sizes differ, and what share of people is old. */
const SPREAD = 0.11, OLD = 0.15;
type Tones = readonly (readonly [number, number, number])[];
/** The game's everyday colours. */
const TOPS: Tones = [[.16, .22, .36], [.86, .86, .84], [.12, .12, .13], [.58, .16, .16], [.20, .36, .24], [.75, .60, .22], [.44, .60, .75], [.48, .48, .48], [.40, .12, .18], [.75, .67, .55], [.16, .44, .44], [.80, .44, .20], [.55, .42, .62], [.30, .30, .34]];
const BOTTOMS: Tones = [[.20, .28, .42], [.14, .18, .28], [.10, .10, .11], [.58, .53, .40], [.35, .35, .37], [.35, .26, .18]], HAIRS: Tones = [[.08, .07, .06], [.22, .14, .09], [.37, .25, .16], [.72, .59, .37], [.59, .57, .55], [.43, .20, .12]], SKINS: Tones = [[1, 1, 1], [.95, .92, .90], [1.03, .98, .94]];
/** Palette slots of skin, top, trousers and hair. */
/** The most at work at once, and their jackets. Their looks are below -1 or -2, which says the jacket. */
const WORKERS = 16, JACKETS = [[.86, .84, .12], [.93, .40, .08]] as const satisfies readonly (readonly [number, number, number])[];
const SKIN = 0, TOP = 1, BOTTOM = 3, HAIR = 6, SLOTS = 16;

/** The same number from 0 to 1 for the same person and use. */
const own = (id: number, use: number): number => { let t = Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(use + 1, 0x85ebca6b); t = Math.imul(t ^ (t >>> 15), 0x2c1b3c6d); t ^= t >>> 13; return (t >>> 0) / 4294967296; };
/** Size, and which body shape a person has and how much of it, as the game shares them out. */
function body(id: number): [number, number, number] {
  const size = 1 + SPREAD * (1.5 * own(id, 1) + 0.5 * own(id, 2) - 1), shape = own(id, 3), train = own(id, 4), heavy = Math.max((shape - 2 / 3) * 3, 0) ** 1.5, trained = Math.max((train - 11 / 12) * 12, 0) * 0.6;
  return own(id, 5) < OLD ? [size, 1, 0.35 + 0.65 * shape] : trained > heavy ? [size, 2, trained] : [size, 0, heavy];
}

export interface PeopleView { group: THREE.Group; moves: Moves; /** Where a person is in their walk, 0 to 1 for two steps. */ phase(id: number): number; size(id: number): number; follow(camera: THREE.PerspectiveCamera, people: Pair, share: number, seconds: number, met: readonly (Person | undefined)[], rain: number): void;
  /** Has someone at work stand here in the next frame, in the first or the second of the bright jackets; ids below nought. */ work(id: number, x: number, y: number, z: number, turn: number, gone: number, pace: number, jacket: number): void; /** Metres from their feet to where a hat sits. */ tall(id: number): number }

export async function makePeople(shades: Shades, warm: Warm): Promise<PeopleView> {
  const [shapes, walk, react, mounts] = await Promise.all(['people', 'walk', 'react', 'bikes'].map(async name => { const r = await fetch(`/people/${name}.bin`); if (!r.ok) throw new Error('Could not load the people'); return r.arrayBuffer(); })) as [ArrayBuffer, ArrayBuffer, ArrayBuffer, ArrayBuffer];
  const group = new THREE.Group(), moves = new Moves(), clip = new THREE.DataTexture(new Uint16Array(walk), figures.wide, ROWS * figures.figures.length * 4, THREE.RGBAFormat, THREE.HalfFloatType); clip.needsUpdate = true;
  const rides = bikes(group, mounts), held = umbrellas(group);
  const clips = new THREE.DataTexture(new Uint16Array(react), figures.wide, REACT * figures.figures.length, THREE.RGBAFormat, THREE.HalfFloatType); clips.needsUpdate = true;
  const material = walking(clip), reacting = walking(clip, clips), names = ['place', 'pose', 'looks'], stride = 20;
  const batches = figures.figures.map(({ lods }) => [...lods, lods[0]!].map(([from, n, first, corners], lod) => {
    const g = new THREE.InstancedBufferGeometry(); for (const [key, a] of Object.entries(cornersOf(shapes, n!, from!, 'foot'))) g.setAttribute(key, a);
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(shapes, figures.corners * stride + first! * 2, corners!).slice(), 1)); const mesh = new THREE.Mesh(g, lod === 3 ? reacting : material); group.add(mesh); return lod === 3 ? new Rows(mesh, [...names, 'reaction'], 8) : new Rows(mesh, names, 64);
  }));
  // Worked out once for each id.
  const bodies = new Map<number, [number, number, number]>(), workers = new Float32Array(WORKERS * 8), frustum = new THREE.Frustum(), both = new THREE.Matrix4(), ball = new THREE.Sphere();
  const bodyOf = (id: number) => { let b = bodies.get(id); if (!b) bodies.set(id, b = body(id)); return b; }, figureOf = (id: number) => (id & 7 ? id & 1 : 2);
  const phases = new Float32Array(MOST), phase = (id: number) => phases[id]!; let hired = 0;
  const work = (...one: [number, number, number, number, number, number, number, number]) => { if (hired < WORKERS) { for (let k = 0; k < 8; k++) workers[hired * 8 + k] = one[k]!; hired++; } }, tall = (id: number) => figures.figures[figureOf(id)]!.high * bodyOf(id)[0];
  const follow = (camera: THREE.PerspectiveCamera, people: Pair, share: number, seconds: number, met: readonly (Person | undefined)[], rain: number) => {
    moves.step(people, share, seconds, phases);
    const { x: ex, y: ey, z: ez } = camera.position, { at, heading, ids, kind, there, paint } = moves; frustum.setFromProjectionMatrix(both.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    for (let n = 0; n < moves.count; n++) {
      const id = ids[n]!, p = met[id], k = id * 3, x = p ? p.at.x : at[k]!, y = p ? p.y : at[k + 1]!, z = p ? p.at.y : at[k + 2]!, far = Math.hypot(x - ex, y - ey, z - ez); if (far > FAR[2]) continue;
      ball.center.set(x, y + 1, z); ball.radius = 6; if (!frustum.intersectsSphere(ball)) continue;
      const b = bodyOf(id);
      const bucket = kind[id]!, figure = bucket & 3, ride = bucket < 4 ? 0 : bucket < 12 ? 1 : 2, h = p ? p.turn : heading[id]!, seen = there[id]! * Math.min((FAR[2] - far) / (FAR[2] - FADE), 1);
      if (far < 160) shades.add(x, y, z, h, 0.5 * b[0], figures.figures[figure]!.high * b[0], 0.34 * b[0], 0, seen, -1, 1, 0.16);
      ball.radius = p ? 3 : 1.4; if (!frustum.intersectsSphere(ball)) continue;
      const rows = batches[figure]![p ? 3 : far < FAR[0] ? 0 : far < FAR[1] ? 1 : 2]!, i = rows.next(), a = rows.array;
      a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = h; a[i + 4] = p ? p.phase : phase(id); a[i + 5] = p ? p.stride : 1 - paint[id]! / 16; a[i + 6] = b[0]; a[i + 7] = seen; a[i + 8] = figure + ride * 4; a[i + 9] = moves.steer[id]!; a[i + 10] = b[1]; a[i + 11] = b[2] * (p ? 1 - 0.8 * p.down : 1);
      if (ride) {
        const model = ride === 2 ? 2 : figure === 1 || figure === 2 ? 1 : 0;
        const batch = rides[model * 2 + (bucket & 4 ? 0 : 1)]!, j = batch.next(), bike = batch.array;
        for (let k = 0; k < 8; k++) bike[j + k] = a[i + k]!;
        bike[j + 8] = moves.steer[id]!; bike[j + 9] = p ? p.lean : 0; bike[j + 10] = ride === 2 ? 7 : 3;
      } else if (rain > 0) {
        const open = opening(moves.steer[id]!, rain);
        if (open > 0) {
          hold(held, a, i, figure >= 2, open, p ? p.tipped : 0);
          // The fourth set of poses holds the umbrella. Only during opening do we blend two walks.
          if (open >= 0.6) { a[i + 8] = figure + 12; a[i + 5] = 1; }
          else a[i + 8] = figure + open;
        }
      }
      if (p) { a[i + 12] = p.row; a[i + 13] = p.blend; a[i + 14] = p.pitch * p.blend; a[i + 15] = p.lean; }
    }
    for (let n = 0; n < hired; n++) {
      const k = n * 8, id = workers[k]!, x = workers[k + 1]!, y = workers[k + 2]!, z = workers[k + 3]!, h = workers[k + 4]!, figure = figureOf(id), b = bodyOf(id), far = Math.hypot(x - ex, y - ey, z - ez);
      shades.add(x, y, z, h, 0.5 * b[0], figures.figures[figure]!.high * b[0], 0.34 * b[0], 0, 1, -1, 1, 0.16);
      const rows = batches[figure]![far < FAR[0] ? 0 : 1]!, i = rows.next(), a = rows.array;
      a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = h; a[i + 4] = ((workers[k + 5]! * CYCLE) / b[0]) % 1; a[i + 5] = Math.min(workers[k + 6]! / 1.5, 1); a[i + 6] = b[0]; a[i + 7] = 1; a[i + 8] = figure; a[i + 9] = -1 - workers[k + 7]! - own(id, 0) * 0.99; a[i + 10] = b[1]; a[i + 11] = b[2];
    }
    if (held.n || held.mesh.visible) held.done();
    hired = 0; for (const r of rides) r.done();
    for (const lods of batches) for (const r of lods) r.done();
  };
  warm.picture(clip); warm.picture(clips);
  for (const mesh of group.children as THREE.Mesh[]) { (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = 1; mesh.visible = true; await warm.mesh(mesh); mesh.visible = false; }
  return { group, moves, phase, size: id => bodyOf(id)[0], follow, work, tall };
}

function walking(clip: THREE.DataTexture, react?: THREE.DataTexture): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }), place = attribute<'vec4'>('place', 'vec4'), pose = attribute<'vec4'>('pose', 'vec4'), looks = attribute<'vec4'>('looks', 'vec4'), shape = attribute<'vec4'>('normal', 'vec4'), more = attribute<'vec2'>('uv', 'vec2');
  const column = more.x.mul(65535).add(0.5).toInt(), bucket = floor(looks.x), first = bucket.mul(ROWS), read = (row: F) => textureLoad(clip, ivec2(column, first.add(row).add(0.5).toInt())).xyz as V3;
  const frame = pose.x.mul(POSES - 1), low = floor(frame);
  const cycle = (row: F) => mix(read(row), read(row.add(1) as F), frame.sub(low));
  let offset = Fn(() => {
    const out = cycle(low as F).mul(pose.y).toVar(), open = looks.x.fract();
    If(open.greaterThan(0), () => { out.assign(mix(out, cycle(low.add(12 * ROWS) as F), smoothstep(0, 0.6, open))); });
    return out;
  })() as V3, n = shape.xyz as V3;
  const reaction = attribute<'vec4'>('reaction', 'vec4');
  if (react) {
    const row = floor(reaction.x), base = bucket.mod(4).mul(REACT), at = (r: F) => textureLoad(react, ivec2(column, base.add(r).add(0.5).toInt())).xyz as V3;
    offset = mix(offset, mix(at(row as F), at(row.add(1).min(REACT - 1) as F), reaction.x.fract()), reaction.y) as V3;
    const c = cos(reaction.z), s = sin(reaction.z);
    n = vec3(n.x, n.y.mul(c).sub(n.z.mul(s)), n.y.mul(s).add(n.z.mul(c))) as V3;
  }
  const moved = offset.add(read(looks.z.add(POSES) as F).mul(looks.w));
  const lean = (v: V3) => react ? vec3(v.x.mul(cos(reaction.w)).sub(v.y.mul(sin(reaction.w))), v.x.mul(sin(reaction.w)).add(v.y.mul(cos(reaction.w))), v.z) as V3 : v;
  const c = cos(place.w), s = sin(place.w), turned = (v: V3): V3 => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s))) as V3;
  m.positionNode = place.xyz.add(turned(lean((positionLocal as V3).add(moved).mul(pose.z) as V3)));
  m.opacityNode = step(interleavedGradientNoise(screenCoordinate.xy), varying(pose.w)); m.alphaTest = 0.5;
  const linear = (list: Tones) => sharedArray(list.map(t => new THREE.Vector3(...t.map(v => v ** 2.2))), 'vec3'), pick = (list: Tones, tones: ReturnType<typeof linear>, salt: number) => tones.element(looks.y.mul(salt).fract().mul(list.length).toInt()) as unknown as V3;
  const palette = sharedArray(figures.figures.flatMap(f => f.palette.map(p => new THREE.Vector3(...new THREE.Color().setRGB(p[0]!, p[1]!, p[2]!, THREE.SRGBColorSpace).toArray()))), 'vec3'), slot = shape.w.mul(127).add(0.5).floor(), is = (k: number) => step(slot.sub(k).abs(), 0.5);
  const plain = palette.element(bucket.mod(4).mul(SLOTS).add(slot).add(0.5).toInt()) as unknown as V3, skins = sharedArray(SKINS.map(t => new THREE.Vector3(...t)), 'vec3');
  const jacket = mix(vec3(...JACKETS[1].map(v => v ** 2.2)), vec3(...JACKETS[0].map(v => v ** 2.2)), step(-2, looks.y)), top = mix(jacket, pick(TOPS, linear(TOPS), 1), step(0, looks.y)) as V3;
  const n1 = TOPS.length, n2 = n1 * BOTTOMS.length, n3 = n2 * HAIRS.length;
  const colour = varying(mix(mix(mix(plain.mul(mix(vec3(1), pick(SKINS, skins, n3), is(SKIN))), top, is(TOP)), pick(BOTTOMS, linear(BOTTOMS), n1), is(BOTTOM)), pick(HAIRS, linear(HAIRS), n2), is(HAIR)).mul(more.y)) as V3;
  const face = step(0, faceDirection as unknown as F), normal = normalize(varying(turned(lean(n)))) as V3;
  m.colorNode = hazed(lit(colour.mul(mix(INSIDE, 1, face)) as V3, normal.mul(faceDirection) as V3, sunlight(positionWorld as V3), float(1) as F));
  return m;
}
