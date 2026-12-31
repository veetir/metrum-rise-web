// SPDX-License-Identifier: GPL-3.0-or-later
/** What the near model of a vehicle is made of: grain, dust and shine from the place on the model, without a picture. Detail finer than a pixel fades out. */
import { abs, atan, clamp, cos, cross, dFdx, dFdy, dot, float, Fn, floor, fract, If, length, max, min, mix, normalize, sign, sin, smoothstep, step, vec3, vec4 } from 'three/tsl';
import { Vector3 } from 'three/webgpu';
import type { F, V3 } from './light';
import { shared } from './shared.ts';

/** How dirty the driven vehicle is, 0 to 1, with what, and while it is washed the metres behind its middle up to which it is clean. */
export const soiled = { level: shared(0.15), tint: shared(new Vector3(0.17, 0.145, 0.115)), washed: shared(-100) };
const TAU = Math.PI * 2;
const KIND = { rubber: 1, metal: 2, paint: 3, plastic: 4, cloth: 5, lens: 6, reflector: 7, skin: 8, /** A working machine's: paint whose dirt is in its picture, black painted steel, brushes, hoses. */ workPaint: 9, blackSteel: 10, bristle: 11, hose: 12 } as const;

const hash = (q: V3): F => { const p = fract(q.mul(0.1031)), r = p.add(dot(p, p.zyx.add(31.32))); return fract(r.x.add(r.y).mul(r.z)) as F; };
const noise = Fn(([p]: [V3]) => {
  const i = floor(p).toVar(), s = fract(p).toVar(), f = s.mul(s).mul(float(3).sub(s.mul(2))).toVar(), at = (x: number, y: number, z: number) => hash(i.add(vec3(x, y, z)) as V3);
  const z = mix(vec4(at(0, 0, 0), at(1, 0, 0), at(0, 1, 0), at(1, 1, 0)), vec4(at(0, 0, 1), at(1, 0, 1), at(0, 1, 1), at(1, 1, 1)), f.z), y = mix(z.xz, z.yw, f.x);
  return mix(y.x, y.y, f.y);
}) as unknown as (p: V3) => F;

export interface Made { colour: V3; rough: F; metal: F; shade: F; normal: V3 }
/** `kind` of stuff at `p` on the model, `w` from the wheel's middle, `n` its normal there; `at` is the place in the world. */
export function stuff(kind: F, p: V3, n: V3, w: V3, at: V3, from: Made): Made {
  const colour = from.colour.toVar(), rough = from.rough.toVar(), metal = from.metal.toVar(), shade = from.shade.toVar(), height = float(0).toVar(), dust = soiled.tint;
  const pixel = max(max(length(dFdx(at)), length(dFdy(at))), 1e-6).toVar(), seen = (size: number) => smoothstep(1, 2.5, float(size).div(pixel)), is = (k: number) => abs(kind.sub(k)).lessThan(0.5);
  const broad = noise(p.mul(3.1) as V3).toVar(), mid = noise(p.mul(17) as V3).toVar();
  const left = smoothstep(-0.12, 0.12, p.z.negate().sub(soiled.washed).add(mid.sub(0.5).mul(0.3))).toVar();
  // Thrown up from below.
  const dirt = smoothstep(1.05, 0.3, p.y.add(broad.sub(0.5).mul(0.45))).mul(mid.mul(0.45).add(0.55)).mul(smoothstep(0, 0.35, soiled.level)).mul(left).toVar(), r = length(w.yz).toVar(), turn = atan(w.y, w.z);
  If(is(KIND.rubber), () => {
    const across = abs(w.x), tread = smoothstep(0.335, 0.342, r).toVar(), rib = floor(across.div(0.036)), cut = abs(fract(turn.mul(60 / TAU).add(rib.mul(0.5)).add(across.mul(9))).sub(0.5));
    const groove = float(1).sub(smoothstep(0.05, 0.11, cut)).mul(tread).mul(seen(0.009)).toVar(), wall = float(1).sub(tread);
    const rings = smoothstep(0.6, 1, cos(r.sub(0.24).mul(TAU / 0.021))).mul(float(1).sub(smoothstep(0.004, 0.02, min(abs(r.sub(0.243)), abs(r.sub(0.318))))));
    const marks = step(0.45, hash(vec3(floor(turn.mul(90 / TAU)), 3, 7) as V3)).mul(step(0.28, fract(turn.mul(90 / TAU)))).mul(step(0.272, r)).mul(step(r, 0.292)).mul(step(0.35, fract(turn.mul(3 / TAU).add(0.1)))).toVar();
    height.assign(groove.mul(-0.004).add(wall.mul(seen(0.006)).mul(rings.mul(0.0012).add(marks.mul(0.0007)))));
    colour.assign(mix(vec3(0.03, 0.03, 0.031), vec3(0.052, 0.05, 0.047), mid).mul(float(1).sub(groove.mul(0.65))).add(wall.mul(marks).mul(seen(0.006)).mul(0.012)));
    colour.assign(mix(colour, dust, mix(broad.mul(0.32).add(0.14), 0.3, tread).mul(mid.mul(0.4).add(0.6)).mul(float(1).sub(groove)))); rough.assign(mid.mul(0.14).add(0.8)); shade.mulAssign(float(1).sub(groove.mul(0.5)));
  }).ElseIf(is(KIND.metal), () => {
    // Drawn along the car, or round the wheel.
    const wheel = step(0.0001, r).toVar(), along = mix(p.mul(vec3(700, 700, 14)), vec3(r.mul(900), turn.mul(6), w.x.mul(60)), wheel), streak = mix(0.5, noise(along as V3), seen(0.0022)).toVar();
    rough.assign(clamp(streak.mul(0.16).add(mid.mul(0.14)).add(0.3), 0.05, 1)); colour.mulAssign(streak.mul(0.14).add(broad.mul(0.1)).add(0.8)); height.assign(streak.mul(0.00006));
    // Brake dust gathers in the hollows.
    const dusty = clamp(smoothstep(0.112, 0.062, abs(w.x)).mul(0.55).add(broad.sub(0.5).mul(0.25)).add(0.2), 0, 0.85).mul(wheel).toVar();
    colour.assign(mix(colour, vec3(0.055, 0.048, 0.042), dusty)); metal.mulAssign(float(1).sub(dusty.mul(0.75))); rough.assign(mix(rough, 0.85, dusty));
  }).ElseIf(is(KIND.paint), () => {
    // The sheet is not dead flat, and lacquer has a fine skin.
    height.assign(noise(p.mul(2.3) as V3).mul(0.0009).add(noise(p.mul(420) as V3).mul(0.00001).mul(seen(0.0024))));
    const film = dirt.mul(0.62).mul(smoothstep(0.95, 0.35, p.y)).add(mid.mul(0.05)).toVar(); colour.assign(mix(colour.mul(broad.mul(0.1).add(0.94)), dust, film)); rough.assign(mix(rough.sub(0.06).add(mid.mul(0.1)), 0.82, clamp(film.mul(1.3), 0, 1)));
  }).ElseIf(is(KIND.plastic), () => {
    // Black trim greys in the sun.
    height.assign(noise(p.mul(620) as V3).mul(seen(0.0016)).mul(0.00016)); colour.assign(mix(colour.mul(broad.mul(0.35).add(0.9)).add(max(n.y, 0).mul(0.01)), dust, dirt.mul(0.45))); rough.assign(mid.mul(0.18).add(dirt.mul(0.12)).add(0.58));
  }).ElseIf(is(KIND.cloth), () => {
    const thread = p.mul(420), weave = sin(thread.x.add(thread.y)).mul(sin(thread.z.sub(thread.y))).mul(seen(0.012)).toVar();
    height.assign(weave.mul(0.00025)); colour.mulAssign(broad.mul(0.3).add(mid.sub(0.5).mul(0.12)).add(weave.mul(0.1)).add(0.82)); rough.assign(0.92);
  }).ElseIf(is(KIND.lens), () => {
    // Moulded flutes, with a darker square grid behind them.
    const flutes = cos(p.x.mul(TAU / 0.014)).toVar(), rows = cos(p.y.mul(TAU / 0.024)).toVar(), near = seen(0.01).toVar(); height.assign(near.mul(flutes.mul(0.0009).add(rows.mul(0.0006))));
    colour.mulAssign(mix(0.72, smoothstep(-0.9, 0.2, flutes).mul(smoothstep(-0.95, 0, rows)).mul(0.3).add(flutes.mul(0.14)).add(0.5), near)); rough.assign(0.12);
  }).ElseIf(is(KIND.reflector), () => { height.assign(cos(p.x.mul(TAU / 0.018)).mul(seen(0.018)).mul(0.0006)); colour.mulAssign(0.92); rough.assign(0.22); })
    .ElseIf(is(KIND.skin), () => { colour.mulAssign(mid.mul(0.14).add(0.92)); rough.assign(0.62); })
    .ElseIf(is(KIND.workPaint), () => {
      // Scoured dull, with fine lines where water ran down the upright sheets.
      const upright = float(1).sub(smoothstep(0.3, 0.7, abs(n.y))), line = noise(p.mul(vec3(150, 5, 150)) as V3), drip = upright.mul(smoothstep(0.66, 0.92, line)).mul(smoothstep(0.35, 0.75, noise(p.mul(vec3(7, 2, 7)) as V3))).mul(seen(0.007));
      const speck = smoothstep(0.76, 0.9, noise(p.mul(95) as V3)).mul(smoothstep(1.6, 0.9, p.y)).mul(seen(0.01)), film = clamp(drip.mul(0.3).add(speck.mul(0.45)).add(mid.mul(0.07)).add(dirt.mul(0.55).mul(smoothstep(1, 0.45, p.y))), 0, 0.7).toVar();
      colour.assign(mix(colour.mul(broad.mul(0.08).add(0.95)), dust.mul(0.8), film)); rough.assign(clamp(rough.add(mid.mul(0.08)).add(film.mul(0.4)), 0, 1)); height.assign(noise(p.mul(2.3) as V3).mul(0.0009).add(noise(p.mul(260) as V3).mul(0.00005).mul(seen(0.0038))));
    }).ElseIf(is(KIND.blackSteel), () => {
      // Dust lies on what faces up, and stones have chipped the paint.
      const lies = smoothstep(0.5, 1, n.y).mul(broad.mul(0.8).add(0.4)).mul(0.3).add(0.05).mul(mid.mul(0.6).add(0.6)).toVar(), chip = smoothstep(0.8, 0.84, noise(p.mul(130) as V3)).mul(smoothstep(0.45, 0.62, broad)).mul(seen(0.006));
      colour.assign(mix(mix(colour, dust.mul(1.15), lies), vec3(0.2, 0.16, 0.13), chip.mul(0.8))); rough.assign(clamp(mid.mul(0.1).add(lies.mul(1.2)).add(0.48), 0, 1)); height.assign(noise(p.mul(190) as V3).mul(0.0001).mul(seen(0.005)));
    }).ElseIf(is(KIND.bristle), () => {
      // Dark in the thick of the brush, dusty at the tips.
      colour.mulAssign(smoothstep(0.27, 0.12, p.y).mul(0.45).add(0.62)); colour.assign(mix(colour, dust.mul(1.3), smoothstep(0.1, 0, p.y).mul(0.45))); rough.assign(0.75);
    }).ElseIf(is(KIND.hose), () => { colour.assign(mix(colour.mul(broad.mul(0.4).add(0.8)), dust, mid.mul(0.13).mul(smoothstep(0.2, 0.9, n.y)).add(0.05))); rough.assign(mid.mul(0.2).add(0.55)); });
  // What soft ground throws up: caked low down, climbing with the amount, spatter above that. Nothing of it gets inside.
  const thrown = smoothstep(0.25, 1, soiled.level).toVar(), inside = is(KIND.cloth).or(is(KIND.skin)).or(is(KIND.plastic).and(p.y.greaterThan(0.75)));
  If(thrown.greaterThan(0).and(inside.not()), () => {
    // Ragged at every size, and drawn out along the vehicle, the way it flew.
    const flown = p.mul(vec3(1, 1, 0.45)).toVar(), fine = noise(flown.mul(62) as V3).toVar(), finest = mix(0.5, noise(flown.mul(170) as V3), seen(0.006)).toVar(), line = mix(0.18, 0.92, thrown).toVar();
    const edge = p.y.add(broad.sub(0.5).mul(0.34)).add(noise(flown.mul(9) as V3).sub(0.5).mul(0.22)).add(mid.sub(0.5).mul(0.16)).add(fine.sub(0.5).mul(0.14)).add(finest.sub(0.5).mul(0.1)), caked = float(1).sub(smoothstep(line.sub(0.05), line.add(0.03), edge));
    // Spatter thins out upwards, and a thin film of the same lies under it.
    const reach = float(1).sub(smoothstep(line.sub(0.05), line.add(0.75), p.y.add(broad.sub(0.5).mul(0.3)))).mul(smoothstep(0, 0.5, thrown)).toVar(), drops = smoothstep(0, 0.05, fine.mul(0.45).add(finest.mul(0.55)).sub(mix(0.86, 0.56, reach))).mul(step(0.01, reach)), haze = reach.mul(reach).mul(0.35).mul(mid.mul(0.4).add(0.6));
    // Glass and lamps are wiped, more or less.
    const wiped = is(0).or(is(KIND.lens)).or(is(KIND.reflector)).select(float(0.45), float(0.94)), mud = max(max(caked.mul(finest.mul(0.1).add(0.9)), drops.mul(0.9)), haze).mul(smoothstep(0, 0.2, thrown)).mul(left).mul(wiped).toVar();
    colour.assign(mix(colour, dust.mul(mid.mul(0.28).add(finest.mul(0.28)).add(0.72)), mud)); rough.assign(mix(rough, 0.92, mud)); metal.mulAssign(float(1).sub(mud)); height.addAssign(mud.mul(0.0016).mul(fine.mul(0.6).add(finest.mul(0.4))).mul(seen(0.016)));
  });
  // The normal bent by a height in metres that varies over the surface.
  const normal = from.normal, dx = dFdx(at), dy = dFdy(at), a = cross(dy, normal), area = dot(dx, a), slope = sign(area).mul(dFdx(height).mul(a).add(dFdy(height).mul(cross(normal, dx))));
  return { colour: colour as unknown as V3, rough: rough as unknown as F, metal: metal as unknown as F, shade: shade as unknown as F, normal: normalize(max(abs(area), 1e-12).mul(normal).sub(slope)) as V3 };
}
