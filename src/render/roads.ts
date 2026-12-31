// SPDX-License-Identifier: GPL-3.0-or-later
/** Draws every road, junction and lot as one mesh, with the lines painted by the shader. */
import * as THREE from 'three/webgpu';
import { abs, attribute, clamp, distance, dot, float, Fn, fract, fwidth, If, max, min, mix, normalize, positionWorld, reflect, cameraPosition, pow, smoothstep, step, texture, varying, vec2, vec3 } from 'three/tsl';
import { LINED, ZONE } from '../roads/corners.ts';
import { ambient, damp, daylight, hazed, lit, pools, rings, sky, sunColour, sunlight, toSun, wet, type F, type V2, type V3 } from './light';
import { glints } from './lamps';
import { noiseTexture } from './noise';
import { shared } from './shared.ts';
import { siteSand, swept } from './traces';

/** How much of the winter's sand lies about on the streets, 0 to 1. */
export const dirt = shared(0.8);

/** A bicycle in white from its right side, upright, as it is painted on a path; the game's shape. */
function bicycle(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128; const g = c.getContext('2d')!, x = (n: number) => 64 + n * 60, y = (n: number) => 64 - n * 62; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#fff'; g.lineWidth = 6;
  for (const hub of [-0.5, 0.5]) { g.beginPath(); g.ellipse(x(hub), y(-0.22), 0.29 * 60, 0.29 * 62, 0, 0, 7); g.stroke(); }
  for (const [a, b, p, q] of [[-0.5, -0.22, -0.08, -0.22], [-0.5, -0.22, -0.21, 0.22], [-0.08, -0.22, -0.25, 0.36], [-0.08, -0.22, 0.32, 0.22], [-0.21, 0.22, 0.32, 0.22], [0.5, -0.22, 0.27, 0.44], [0.27, 0.44, 0.42, 0.46], [-0.36, 0.37, -0.15, 0.37]] as const) { g.beginPath(); g.moveTo(x(a), y(b)); g.lineTo(x(p), y(q)); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; return t;
}

/** What roads, yards and lots are made of, by the `ZONE` of each corner. */
export function pavedMaterial(earth: () => V3, lawn: () => V3): THREE.Material {
  const lie = varying(attribute<'vec4'>('lie', 'vec4')), make = varying(attribute<'vec4'>('make', 'vec4')), noise = noiseTexture();
  const at = positionWorld.xz as V2, across = lie.x, along = lie.y, togo = lie.z, half = lie.w, zone = make.x, paint = make.y;
  const is = (z: number) => step(abs(zone.sub(z)), 0.5) as F;
  const n = (m: number) => texture(noise, at.div(m));
  /** Share of the pixel a line covers, true to its width however thin it gets. */
  const line = (off: F, wide: number | F): F => { const px = max(fwidth(off), 0.0001), w = (typeof wide === 'number' ? float(wide) : wide) as F; return clamp(w.mul(0.5).add(px.mul(0.5)).sub(abs(off)).div(px), 0, 1).mul(min(w.div(px), 1)) as F; };
  const dash = (on: number, every: number): F => { const px = max(fwidth(along), 0.0001), u = fract(along.div(every)).mul(every); const sharp = clamp(u.div(px).add(0.5), 0, 1).mul(clamp(float(on).sub(u).div(px).add(0.5), 0, 1)); return mix(sharp, float(on / every), smoothstep(every * 0.3, every * 0.8, px)) as F; };

  const coarse = n(23).r, patches = n(61).a, fine = n(5.3).g, grain = n(0.9).b;
  const track = smoothstep(0.55, 0, abs(abs(abs(across).sub(half.mul(0.5))).sub(0.75))).mul(step(0.1, half));
  const asphalt = vec3(0.205, 0.200, 0.190).mul(coarse.mul(0.16).add(0.92)).mul(patches.mul(0.12).add(0.94)).mul(fine.mul(0.10).add(0.95)).mul(grain.mul(0.34).add(0.83)).mul(float(1).sub(track.mul(0.085)));
  const joint = clamp(float(0.009).sub(abs(fract(along.add(0.5)).sub(0.5))).div(max(fwidth(along), 0.004)).add(0.5), 0, 1).mul(min(float(0.018).div(fwidth(along)), 1));
  const granite = vec3(0.335, 0.325, 0.310).mul(grain.mul(0.3).add(0.85)).mul(mix(1, 0.80, joint));
  const footway = vec3(0.272, 0.262, 0.245).mul(coarse.mul(0.14).add(0.93)).mul(grain.mul(0.26).add(0.87));
  // The cycling half of a path: red asphalt, a white line beside it, and a bicycle each way in every stretch.
  const cycled = step(0.5, paint), riding = smoothstep(0, max(fwidth(across), 0.002), across).mul(cycled), ahead = step(paint.mul(0.5), across);
  const off = fract(along.div(24).add(ahead.oneMinus().mul(0.5))).sub(0.5).mul(24), beside = across.sub(paint.mul(mix(0.25, 0.75, ahead))), facing = ahead.mul(2).sub(1);
  const symbol = texture(bicycle(), vec2(beside.mul(facing).div(0.92).add(0.5), off.mul(facing).div(1.4).add(0.5)) as V2).r.mul(step(abs(off), 0.7)).mul(step(abs(beside), 0.46)).mul(riding);
  const red = vec3(0.190, 0.128, 0.112).mul(coarse.mul(0.14).add(0.93)).mul(grain.mul(0.40).add(0.80));
  const gravel = vec3(0.335, 0.292, 0.232).mul(n(3.1).g.mul(0.3).add(0.85)).mul(grain.mul(0.7).add(0.65)).mul(float(1).sub(track.mul(-0.10)));

  const start = make.z.mul(4.6).add(0.6), finish = make.w.mul(4.6).add(0.6);
  const between = step(start, along).mul(step(finish, togo));
  const two = step(1.5, paint), four = step(3.5, paint), country = step(2.5, paint).mul(float(1).sub(four));
  let lines = line(across as F, 0.12).mul(dash(3, 9)).mul(two).mul(float(1).sub(four)) as F;
  lines = max(lines, line(abs(across).sub(half.sub(0.35)) as F, 0.1).mul(country)) as F;
  lines = max(lines, line(abs(across).sub(0.12) as F, 0.1).mul(four)) as F;
  lines = max(lines, line(abs(across).sub(half.mul(0.5)) as F, 0.12).mul(dash(3, 9)).mul(four)) as F;
  lines = lines.mul(between) as F;
  // Crossings: bars half a metre wide, the walker's way 3 m deep.
  const band = (from: F, on: F) => { const px = max(fwidth(from), 0.0001); return clamp(from.sub(0.9).div(px).add(0.5), 0, 1).mul(clamp(float(3.9).sub(from).div(px).add(0.5), 0, 1)).mul(on); };
  const px = max(fwidth(across), 0.0001), stripes = clamp(float(0.25).sub(abs(fract(across.add(0.5)).sub(0.5))).div(px).add(0.5), 0, 1);
  const bars = mix(stripes, 0.5, smoothstep(0.35, 0.8, px)).mul(step(abs(across), half.sub(0.25)));
  const crossing = max(band(along as F, make.z as F), band(togo as F, make.w as F)).mul(bars);
  const worn = n(1.7).g.mul(0.55).add(n(0.7).b.mul(0.45)), painted = max(lines, crossing).mul(smoothstep(0.16, 0.42, worn).mul(0.35).add(0.62));

  let colour = mix(asphalt, vec3(0.66, 0.66, 0.64), painted) as V3;
  colour = mix(colour, granite, is(ZONE.kerb)) as V3;
  colour = mix(colour, mix(mix(footway, red, riding), vec3(0.62, 0.62, 0.60), max(line(across as F, 0.1).mul(cycled), symbol).mul(worn.mul(0.25).add(0.75))), is(ZONE.walk)) as V3;
  colour = mix(colour, gravel, is(ZONE.gravel)) as V3;
  colour = mix(colour, vec3(0.36, 0.35, 0.325).mul(coarse.mul(0.16).add(0.90)).mul(grain.mul(0.22).add(0.89)), is(ZONE.concrete)) as V3;
  // The simulation's lines say which they are: 3 a metre in four, 4 three metres in twelve. Between their dashes is road.
  const dashed = mix(mix(float(1), dash(1, 4), step(2.5, paint)), dash(3, 12), step(3.5, paint));
  colour = mix(colour, mix(asphalt, vec3(0.62, 0.62, 0.60).mul(worn.mul(0.25).add(0.80)), dashed), is(ZONE.paint)) as V3;
  // Sand lies along the kerb, between the lanes and between the wheels, but not where a sweeper has been; there it is damp for a while.
  const paving = float(1).sub(max(max(is(ZONE.gravel), is(ZONE.lawn)), is(ZONE.bank))), clean = swept(at.add(vec2(grain, fine).sub(0.5).mul(0.3)) as V2).mul(paving), street = max(is(ZONE.asphalt), is(ZONE.paint)), grit = siteSand(at).mul(paving).toVar(), edge = half.sub(abs(across));
  const lies = mix(0.3, smoothstep(0.1, 1.5, edge.add(coarse.mul(1.6)).sub(0.5)).oneMinus().mul(0.95).add(0.16), step(0.1, half)), sand = clamp(lies.mul(grit.add(dirt)).mul(fine.mul(1.3).add(0.35)), 0, 1).mul(0.75).mul(street).mul(max(step(0, edge), step(half, 0.1))).mul(clean.x.oneMinus());
  colour = mix(colour, vec3(0.300, 0.250, 0.180).mul(grain.mul(0.8).add(0.6)), sand) as V3;
  // What building sites lose there is yellower.
  colour = mix(colour, vec3(0.36, 0.27, 0.16).mul(grain.mul(0.5).add(0.75)), grit.mul(mix(smoothstep(0.15, 0.65, coarse).mul(0.8), 0.55, street)).mul(clean.x.oneMinus())) as V3;
  colour = mix(colour, vec3(1.03, 1, 0.95).mul(dot(colour, vec3(0.3, 0.6, 0.1))), clean.y.mul(0.85)).mul(clean.y.mul(-0.35).add(1)) as V3;
  colour = mix(colour, lawn(), is(ZONE.lawn)) as V3;
  colour = mix(colour, earth(), is(ZONE.bank)) as V3;
  const normal = normalize(varying(attribute<'vec3'>('normal', 'vec3'))) as V3, view = normalize(cameraPosition.sub(positionWorld)) as V3;
  const sun = sunlight(), paved = float(1).sub(max(max(is(ZONE.lawn), is(ZONE.bank)), is(ZONE.gravel))), lined = step(abs(zone.sub(LINED)), 0.1), open = lined.oneMinus();
  // Rain stands in the hollows of level paving and, where there is a kerb, along it (`fr_asphalt` in road_surface_finnish.gdshaderinc).
  const gutter = smoothstep(0.60, 0.10, half.sub(abs(across)).add(patches.sub(0.5).mul(0.5))).mul(step(0.1, half)).mul(is(ZONE.asphalt)).mul(country.oneMinus()), even = (m: number) => texture(noise, at.div(m)).bias(float(2)), hollow = even(19).r.mul(0.6).add(even(7.3).r.mul(0.4)).add(grain.sub(0.5).mul(0.03)).add(gutter.mul(0.20)).add(track.mul(0.04));
  const pool = smoothstep(0.60, 0.72, hollow.sub(pools.oneMinus().mul(0.35))).mul(smoothstep(0, 0.25, pools)).mul(smoothstep(0.994, 0.9985, normal.y)).mul(paved).mul(is(ZONE.kerb).oneMinus()).mul(open).toVar() as unknown as F;
  const soaked = damp(normal.y as F, 0.9).mul(open).toVar() as unknown as F, film = soaked.mul(paved); colour = colour.mul(float(1).sub(soaked.mul(0.45))).mul(float(1).sub(pool.mul(0.35))) as V3;
  const wetly = Fn(([under]: [V3]) => {
    const seen = under.toVar();
    If(wet.greaterThan(0), () => {
      const ring = rings(at).mul(smoothstep(22, 9, distance(positionWorld, cameraPosition))).toVar(), rough = mix(mix(0.62, 0.30, soaked), 0.10, pool), tilt = vec2(grain, fine).sub(0.5).mul(pool.oneMinus().mul(0.10)).add(ring.xy.mul(pool).mul(1.1));
      const face = normalize(normal.add(vec3(tilt.x, 0, tilt.y))).toVar() as unknown as V3, back = reflect(view.negate(), face).toVar(), share = pow(float(1).sub(max(dot(face, view), 0)), 5).mul(mix(0.30, 0.98, pool)).add(0.02).mul(film).toVar();
      // What stands about hides the lowest sky, from a rough film more than from still water. Clouds that are not in it take its blue.
      const clear = sky(vec3(back.x, max(back.y, 0.02), back.z) as V3).toVar(), above = mix(clear, vec3(dot(clear, vec3(0.3, 0.5, 0.2))), 0.75).toVar(), hidden = smoothstep(0, mix(0.35, 0.16, pool), back.y).mul(0.75).add(0.25), glare = pow(max(dot(back, toSun), 0), mix(60, 1400, pool)).mul(mix(0.5, 9, pool)).mul(sun);
      seen.assign(mix(seen, above.mul(hidden).div(above.mul(0.3).add(1)), share).add(sunColour.mul(glare).mul(share)).add(glints(face, view, rough as F).mul(film)).add(ring.z.mul(pool).mul(0.16).mul(daylight)));
    });
    return seen;
  }) as unknown as (under: V3) => V3;
  const sheen = pow(float(1).sub(max(dot(normal, view), 0)), 5).mul(mix(is(ZONE.asphalt).mul(0.12), 0.5, clean.y)).mul(film.oneMinus());
  const m = new THREE.MeshBasicNodeMaterial();
  // In a tunnel no sun, less of the sky, and a lamp in the ceiling every ten metres.
  const apart = abs(fract(lie.x.div(10)).sub(0.5)).mul(10), lamps = lined.mul(step(0, lie.y)), ceiling = step(normal.y, -0.5);
  const strip = clamp(float(0.6).sub(apart).div(max(fwidth(lie.x), 0.0001)).add(0.5), 0, 1).mul(ceiling).mul(3), glow = apart.div(2.5).pow(2).negate().exp().mul(clamp(lie.y.div(4.5), 0, 1)).mul(ceiling.oneMinus()).mul(0.45);
  const lamplight = vec3(1, 0.79, 0.48).mul(mix(colour, vec3(1), ceiling)).mul(strip.add(glow)).mul(lamps);
  const shown = wetly(lit(colour, normal, sun.mul(open) as F, lined.mul(-0.4).add(1) as F)).add(lamplight);
  m.colorNode = hazed(mix(shown, ambient(vec3(1) as V3, reflect(view.negate(), normal) as V3, float(0) as F), sheen) as V3);
  // The ground lies a hand's breadth below; far away that is less than the depth buffer can tell.
  m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -6;
  return m;
}
