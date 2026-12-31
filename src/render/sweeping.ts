// SPDX-License-Identifier: GPL-3.0-or-later
/** A street sweeper's brushes: how the discs, arms and hoses of its near model move, and the grit, dust and water about them. */
import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, clamp, cos, cross, dot, exp, float, floor, fract, max, mix, normalize, positionGeometry, sin, smoothstep, step, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { hazed, lit, sunlight, type F, type V2, type V3 } from './light';

/** Of the near model, its front along +z: each disc's middle and axis, the left one first, and from where along the car the arms and the hoses lift. */
export interface Brushes { middles: readonly (readonly number[])[]; axes: readonly (readonly number[])[]; roots: readonly number[] }
/** Its parts; a tip bends out along the ground that is less than this over it, and hangs free of it when lifted so far. */
const DISC = 12, ARM = 14, HOSES = 16, LAST = 17, BRISTLE = 11, GROUND = 0.004, FREE = 0.07;

/** Moves a point or a direction of the discs, turned by an angle and lifted some metres, and what carries them. */
export function brushed({ middles, axes, roots }: Brushes, angle: F, lift: F): (v: V3, part: F, turnOnly: boolean) => V3 {
  const pick = (left: V3, right: V3, part: F) => mix(right, left, step(part.mod(2), 0.5)) as V3, at = (v: readonly number[]) => vec3(v[0]!, v[1]!, v[2]!) as V3;
  return (v, part, turnOnly) => {
    const own = attribute<'vec4'>('ids', 'vec4').z.mul(255), middle = pick(at(middles[0]!), at(middles[1]!), part), axis = pick(at(axes[0]!), at(axes[1]!), part), turn = angle.mul(mix(1, -1, step(part.mod(2), 0.5))), c = cos(turn), s = sin(turn);
    const from = turnOnly ? v : v.sub(middle) as V3, round = from.mul(c).add(cross(axis, from).mul(s)).add(axis.mul(dot(axis, from)).mul(float(1).sub(c))) as V3, disc = step(DISC - 0.5, part).mul(step(part, ARM - 0.5)), carries = step(ARM - 0.5, part).mul(step(part, LAST + 0.5));
    if (turnOnly) return mix(v, round, disc) as V3;
    // The model has the bristles pressed. Free of the ground they hang straighter and a little longer.
    const along = dot(round, axis), down = clamp(along.negate().div(middle.y), 0, 1.2).mul(smoothstep(0, FREE, lift)), hanging = round.sub(axis.mul(along)).mul(float(1).sub(down.mul(down).mul(0.26))).add(axis.mul(along.mul(down.mul(0.06).add(1)))), arm = mix(round, hanging, step(abs(own.sub(BRISTLE)), 0.5));
    // The arm's links swing up about their root and keep what they carry level.
    const root = mix(roots[0]!, roots[1]!, step(HOSES - 0.5, part)), share = clamp(v.z.sub(root).div(max(middle.z.sub(root), 0.01)), 0, 1);
    return mix(v.add(vec3(0, lift.mul(share).mul(carries), 0)), middle.add(arm).add(vec3(0, lift, 0)), disc) as V3;
  };
}
/** Bends bristles that would reach through the ground out along it, once the body has moved. */
export function pressed({ middles }: Brushes, body: (v: V3) => V3): (v: V3) => V3 {
  return v => {
    const p = body(v), own = attribute<'vec4'>('ids', 'vec4').mul(255), under = max(float(GROUND).sub(p.y), 0).mul(step(abs(own.z.sub(BRISTLE)), 0.5)), left = step(own.x.mod(2), 0.5), out = p.xz.sub(mix(vec2(middles[1]![0]!, middles[1]![2]!), vec2(middles[0]![0]!, middles[0]![2]!), left)), way = out.div(max(out.length(), 0.01)).mul(under).mul(0.9);
    return p.add(vec3(way.x, under, way.y)) as V3;
  };
}

/** Pieces of each kind; the right brush's middle and reach, and a nozzle before it, with the nose along -z; how fast the clouds follow what is swept, 1/s. */
const GRIT = 1100, DUST = 60, WATER = 150, BRUSH = [0.475, -1.846, 0.45] as const, NOZZLE = [0.495, 0.345, -2.146] as const, RATE = 5;

/** What the brushes throw about. A piece lives by its numbers and the clock alone, so nothing is worked out for it here. */
export class BrushSpray {
  readonly mesh: THREE.Mesh; /** The machine's place. */ private readonly on = uniform(new THREE.Matrix4()); private readonly state = uniform(new THREE.Vector3()); /** The machine's way, m/s. */ private readonly speed = uniform(new THREE.Vector3());
  constructor() {
    const g = new THREE.InstancedBufferGeometry(), count = GRIT + DUST + WATER, numbers = new Float32Array(count * 3), m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }), { state, speed, on } = this;
    for (let i = 0; i < count; i++) { numbers[i * 3] = (i * 0.754878 + 0.11) % 1; numbers[i * 3 + 1] = (i * 0.56984 + 0.37) % 1; numbers[i * 3 + 2] = i < GRIT ? 0 : i < GRIT + DUST ? 1 : 2; }
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('number', new THREE.InstancedBufferAttribute(numbers, 3)); g.instanceCount = count;
    const own = attribute<'vec3'>('number', 'vec3'), grit = step(own.z, 0.5), dust = step(abs(own.z.sub(1)), 0.5), water = step(1.5, own.z), random = (seed: F): F => fract(sin(seed.mul(127.1)).mul(43758.5453)) as F, dirt = state.x, corner = positionGeometry.xy;
    const life = grit.mul(mix(0.35, 0.75, own.y)).add(dust.mul(mix(0.9, 1.7, own.y))).add(water.mul(mix(0.1, 0.17, own.y))), turns = state.z.div(life).add(own.x.mul(13)), age = fract(turns), t = age.mul(life).toVar(), born = floor(turns).mod(977);
    const a = random(own.x.mul(7).add(born.mul(0.37)) as F).toVar(), b = random(own.y.mul(11).add(born.mul(0.61)) as F).toVar(), c = random(own.x.add(own.y).mul(5).add(born.mul(0.83)) as F).toVar(), side = step(0.5, fract(own.x.mul(16))).mul(2).sub(1), round = mix(-0.35, 2, a), rc = cos(round), rs = sin(round);
    const rim = vec3(rc.mul(BRUSH[2]).add(BRUSH[0]), 0.03, rs.mul(-BRUSH[2]).add(BRUSH[1])), way = vec3(rs.negate(), 0, rc.negate()), out = vec3(rc, 0, rs.negate()), slowed = float(1).sub(exp(t.mul(-2.2))), nozzle = vec3(...NOZZLE);
    // Grit is drawn out along its flight, as the eye sees it.
    const thrown = way.mul(mix(0.9, 3.4, b)).add(out.mul(mix(0.1, 1.9, c))).add(vec3(0, mix(0.5, 2.7, a.mul(c)), 0)), fallen = thrown.mul(t).sub(vec3(0, t.mul(t).mul(4.9), 0)).toVar(), flies = thrown.sub(vec3(0, t.mul(9.8), 0)).mul(step(0, fallen.y)).mul(grit), flight = vec3(flies.x.mul(side), flies.y, flies.z);
    const cloud = way.mul(0.55).add(out.mul(0.35)).mul(slowed).add(vec3(0, slowed.mul(b).mul(0.38).add(t.mul(0.1)).add(0.05), 0)), jet = vec3(mix(-0.42, 0.42, a).add(BRUSH[0]), 0, mix(-0.16, 0.1, b).add(BRUSH[1] - 0.45)).sub(nozzle).mul(age);
    const moved = vec3(fallen.x, max(fallen.y, 0), fallen.z).mul(grit).add(cloud.mul(dust)).add(jet.mul(water)), start = mix(rim, nozzle, water), at = start.add(moved), carried = grit.mul(0.8).add(dust.mul(0.25).mul(slowed).div(max(t, 0.01))).add(water);
    const strong = grit.mul(step(0.02, dirt)).mul(step(random(own.y.mul(3).add(born) as F), dirt)).mul(float(1).sub(smoothstep(0.9, 1, age))).add(dust.mul(0.65).mul(dirt).mul(smoothstep(0, 0.15, age)).mul(float(1).sub(age)).mul(mix(0.5, 1, c))).add(water.mul(0.5).mul(state.y));
    // The model's front is along +z.
    const world = (v: V3, w: number) => on.mul(vec4(v.x.negate(), v.y, v.z.negate(), w)).xyz as V3, middle = world(vec3(at.x.mul(side), at.y, at.z) as V3, 1).sub(speed.mul(t).mul(float(1).sub(carried))), to = cameraPosition.sub(middle), far = to.length(), eye = to.div(max(far, 0.01)) as V3, right = normalize(cross(vec3(0, 1, 0), eye)) as V3, up = cross(eye, right) as V3;
    const speck = mix(0.0028, 0.0075, b.mul(b)), puff = mix(0.13, 0.7, slowed).mul(mix(0.7, 1.2, c)), drop = mix(0.012, 0.03, c), size = vec2(speck, speck).mul(grit).add(vec2(puff, puff.mul(0.7)).mul(dust)).add(vec2(0.0022, drop).mul(water)).toVar();
    // Never thinner than a pixel or so: it fades instead.
    const least = far.mul(0.0009).mul(float(1).sub(dust)), shows = strong.mul(clamp(size.x.div(max(least, 1e-5)), 0.15, 1)), wide = max(size, vec2(least)).mul(step(0.0031, shows)), heads = world(flight as V3, 0), along = vec2(dot(heads, right), dot(heads, up)), pace = along.length(), line = mix(vec2(0, 1), along.div(max(pace, 0.001)), step(0.05, pace)), long = wide.y.add(pace.mul(0.008).mul(step(0.0031, shows)));
    const flat = vec2(line.y, line.x.negate()).mul(corner.x.mul(wide.x)).add(line.mul(corner.y.mul(long))); m.positionNode = middle.add(right.mul(flat.x)).add(up.mul(flat.y));
    const q = varying(corner) as unknown as V2, kind = varying(own.z), shade = varying(mix(0.55, 1.35, c)), seen = varying(shows), soft = max(float(1).sub(dot(q, q)), 0), isDust = step(abs(kind.sub(1)), 0.5), isWater = step(1.5, kind), lumps = sin(q.x.mul(4.1).add(shade.mul(40))).mul(0.25).add(sin(q.y.mul(5.3).sub(q.x.mul(2.7)).add(shade.mul(71))).mul(0.25)).add(0.6);
    const tone = mix(mix(vec3(0.27, 0.215, 0.145).mul(shade).mul(shade), vec3(0.48, 0.419, 0.328), isDust), vec3(0.75, 0.8, 0.84), isWater) as V3; m.colorNode = hazed(lit(tone, vec3(0, 1, 0) as V3, sunlight()));
    // Grit is a chip with corners.
    m.opacityNode = seen.mul(mix(mix(step(abs(q.x).mul(0.7).add(abs(q.y)), 0.8), soft.mul(soft).mul(lumps), isDust), soft, isWater));
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; this.mesh.visible = false;
  }
  stop(): void { this.state.value.x = this.state.value.y = 0; this.mesh.visible = false; }
  /** `dirt`: how much the brushes meet; `wet`: the water is on. */
  follow(seconds: number, on: THREE.Matrix4, vx: number, vz: number, dirt: number, wet: boolean): void {
    const { state: { value: s }, mesh } = this, t = 1 - Math.exp(-RATE * seconds); s.x += (dirt - s.x) * t; s.y += ((wet ? 1 : 0) - s.y) * t; s.z = (s.z + seconds) % 600; mesh.visible = s.x > 0.01 || s.y > 0.01; if (!mesh.visible) return;
    this.on.value.copy(on); this.speed.value.set(vx, 0, vz);
  }
}
