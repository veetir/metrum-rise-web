// SPDX-License-Identifier: GPL-3.0-or-later
/** Draws the cars: one batch for each model and distance, their lamps at dusk, and the light those throw on the road. */
import { CityCars } from '../drive/city_cars.ts';
import { cornersOf } from './corners.ts';
import * as THREE from 'three/webgpu';
import { picture as fetched } from './pictures';
import { attribute, cameraPosition, cos, distance, exp, float, Fn, fract, interleavedGradientNoise, max, mix, normalize, positionGeometry, positionLocal, positionWorld, pow, screenCoordinate, sin, smoothstep, step, texture, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { shared, sharedArray } from './shared.ts';
import { FLAG, PARKED, type Pair } from '../life/moving.ts';
import type { Warm } from './buildings';
import { glossy, hazed, light, sunlight, type F, type V2, type V3 } from './light';
import list from '../../made/makes.json' with { type: 'json' };
import { Moves } from './moves.ts';
import { Rows } from './rows';
import { lifted, square, type Shades } from './shades';
import type { Made } from './stuff';
import { TOWED, Trains, type Pulled } from './trains.ts';

/** The game's: metres up to which each shape is drawn, and beyond which no car is. */
const FAR = [30, 100, 399, 1600] as const;
/** Metres up to which the light of lamps on the road is drawn; the lamps themselves are seen from farther. */
const BEAMS = 260;
/** Lamps come on while the sun goes from 4 degrees up to 2 below. */
export const DUSK = [4, -2] as const;
const HEAD = new THREE.Color(1, 0.93, 0.8), TAIL = new THREE.Color(1, 0.06, 0.03);
type Paints = readonly (readonly [number, number, number, number])[];
/** Colours of the road, each with how often it is seen: of cars, and of lorries. */
export const CAR: Paints = [[0.92, 0.92, 0.91, 24], [0.06, 0.06, 0.07, 18], [0.26, 0.27, 0.29, 14], [0.63, 0.65, 0.67, 14], [0.12, 0.24, 0.47, 10], [0.55, 0.07, 0.07, 7], [0.10, 0.26, 0.18, 4], [0.71, 0.63, 0.50, 3], [0.45, 0.58, 0.72, 3], [0.31, 0.21, 0.14, 2], [0.85, 0.55, 0.10, 1]];
export const LORRY: Paints = [[0.92, 0.92, 0.91, 50], [0.62, 0.08, 0.07, 12], [0.10, 0.22, 0.48, 12], [0.24, 0.25, 0.27, 10], [0.90, 0.70, 0.10, 8], [0.12, 0.34, 0.20, 8]];
/** A hundred colours in a row, each as often as it is seen, linear. */
const row = (paints: Paints): Float32Array => Float32Array.from(paints.flatMap(([r, g, b, n]) => Array.from({ length: n }, () => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace).toArray()).flat()));
const CARS = row(CAR), LORRIES = row(LORRY);
/** The same by their numbers in the game, each once. */
const once = (paints: readonly (readonly number[])[]) => row(paints.map(([r, g, b]) => [r!, g!, b!, 1] as const)), CAR_BY = once(CAR), LORRY_BY = once(LORRY);
const PAINTS = list.makes.map(make => ('paints' in make ? once(make.paints!) : make.lorry ? LORRY_BY : CAR_BY));
/** What each of them pulls, by its number. */
const PULLS = list.makes.map(make => ('towed' in make ? make.towed!.map(name => list.makes.findIndex(m => m.name === name)) : undefined)), BEHIND = PULLS.map(all => all?.map((k): Pulled => list.makes[k]!)), MID = list.makes.map(make => ('mid' in make ? make.mid! : 0));
const turned = (v: V3, by: F): V3 => { const c = cos(by), s = sin(by); return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s))) as V3; };
/** Up at the nose. */
const tipped = (v: V3, by: F): V3 => { const c = cos(by), s = sin(by); return vec3(v.x, v.y.mul(c).add(v.z.mul(s)), v.z.mul(c).sub(v.y.mul(s))) as V3; };

/** A car model for those who draw one of their own. */
export interface Make extends Omit<(typeof list.makes)[number], 'lods'> { /** Its own colours, or none for those of the road; whether it takes any. */ paints?: number[][]; painted?: boolean; /** Flashing lights on its roof. */ beacons?: number[][]; siren?: boolean; sweeps?: boolean }
export interface Model { make: Make; maps: THREE.Texture[]; shape: THREE.BufferGeometry }
export interface CarsView { hits: CityCars; group: THREE.Group; /** The cars as this frame shows them. */ moves: Moves; models: Model[]; follow(camera: THREE.PerspectiveCamera, cars: Pair, share: number, seconds: number, running: number): void; /** Has these stand parked in place of those there under this name. */ park(name: string, cars?: Float32Array): void }

export async function makeCars(shades: Shades, warm: Warm): Promise<CarsView> {
  const picture = async (name: string, colour: boolean) => { const t = await fetched(`/cars/${name}.webp`); t.anisotropy = 8; t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; };
  const [answer, ...pictures] = await Promise.all([fetch('/cars/cars.bin'), ...list.makes.map(m => Promise.all([picture(`${m.name}_albedo`, true), picture(`${m.name}_orm`, false), picture(`${m.name}_lamps`, true)]))]);
  if (!answer.ok) throw new Error('Could not load the cars');
  const raw = await answer.arrayBuffer(), group = new THREE.Group(), moves = new Moves(), hits = new CityCars(), trains = new Trains(), night = shared(0), pixel = shared(0);

  const names = ['place', 'pose', 'paint', 'tilt'], batches = list.makes.map((make, k) => {
    const m = carLook(pictures[k]!, make.wheels, night, { place: attribute('place', 'vec4'), pose: attribute('pose', 'vec4'), paint: attribute('paint', 'vec4') });
    return make.lods.map(([from, n, first, faces]) => {
      const g = new THREE.InstancedBufferGeometry(); for (const [key, a] of Object.entries(cornersOf(raw, n!, from!))) g.setAttribute(key, a);
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(raw, list.corners * 24 + first! * 2, faces!).slice(), 1)); const mesh = new THREE.Mesh(g, m); group.add(mesh); return new Rows(mesh, names, 32);
    });
  });
  const glow = new Rows(new THREE.Mesh(lampSquares(), glowing(night, pixel)), ['place', 'head', 'tail'], 256), beams = new Rows(new THREE.Mesh(square(), beaming(night)), ['place', 'head', 'tail'], 256);
  for (const r of [beams, glow]) { r.mesh.renderOrder = 6; group.add(r.mesh); }

  const lots = new Map<string, Float32Array>(); let stood: Float32Array[] = [];
  const park = (name: string, cars?: Float32Array) => { hits.park(lots.get(name), cars); if (cars?.length) lots.set(name, cars); else lots.delete(name); stood = [...lots.values()]; };
  const frustum = new THREE.Frustum(), both = new THREE.Matrix4(), ball = new THREE.Sphere(); let blink = 0;
  /** Leaves room in the row for how the car stands and its lamps, when it is in view. */
  const car = (x: number, y: number, z: number, h: number, tip: number, kind: number, paint: number, id: number, far: number, there: number, roll = 0): Rows | undefined => {
    const make = list.makes[kind]!, { lorry } = make, mid = MID[kind]!;
    if (far < 420) shades.add(x + Math.sin(h) * mid, y + Math.sin(tip) * mid, z + Math.cos(h) * mid, h, make.wide, make.high, make.long, tip, there, lorry ? -1 : make.high > 2 ? -0.95 : -0.85, lorry ? 0.95 : make.high > 2 ? 0.7 : 0.3, 0.25);
    ball.radius = Math.max(4.5, make.long * 0.55 + mid); if (!frustum.intersectsSphere(ball)) return undefined;
    const rows = batches[kind]![far < FAR[0] ? 0 : far < FAR[1] ? 1 : far < FAR[2] ? 2 : 3]!, i = rows.next(), a = rows.array, own = paint < 255, paints = own ? PAINTS[kind]! : lorry ? LORRIES : CARS, c = (own ? paint : Math.imul(id + 7, 2654435761) >>> 8) % (paints.length / 3) * 3;
    a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = h; a[i + 4] = tip; a[i + 5] = a[i + 6] = 0; a[i + 7] = there; a[i + 8] = paints[c]!; a[i + 9] = paints[c + 1]!; a[i + 10] = paints[c + 2]!; a[i + 11] = 0;
    a[i + 12] = Math.cos(roll); a[i + 13] = Math.sin(roll); a[i + 14] = Math.cos(tip); a[i + 15] = Math.sin(tip); return rows;
  };
  const follow = (camera: THREE.PerspectiveCamera, cars: Pair, share: number, seconds: number, running: number) => {
    hits.restore(moves); moves.step(cars, share, seconds); hits.apply(moves, seconds); blink = (blink + running * 1.5) % 64;
    const { x: ex, y: ey, z: ez } = camera.position, { at, heading, pitch, ids, kind, flags, there, gone, steer, paint } = moves; frustum.setFromProjectionMatrix(both.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    night.value = Math.min(Math.max((DUSK[0] - light.height) / (DUSK[0] - DUSK[1]), 0), 1); pixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / 1084;
    for (let n = 0; n < moves.count; n++) {
      const id = ids[n]!, k = id * 3, x = at[k]!, y = at[k + 1]!, z = at[k + 2]!, far = Math.hypot(x - ex, y - ey, z - ez), make = list.makes[kind[id]!]!; if (far > FAR[3]) continue;
      const h = heading[id]!, hit = hits.moving[id], tip = pitch[id]! - (hit?.pitch ?? 0), f = flags[id]!, pulls = PULLS[kind[id]!]; if (pulls) trains.pull(id, x, y, z, h, tip, gone[id]!, list.makes[kind[id]!] as Pulled, BEHIND[kind[id]!]!);
      ball.center.set(x, y + 1, z); ball.radius = 26; if (!frustum.intersectsSphere(ball)) continue;
      if (night.value > 0) { shine(glow, make, x, y, z, h, tip, there[id]!); if (far < BEAMS) shine(beams, make, x, y, z, h, tip, there[id]!); }
      const on = (blink + (id % 16) / 16) % 1 >= 0.5 ? 1 : 0, lit = (f & FLAG.brake ? 1 : 0) + (f & FLAG.left ? 2 * on : 0) + (f & FLAG.right ? 4 * on : 0) + (f & FLAG.beacon ? 0.01 + blink % 1 * 0.98 : 0), rolled = (gone[id]! / make.wheels[0]![1]!) % (2 * Math.PI);
      const rows = car(x, y, z, h, tip, kind[id]!, paint[id]!, id, far, there[id]!, hit?.roll); if (rows) { const a = rows.array, i = (rows.n - 1) * 16; a[i + 5] = steer[id]!; a[i + 6] = rolled; a[i + 11] = lit; }
      if (pulls) for (let j = 0; j < pulls.length; j++) {
        const p = (id * TOWED + j) * 5, q = trains.poses, bx = q[p]!, by = q[p + 1]!, bz = q[p + 2]!, bh = q[p + 3]!, up = q[p + 4]!, k = pulls[j]!; ball.center.set(bx, by + 1, bz);
        if (night.value > 0 && j === pulls.length - 1) shine(glow, list.makes[k]!, bx, by, bz, bh, up, there[id]!);
        const one = car(bx, by, bz, bh, up, k, paint[id]!, id, Math.hypot(bx - ex, by - ey, bz - ez), there[id]!); if (one) { const a = one.array, i = (one.n - 1) * 16; a[i + 6] = rolled; a[i + 11] = lit; }
      }
    }
    for (const lot of stood) {
      const rolls = hits.rolls(lot);
      for (let k = 0; k < lot.length; k += PARKED) {
        const x = lot[k]!, y = lot[k + 1]!, z = lot[k + 2]!, far = Math.hypot(x - ex, y - ey, z - ez); if (far > FAR[3]) continue;
        ball.center.set(x, y + 1, z); ball.radius = 26; if (frustum.intersectsSphere(ball)) car(x, y, z, lot[k + 3]!, lot[k + 4]!, lot[k + 5]!, lot[k + 6]!, 0, far, 1, rolls[k + 6]!);
      }
    }
    for (const lods of batches) for (const r of lods) r.done(); glow.done(); beams.done();
  };
  for (const [a, b, c] of pictures) for (const t of [a, b, c]) warm.picture(t);
  // Every shape is made ready once, so that none is waited for on the road.
  for (const mesh of [...group.children, shades.mesh] as THREE.Mesh[]) { (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = 1; mesh.visible = true; await warm.mesh(mesh); mesh.visible = false; }
  return { group, follow, park, moves, hits, models: list.makes.map((make, k) => ({ make, maps: pictures[k]!, shape: batches[k]![0]!.mesh.geometry })) };
}

/** What the player's own vehicle has besides: where its body sits over the wheels, a direction of it in the world, doors that open, and what it is made of. */
export interface Held { body(v: V3): V3; world(v: V3): V3; /** How brightly its beacons shine. */ flash?: F; open?(v: V3, part: F, turnOnly: boolean): V3; made?(from: Made, p: V3, n: V3, fromWheel: V3): Made }
/** How a car looks: standing where `place` says, or as `held` has it. */
type V4 = THREE.Node<'vec4'>;
export interface Pose { place: V4; pose: V4; paint: V4 }
export function carLook([albedo, orm, lamps]: THREE.Texture[], wheels: readonly (readonly number[])[], night: F, { place, pose, paint }: Pose, held?: Held): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial(), ids = attribute<'vec4'>('ids', 'vec4').mul(255).add(0.5).floor(), part = ids.x, painted = ids.y, surface = attribute<'vec4'>('normal', 'vec4').w;
  // The first parts are the wheels: they roll, and the front ones steer.
  const wheel = (sharedArray(wheels.map(w => new THREE.Vector4(...(w as [number, number, number, number]))), 'vec4').element(part.sub(1).clamp(0, wheels.length - 1).toInt()) as unknown as THREE.Node<'vec4'>), turns = step(0.5, part).mul(step(part, wheels.length + 0.5));
  const rolled = (v: V3): V3 => { const c = cos(pose.z), s = sin(pose.z); return turned(vec3(v.x, v.y.mul(c).sub(v.z.mul(s)), v.y.mul(s).add(v.z.mul(c))) as V3, pose.y.mul(wheel.w) as F); };
  const tilt = attribute<'vec4'>('tilt', 'vec4');
  const inPlace = (v: V3): V3 => {
    const y = v.y.mul(tilt.z).add(v.z.mul(tilt.w)), z = v.z.mul(tilt.z).sub(v.y.mul(tilt.w));
    return turned(vec3(v.x.mul(tilt.x).sub(y.mul(tilt.y)), y.mul(tilt.x).add(v.x.mul(tilt.y)), z) as V3, place.w as F);
  };
  const p = (held?.open?.(positionLocal as V3, part, false) ?? positionLocal) as V3, bare = attribute<'vec4'>('normal', 'vec4').xyz as V3, n = (held?.open?.(bare, part, true) ?? bare) as V3;
  const own = mix(held ? held.body(p) : p, wheel.xyz.add(rolled(p.sub(wheel.xyz) as V3)), turns) as V3;
  m.positionNode = held ? own : place.xyz.add(inPlace(own));
  m.opacityNode = step(interleavedGradientNoise(screenCoordinate.xy), varying(pose.w)); m.alphaTest = 0.5;
  // Lamps: 1 and 15 tail and marker, 2 brake, 3 both, 4 and 5 indicators, 6 reverse, 7 low beam, 13 beacon.
  const is = (v: F, k: number) => step(v.sub(k).abs(), 0.5) as F, bit = (k: number) => step(1, paint.w.div(k).mod(2)) as F, id = surface.mul(127).add(0.5).floor() as F, brake = bit(1);
  // A beacon's turn is the fraction beside the bits; the left one and the right one flash in turn.
  const turn = fract(paint.w) as F, shines = fract(turn.add(step(positionGeometry.x, 0).mul(0.5))) as F, flash = step(0.005, turn).mul(smoothstep(0, 0.06, shines)).mul(smoothstep(0.42, 0.2, shines)) as F;
  const lamp = varying(is(id, 1).add(is(id, 15)).add(is(id, 7)).mul(night).add(is(id, 2).mul(brake)).add(is(id, 3).mul(max(brake, night.mul(0.5)))).add(is(id, 4).mul(bit(2))).add(is(id, 5).mul(bit(4))).add(is(id, 6).mul(bit(8))).add(is(id, 13).mul(held?.flash ?? flash)));
  const st = uv(), normal = normalize(varying((held?.world ?? inPlace)(mix(n, rolled(n), turns) as V3))) as V3, view = normalize(cameraPosition.sub(positionWorld)) as V3, three = texture(orm!, st), colour = texture(albedo!, st).rgb.mul(varying(mix(vec3(1), paint.rgb, step(0.5, painted)))) as V3;
  const shown = (): V3 => {
    const plain: Made = { colour, rough: three.g as F, metal: three.b as F, shade: mix(1, three.r, 0.75) as F, normal }, made = held?.made?.(plain, varying(positionGeometry) as V3, normalize(varying(bare)) as V3, varying(positionGeometry.sub(wheel.xyz).mul(0.35).div(wheel.y).mul(turns)) as V3) ?? plain;
    return hazed(glossy(made.colour, made.normal, view, made.rough, made.metal, sunlight(), made.shade, 0.6).add(texture(lamps!, st).rgb.mul(lamp).mul(3)) as V3);
  };
  // What it is made of is told apart by branches, which have to stand in a function.
  m.colorNode = held?.made ? (Fn(shown)() as unknown as V3) : shown();
  return m;
}

/** One row of lamps. */
export function shine(r: Rows, { head, tail }: { head: number[]; tail: number[] }, x: number, y: number, z: number, heading: number, tip: number, there: number): void {
  const i = r.next(), a = r.array; a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = heading; a[i + 4] = head[0]!; a[i + 5] = head[1]!; a[i + 6] = head[2]!; a[i + 7] = tip; a[i + 8] = tail[0]!; a[i + 9] = tail[1]!; a[i + 10] = tail[2]!; a[i + 11] = there;
}
/** Four squares: at the two lamps in front and the two behind. */
export function lampSquares(): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), corners: number[] = [], which: number[] = [], index: number[] = [];
  for (let k = 0; k < 4; k++) { for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) { corners.push(x, y, 0); which.push(k & 1 ? 1 : -1, k >> 1); } index.push(...[0, 1, 2, 0, 2, 3].map(i => i + k * 4)); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3)); g.setAttribute('which', new THREE.Float32BufferAttribute(which, 2)); g.setIndex(index); return g;
}
const added = () => new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
/** The halo of a lamp: never smaller than some pixels, so that traffic is seen from afar. */
export function glowing(night: F, pixel: F): THREE.Material {
  const m = added(), place = attribute<'vec4'>('place', 'vec4'), head = attribute<'vec4'>('head', 'vec4'), tail = attribute<'vec4'>('tail', 'vec4'), which = attribute<'vec2'>('which', 'vec2'), back = which.y, corner = positionGeometry.xy;
  const lamp = mix(head.xyz, tail.xyz, back).mul(vec3(which.x, 1, 1)) as V3, at = place.xyz.add(turned(tipped(lamp, head.w as F), place.w as F)) as V3, to = cameraPosition.sub(at), far = to.length(), way = to.div(far) as V3, faces = turned(vec3(0, 0, back.mul(-2).add(1)) as V3, place.w as F).dot(way);
  const own = mix(0.22, 0.14, back) as F, size = max(own, far.mul(pixel).mul(1.6)), right = normalize(vec3(way.z, 0, way.x.negate())) as V3, up = way.cross(right) as V3;
  const strong = varying(night.mul(tail.w).mul(smoothstep(-0.15, 0.5, faces)).mul(mix(0.4, 1, smoothstep(own, own.mul(6), size))).mul(smoothstep(FAR[3], FAR[3] * 0.8, far)));
  m.positionNode = at.add(way.mul(0.2)).add(right.mul(corner.x).add(up.mul(corner.y)).mul(size).mul(step(0.001, strong)));
  const q = varying(corner) as unknown as V2, colour = varying(mix(vec3(HEAD.r, HEAD.g, HEAD.b), vec3(TAIL.r, TAIL.g, TAIL.b), back));
  m.colorNode = vec4(colour.mul(exp(q.dot(q).mul(-4))).mul(strong).mul(3), 1); return m;
}
/** What the lamps light of the road, ahead and red behind, as the game's lamps fall off. */
export function beaming(night: F): THREE.Material {
  const m = added(), place = attribute<'vec4'>('place', 'vec4'), head = attribute<'vec4'>('head', 'vec4'), tail = attribute<'vec4'>('tail', 'vec4'), corner = positionGeometry.xz;
  const own = vec2(corner.x.mul(mix(1.6, 9, corner.y.mul(0.5).add(0.5))), mix(tail.z.sub(3), head.z.add(17), corner.y.mul(0.5).add(0.5))), at = place.xyz.add(turned(tipped(vec3(own.x, 0.03, own.y) as V3, head.w as F), place.w as F)) as V3;
  m.positionNode = lifted(at); const local = varying(own) as unknown as V2, h = varying(head), t = varying(tail), seen = varying(night.mul(tail.w).mul(smoothstep(BEAMS, BEAMS * 0.6, distance(at, cameraPosition))));
  const v = vec3(local.x, h.y.negate(), local.y.sub(h.z).sub(0.15)) as V3, d = max(v.length(), 0.01), rim = float(1).sub(max(v.z.div(d), 0.81915)).div(1 - 0.81915), cone = smoothstep(1.02, 0.35, rim), ahead = cone.mul(h.y).div(d.pow(3)).mul(smoothstep(17, 8, v.z));
  // Bright spots are held back, as an eye does it.
  const lamps = ahead.mul(16);
  const red = (side: number) => { const w = vec3(local.x.sub(t.x.mul(side)), t.y, t.z.sub(local.y)), r = w.dot(w); return t.y.div(pow(r, 1.5)).mul(smoothstep(0, 0.4, w.z)).mul(smoothstep(3, 1.4, w.z)).mul(smoothstep(1.6, 0.8, local.x.abs())); };
  m.colorNode = vec4(vec3(1.07, 0.93, 0.68).mul(lamps.div(lamps.mul(3).add(1))).add(vec3(1, 0.05, 0.02).mul(red(1).add(red(-1))).mul(0.072)).mul(seen), 1); return m;
}
