// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Water thrown up by a hull: a torn sheet off each side, and the drops, clots and mist it breaks into. Everything is thrown once and
 * then flies by itself on the graphics card, so what is in the air costs the processor nothing. The sheet and the look of the drops are
 * adapted from three-freshwater, MIT, copyright (c) 2026 sandypockets; see CREDITS.md.
 */
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cross, dFdx, dFdy, dot, exp, float, Fn, length, max, mix, normalize, positionGeometry, pow, smoothstep, step, texture, uniform, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { foamTexture } from './foam';
import { noiseTexture } from './noise';
import { lit, sunColour, time, toSun, underClouds, type F, type V2, type V3 } from './light';

const DRAG = 1.6, GRAVITY = 9.81;
export const DROP = 0, CLOT = 1, MIST = 2;
const MOST = 12000, ROWS = 44, STATIONS = 22, WIDE = STATIONS * 2, ROW_S = 1 / 60;

/** Where a thing thrown from `from` with `speed` is after `age` seconds. */
const flown = (from: V3, speed: V3, age: F): V3 => {
  const far = float(1).sub(exp(age.mul(-DRAG))).div(DRAG);
  return vec3(from.x.add(speed.x.mul(far)), from.y.add(age.mul(speed.y.sub(age.mul(GRAVITY / 2)))), from.z.add(speed.z.mul(far))) as V3;
};
/** Seconds until it is back, thrown up from `high` metres over the water. */
const aloft = (up: number, high: number) => (up + Math.sqrt(Math.max(up * up + 2 * GRAVITY * high, 0))) / GRAVITY;
const NOWHERE = vec3(0, -1e5, 0);
/** White water in the light there is, and how much of the sun comes through it from behind. */
const white = varying(lit(vec3(0.80, 0.82, 0.83), vec3(0, 1, 0), underClouds)) as unknown as V3;
const through = (at: V3): F => pow(max(dot(normalize(at.sub(cameraPosition)), toSun), 0), 5) as F;

export class Spray {
  readonly group = new THREE.Group();
  private readonly thrown = new THREE.InstancedInterleavedBuffer(new Float32Array(MOST * 12), 12);
  private readonly fresh = { start: 0, count: 0 };
  private next = 0;
  private readonly from = new THREE.BufferAttribute(new Float32Array(ROWS * WIDE * 4), 4);
  private readonly speeds = new THREE.BufferAttribute(new Float32Array(ROWS * WIDE * 4), 4);
  private readonly index = new THREE.BufferAttribute(new Uint32Array(ROWS * (WIDE - 2) * 6), 1);
  private row = 0; private laid = -1;
  private readonly right = uniform(new THREE.Vector3()); private readonly up = uniform(new THREE.Vector3()); private readonly carried = uniform(new THREE.Vector3());

  constructor() {
    this.clear();
    this.group.add(this.sheets(), this.drops());
  }

  clear(): void {
    this.thrown.array.fill(0); this.from.array.fill(0); this.speeds.array.fill(0); this.index.array.fill(0); this.laid = -1; this.fresh.count = 0; this.thrown.clearUpdateRanges();
    this.thrown.needsUpdate = this.from.needsUpdate = this.speeds.needsUpdate = this.index.needsUpdate = true;
  }

  /** Throws one thing of `size` metres. `ago` seconds have passed since, and it falls `high` metres farther than it rises. */
  throw(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, high: number, ago: number): void {
    const a = this.thrown.array, k = this.next * 12; this.next = (this.next + 1) % MOST; this.fresh.count++;
    a[k] = x; a[k + 1] = y; a[k + 2] = z; a[k + 3] = time.value - ago; a[k + 4] = vx; a[k + 5] = vy; a[k + 6] = vz; a[k + 7] = size;
    a[k + 8] = kind === MIST ? 0.5 + Math.random() * 0.5 : aloft(vy, high); a[k + 9] = kind; a[k + 10] = Math.random(); a[k + 11] = Math.random();
  }

  /** Where the sheet leaves the hull now, station `s` of STATIONS on a side from the bow back; `load` 0 breaks it off. */
  edge(side: 0 | 1, s: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, load: number): void {
    const k = (this.row * WIDE + side * STATIONS + s) * 4;
    this.from.setXYZW(k / 4, x, y, z, time.value); this.speeds.setXYZW(k / 4, vx, vy, vz, load);
  }
  static readonly stations = STATIONS;

  /** Sends on what was thrown in this frame. `vx`, `vz`: how the eye moves. */
  done(camera: THREE.Camera, vx: number, vz: number): void {
    const many = Math.min(this.fresh.count, MOST), first = (this.next - many + MOST) % MOST, tail = Math.min(many, MOST - first);
    if (many) { this.thrown.addUpdateRange(first * 12, tail * 12); if (many > tail) this.thrown.addUpdateRange(0, (many - tail) * 12); this.thrown.needsUpdate = true; this.fresh.count = 0; }
    // The newest row stays with the hull until its time is up; the one before it is then joined to it.
    const row = this.row, before = (row + ROWS - 1) % ROWS;
    for (const b of [this.from, this.speeds]) { b.addUpdateRange(row * WIDE * 4, WIDE * 4); b.needsUpdate = true; }
    if (this.laid < 0) this.laid = time.value;
    this.join(before, row); this.join(row, -1);
    if (time.value - this.laid >= ROW_S - 1e-5) { this.laid = time.value; this.row = (row + 1) % ROWS; this.join(this.row, -1); }
    this.right.value.setFromMatrixColumn(camera.matrixWorld, 0); this.up.value.setFromMatrixColumn(camera.matrixWorld, 1); this.carried.value.set(vx, 0, vz);
  }

  private join(row: number, to: number): void {
    const each = (WIDE - 2) * 6, a = this.index.array; let n = row * each;
    this.index.addUpdateRange(n, each); this.index.needsUpdate = true;
    if (to < 0) { a.fill(0, n, n + each); return; }
    for (let s = 0; s < WIDE - 1; s++) {
      if (s === STATIONS - 1) continue;
      const p = row * WIDE + s, q = to * WIDE + s, whole = this.speeds.getW(p) > 0 && this.speeds.getW(q) > 0 && Math.abs(this.from.getW(p) - this.from.getW(q)) < 0.09;
      a[n++] = whole ? p : 0; a[n++] = whole ? q : 0; a[n++] = whole ? p + 1 : 0; a[n++] = whole ? p + 1 : 0; a[n++] = whole ? q : 0; a[n++] = whole ? q + 1 : 0;
    }
  }

  private sheets(): THREE.Mesh {
    const g = new THREE.BufferGeometry(), station = Float32Array.from({ length: ROWS * WIDE }, (_v, i) => { const s = i % WIDE; return s < STATIONS ? -(s + 0.5) / STATIONS : (s - STATIONS + 0.5) / STATIONS; });
    g.setAttribute('position', this.from); g.setAttribute('speed', this.speeds); g.setAttribute('station', new THREE.BufferAttribute(station, 1)); g.setIndex(this.index);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }), map = foamTexture();
    const from = attribute<'vec4'>('position', 'vec4'), speed = attribute<'vec4'>('speed', 'vec4'), age = max(time.sub(from.w), 0);
    const life = speed.y.mul(2 / GRAVITY).add(0.06), place = flown(from.xyz as V3, speed.xyz as V3, age as F);
    m.positionNode = place;
    const at = varying(place) as unknown as V3, film = varying(vec4(attribute<'float'>('station', 'float'), from.w.mod(64), age.div(life), speed.w)) as unknown as THREE.Node<'vec4'>;
    const s = film.x, t = film.z, p = vec2(s.mul(2.34), film.y.mul(4.6)), aired = at.xz.add(vec2(0.57, 0.82).mul(at.y));
    const lace = texture(map, aired.mul(1.9)).r, curl = texture(map, p.mul(0.24)).gb.sub(vec2(0.5, 0.38)), tissue = texture(noiseTexture(), aired.mul(0.42).add(curl.mul(0.09))).g;
    const strands = texture(map, p.mul(vec2(5.6, 1.9)).add(curl.mul(0.19))).r, thick = texture(map, p.mul(vec2(0.43, 0.27))).g;
    const dense = tissue.mul(0.62).add(strands.mul(0.20)).add(lace.mul(0.20)).add(curl.x.mul(0.17));
    // It is whole where it leaves the hull and tears into threads as it flies.
    const torn = smoothstep(t.mul(0.80).add(0.10), t.mul(0.88).add(0.36), dense.add(thick.sub(0.4).mul(0.34)).add(float(1).sub(t).mul(0.12)));
    // Neither its front nor where it comes down is a clean line.
    const ragged = thick.sub(0.5).mul(0.30).add(tissue.sub(0.5).mul(0.55)), side = s.abs().add(ragged.mul(0.45));
    const ends = smoothstep(0.08, 0.42, side).mul(smoothstep(1, 0.70, side)), rim = smoothstep(0.92, 0.25, t.add(ragged.mul(0.7))).mul(smoothstep(0.05, 0.7, film.w)).mul(ends);
    const facing = normalize(cameraPosition.sub(at)), n = normalize(cross(dFdx(at), dFdy(at))), seen = smoothstep(0.04, 0.42, dot(n, facing).abs());
    const foam = smoothstep(0.22, 0.62, dense.add(t.mul(0.35)));
    m.colorNode = mix(white.mul(vec3(0.34, 0.42, 0.44)), white.mul(strands.mul(0.4).add(0.72)), foam).add(sunColour.mul(underClouds).mul(through(at)).mul(0.10));
    m.opacityNode = rim.mul(torn).mul(seen).mul(foam.mul(0.66).add(0.03)).clamp(0, 0.95);
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 3; return mesh;
  }

  private drops(): THREE.Mesh {
    const plane = new THREE.PlaneGeometry(2, 2), g = new THREE.InstancedBufferGeometry(); g.setIndex(plane.index); g.setAttribute('position', plane.getAttribute('position')); g.setAttribute('uv', plane.getAttribute('uv')); g.instanceCount = MOST;
    ['origin', 'speed', 'kind'].forEach((name, i) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.thrown, 4, i * 4)));
    const from = attribute<'vec4'>('origin', 'vec4'), speed = attribute<'vec4'>('speed', 'vec4'), own = attribute<'vec4'>('kind', 'vec4');
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const age = time.sub(from.w) as unknown as F, t = age.div(max(own.x, 0.001)), clot = step(0.5, own.y).mul(step(own.y, 1.5)), mist = step(1.5, own.y);
    m.positionNode = Fn(() => {
      const middle = flown(from.xyz as V3, speed.xyz as V3, age).toVar() as unknown as V3;
      // Mist is held up by the air.
      middle.y.addAssign(mist.mul(age).mul(age).mul(3.6));
      const slowed = exp(age.mul(-DRAG)), going = vec3(speed.x.mul(slowed), speed.y.sub(age.mul(GRAVITY)), speed.z.mul(slowed)).sub(this.carried.mul(0.8));
      const flow = vec2(dot(going, this.right), dot(going, this.up)), pace = length(flow), along = flow.div(max(pace, 0.001));
      const grown = speed.w.mul(mix(mix(1, t.mul(0.9).add(0.55), clot), t.mul(1.8).add(0.5), mist)), long = grown.mul(mix(pace.mul(0.22).add(1), mix(pace.mul(0.13).add(1.2), 1, mist), max(clot, mist)));
      const p = positionGeometry.xy, off = along.mul(p.x.mul(long)).add(vec2(along.y.negate(), along.x).mul(p.y.mul(grown)));
      const place = middle.add(this.right.mul(off.x)).add(this.up.mul(off.y));
      return age.lessThan(0).or(t.greaterThanEqual(1)).or(from.w.equal(0)).select(NOWHERE, place);
    })();
    const seeds = varying(own.zw) as unknown as V2, kinds = varying(vec3(clot, mist, t)) as unknown as V3, q = uv().mul(2).sub(1), r = dot(q, q);
    const centre = varying(flown(from.xyz as V3, speed.xyz as V3, max(age, 0) as F)) as unknown as V3, glow = varying(through(centre)) as unknown as F, near = varying(smoothstep(0.8, 2.6, centre.distance(cameraPosition))) as unknown as F;
    const shear = q.mul(vec2(0.059, 0.096)), tear = texture(noiseTexture(), seeds.add(shear)).g, grains = texture(noiseTexture(), seeds.yx.mul(3.1).add(shear.mul(1.3)).add(kinds.z.mul(0.03))).b, mixed = tear.mul(0.55).add(grains.mul(0.45));
    const roll = smoothstep(1, 0.06, r), fleck = smoothstep(0.36, 0.68, mixed.add(roll.mul(0.12)).sub(kinds.z.mul(0.10))), fades = smoothstep(0, 0.08, kinds.z).mul(smoothstep(1, 0.62, kinds.z));
    const drop = roll.mul(0.85), clotted = smoothstep(1, 0, r).mul(fleck.mul(0.8).add(0.2)).mul(0.46), misted = roll.mul(roll).mul(mixed.mul(0.7).add(0.3)).mul(0.13);
    m.colorNode = white.mul(mix(1.0, mixed.mul(0.7).add(0.62).sub(q.y.mul(0.06)), kinds.x)).add(sunColour.mul(underClouds).mul(glow).mul(mix(0.12, 0.05, kinds.x)));
    m.opacityNode = mix(mix(drop, clotted, kinds.x), misted, kinds.y).mul(fades).mul(near);
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 4; return mesh;
  }
}
