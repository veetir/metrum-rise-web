// SPDX-License-Identifier: GPL-3.0-or-later
/** The sky behind everything. Its clouds are marched into a picture of the whole dome, a strip a
 *  frame, so they cost the same little whatever is on the screen. Each picture is drawn from where the
 *  camera was when it was begun, and shifted by how far it has gone since. */
import * as THREE from 'three/webgpu';
import { HANDHELD } from '../ui/handheld.ts';
import { cameraPosition, float, fract, max, mix, normalize, positionWorld, sampler, screenCoordinate, smoothstep, texture, texture3D, uniform, uv, vec2, vec3, wgslFn, asin, dot, exp, select } from 'three/tsl';
import { HEAPS_M, HEAPS_TOP } from './heaps.ts';
import { bow, CLOUD_BASE, cloudCube, cloudLit, cloudMap, cloudShade, discs, heapMap, high, ice as iceShare, inMist, lowered, roof, sky, skyTurn, starlight, toSun, wind, type V2, type V3 } from './light';

const SIDE = HANDHELD ? 512 : 2048, STRIPS = 128;
export interface Sky { mesh: THREE.Mesh; /** Draws the next strip of clouds as seen from `eye`, or all of them. */ advance(renderer: THREE.WebGPURenderer, eye: THREE.Vector3, whole?: boolean): void }
/** Metres over the water that the sky lets the eye rise at most, so that it stays under the clouds; it slows down from `EASED` on. */
const EASED = 600, HIGHEST = 900;
export const risen = (y: number): number => y < EASED ? y : HIGHEST - (HIGHEST - EASED) * Math.exp((EASED - y) / (HIGHEST - EASED));
/** Metres between two frames that are a jump, and gone since a picture was begun from which they are drawn faster. */
const JUMP = 120, FAST = 60;

/**
 * Fair-weather clouds on one flat base. Light and how much of the sky is left are kept. The way light
 * scatters in them is adapted from the game's own march (godot/scripts/shaders/weather_cloud_march.glsl).
 */
const march = wgslFn(/* wgsl */`
fn cloudMarch(eye: vec3f, jitter: f32, sun: vec3f, shade: vec3f, lit: vec3f, place: vec3f, drift: vec2f, lowered: f32, roof: f32, map: texture_2d<f32>, mapS: sampler, heap: texture_2d<f32>, heapS: sampler, cube: texture_3d<f32>, cubeS: sampler, past: texture_2d<f32>, pastS: sampler, gone: vec3f, keep: f32) -> vec4f {
  if (eye.y < 0.004) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  // Seen from a cloud the horizon lies lower, so a setting sun still lights its underside.
  let toward = normalize(sun - vec3f(0.0, 0.045 * (1.0 - smoothstep(0.0, 0.25, sun.y)), 0.0));
  let mu = dot(eye, sun); let phase = vec3f(lobe(mu, 1.0), 0.5 * lobe(mu, 0.5), 0.25 * lobe(mu, 0.25));
  let beam = max(lit - shade, vec3f(0.0)) * 0.70;
  let ground = (shade + beam * max(sun.y, 0.0) * 0.6) * vec3f(0.12, 0.12, 0.12);
  let far = min((BASE + TOP - place.y) / eye.y, 46000.0); let under = (BASE - place.y) / eye.y;
  var t = under; var through = 1.0; var light = vec3f(0.0); var missed = 9.0; var first = 0.0;
  t += (jitter - 0.5) * max(t * 0.013, 55.0);
  for (var i = 0; i < 120; i++) {
    if (t > far) { break; }
    // One that grazes many heaps hurries on, or it would end between them and leave a hole.
    let wide = max(t * 0.013, 55.0) * (1.0 + 0.05 * f32(max(i - 60, 0))); let near = missed < 5.0; let long = select(wide, wide * 0.36, near); let lod = log2(max(wide * 0.36 / 24.0, 1.0));
    let p = place + eye * t; let less = dry(p.xz, lowered, roof, map, mapS); let height = p.y - BASE;
    if (height > tops(p.xz, max(lod, 3.0), less, heap, heapS) + 380.0) { missed += 1.0; t += long; continue; }
    // The heaps bulge and lean: what is looked up is pushed about by a noise that drifts slower than they do, so they keep changing.
    let turned = p - vec3f(drift.x, 0.0, drift.y) * 0.3; 
    let push = textureSampleLevel(cube, cubeS, turned / 3100.0, 0.0).gb - 0.5; let top = tops(p.xz + push * 420.0, lod, less, heap, heapS);
    if (height > top + 40.0) { missed += 1.0; t += long; continue; }
    if (!near) { missed = 0.0; t -= wide * 0.9; continue; }
    let d = density(turned, height, top, true, cube, cubeS);
    if (d <= 0.0) { missed += 1.0; t += long; continue; }
    missed = 0.0; if (first == 0.0) { first = t; }
    var depth = 0.0; var before = 0.0; var reach = array<f32, 5>(35.0, 110.0, 260.0, 540.0, 1100.0);
    // No sun comes through a closed roof.
    for (var k = 0; k < 5 && roof < 1.0; k++) {
      reach[k] *= 0.8 + 0.4 * fract(jitter + f32(k) * 0.618); let q = p + toward * reach[k]; let up = q.y - BASE; let over = tops(q.xz + push * 420.0, lod + f32(k) * 0.5, less, heap, heapS);
      if (up < over && up > -5.0) { depth += density(q - vec3f(drift.x, 0.0, drift.y) * 0.3, up, over, k < 1, cube, cubeS) * (reach[k] - before); } before = reach[k];
    }
    depth *= SIGMA * 1.5;
    let passed = exp(-depth * vec3f(1.0, 0.42, 0.14)); let spread = 0.62 * passed.z / (1.0 + 0.25 * depth);
    // Sky light comes from above and is lost on the way down, the more the thicker the cloud: the underside is blue-grey and uneven.
    let above = exp(-max(top - height, 0.0) / 420.0); let below = shade * mix(vec3f(0.80, 0.93, 1.26), vec3f(0.96, 1.0, 1.05), roof) * mix(0.15, 0.70, exp(-max(top + min(lowered, 0.0), 0.0) / 480.0)); let glow = (mix(ground + below, shade * vec3f(0.76, 0.84, 1.07), above) + beam * (dot(phase, passed) + spread)) * (0.80 + 0.36 * smoothstep(-0.22, 0.22, push.x));
    let left = exp(-d * SIGMA * long);
    light += through * glow * (1.0 - left); through *= left;
    if (through < 0.01) { through = 0.0; break; }
    t += long;
  }
  // Far ones sink into the haze.
  let kept = exp(-max(first - 5000.0, 0.0) / 17000.0) * smoothstep(0.004, 0.045, eye.y);
  light *= kept; through = mix(1.0, through, kept);
  // Beams: haze is lit where the way to the sun is open, seen in the picture before this one.
  if (keep > 0.0 && mu > 0.35 && roof < 1.0) {
    var shut = 0.0;
    for (var k = 0; k < 16; k++) { shut += 1.0 - textureSampleLevel(past, pastS, disc(normalize(mix(eye, toward, (f32(k) + jitter) / 16.0 * 0.85))), 0.0).a; }
    let open = exp(-0.28 * shut); let rise = smoothstep(-0.03, 0.10, sun.y);
    light += lit * rise * 0.50 * smoothstep(0.004, 0.11, eye.y) * open * pow(smoothstep(0.35, 1.0, mu), 2.0) * mix(0.35, 1.0, through);
  }
  // The pictures before carry on under this one, moved by the wind and the camera since, far parts less than near ones: what is rough in one evens out over several.
  // Where they do not agree an edge has passed, and the old one would linger as an echo.
  let was = normalize(eye * max(first, under) + gone); let old = textureSampleLevel(past, pastS, disc(was), 0.0);
  return mix(vec4f(light, through), old, keep * smoothstep(0.02, 0.08, eye.y) * (1.0 - 0.85 * smoothstep(0.15, 0.6, abs(old.a - through))) * mix(1.0, 0.45, smoothstep(0.6, 1.0, through)));
}
fn disc(dir: vec3f) -> vec2f { let r = 1.0 - asin(clamp(dir.y, 0.0, 1.0)) / 1.5707963; return dir.xz / max(length(dir.xz), 0.00001) * r * 0.498 + 0.5; }
const BASE: f32 = ${CLOUD_BASE.toFixed(1)}; const TOP: f32 = 2300.0; const SIGMA: f32 = 0.034;
fn lobe(mu: f32, s: f32) -> f32 { return mix(hg(mu, -0.24 * s), hg(mu, 0.72 * s), 0.78); }
fn hg(mu: f32, g: f32) -> f32 { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5); }
/** Metres the clouds are lower by here: whole regions are drier than others. */
fn dry(at: vec2f, lowered: f32, roof: f32, map: texture_2d<f32>, mapS: sampler) -> f32 {
  return lowered - (textureSampleLevel(map, mapS, at / 65536.0 + vec2f(0.31, 0.67), 3.0).r - 0.5) * 294.0 * (1.0 - roof);
}
fn tops(at: vec2f, lod: f32, less: f32, heap: texture_2d<f32>, heapS: sampler) -> f32 { return textureSampleLevel(heap, heapS, at / ${HEAPS_M.toFixed(1)}, lod).r * ${HEAPS_TOP.toFixed(1)} - less; }
fn density(p: vec3f, height: f32, top: f32, fine: bool, cube: texture_3d<f32>, cubeS: sampler) -> f32 {
  let n = textureSampleLevel(cube, cubeS, p / 2300.0, 0.0); let cells = n.g * 0.625 + n.b * 0.25 + n.a * 0.125;
  var inside = top - height - (1.0 - cells) * 420.0 + 60.0;
  if (inside <= 0.0) { return 0.0; }
  var foot = height;
  if (fine) {
    let m = textureSampleLevel(cube, cubeS, p / 720.0, 0.0); let small = m.g * 0.625 + m.b * 0.25 + m.a * 0.125;
    inside -= (1.0 - small) * 150.0; foot -= (cells * 0.7 + small * 0.3) * 150.0 - 60.0;
  }
  return clamp(inside / 150.0, 0.0, 1.0) * smoothstep(-20.0, 130.0, foot);
}`);

/** The few stars a summer night leaves: one at most in a cell of a cube about the pole, soft enough not to flicker.
 *  Adapted from the game's own (godot/scripts/shaders/night_sky.gdshaderinc). */
const stars = wgslFn(/* wgsl */`
fn starsAt(dir: vec3f, turn: f32, out: f32) -> vec3f {
  if (out <= 0.0 || dir.y < 0.03) { return vec3f(0.0); }
  // The pole stands north, 62 degrees up.
  let p = vec3f(dir.x, dir.y * 0.4695 + dir.z * 0.8829, dir.y * 0.8829 - dir.z * 0.4695);
  let c = vec3f(p.x * cos(turn) - p.y * sin(turn), p.x * sin(turn) + p.y * cos(turn), p.z);
  let a = abs(c); var face = 0u; var uv = c.yz / a.x;
  if (a.y > a.x && a.y >= a.z) { face = 2u; uv = c.xz / a.y; } else if (a.z > a.x) { face = 4u; uv = c.xy / a.z; }
  if (dot(c, vec3f(select(0.0, 1.0, face == 0u), select(0.0, 1.0, face == 2u), select(0.0, 1.0, face == 4u))) < 0.0) { face += 1u; }
  let cell = floor((uv * 0.5 + 0.5) * 22.0);
  var h = starHash(u32(cell.x) + u32(cell.y) * 4099u + face * 16785407u);
  if (starUnit(h) > 0.3) { return vec3f(0.0); }
  h = starHash(h); let x = starUnit(h); h = starHash(h); let y = starUnit(h); h = starHash(h); let bright = starUnit(h); h = starHash(h);
  let at = (cell + 0.2 + 0.6 * vec2f(x, y)) / 22.0 * 2.0 - 1.0; let near = 1.0 / sqrt(1.0 + dot(at, at));
  let r = length(uv - at) * near / 0.0010;
  let flux = pow(bright, 4.0) * smoothstep(0.04, 0.45, dir.y) * smoothstep(1.0 - bright, 1.2 - bright, out);
  return mix(vec3f(0.75, 0.85, 1.0), vec3f(1.0, 0.82, 0.62), starUnit(h)) * flux * exp(-0.5 * r * r);
}
fn starHash(v: u32) -> u32 { var x = v + 0x68e31da4u; x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
fn starUnit(h: u32) -> f32 { return f32(h >> 8u) / 16777216.0; }`);

/** Both rainbows against the clear sky: brighter inside the first, darker between them. Adapted from the game's own (godot/scripts/shaders/sky_cloud_cover.gdshader). */
const rainbow = wgslFn(/* wgsl */`
fn rainbowAt(sky: vec3f, eye: vec3f, sun: vec3f, out: f32) -> vec3f {
  if (out <= 0.0) { return sky; }
  let radius = degrees(acos(clamp(dot(eye, -sun), -1.0, 1.0))); if (radius > 56.0) { return sky; }
  // Uneven curtains of drops, fixed in the world.
  let side = dot(eye.xz, vec2f(sun.z, -sun.x));
  let drops = 0.55 + 0.29 * sin(13.0 * side + 5.0 * eye.y) + 0.20 * sin(28.0 * side - 9.0 * eye.y) + 0.09 * sin(61.0 * side + 1.7);
  let strength = out * smoothstep(0.0, 0.035, eye.y) * smoothstep(0.09, 0.86, drops);
  let inside = 1.0 - smoothstep(39.0, 42.0, radius); let band = smoothstep(41.8, 43.5, radius) * (1.0 - smoothstep(49.0, 51.4, radius));
  let spectrum = bowSpectrum(radius - 41.2) + 0.21 * bowSpectrum((52.2 - radius) * 0.67);
  return sky + strength * (sky * (0.055 * inside - 0.085 * band) + dot(sky, vec3f(0.2126, 0.7152, 0.0722)) * 0.70 * spectrum);
}
fn bowSpectrum(off: f32) -> vec3f {
  let d = (vec3f(off) - vec3f(0.78, 0.0, -0.75)) / vec3f(0.68, 0.62, 0.69); let c = exp(-d * d);
  return c + vec3f(0.32 * exp(-4.0 * (off + 1.05) * (off + 1.05)), 0.0, 0.0);
}`);

/** The dome lies in a disc: straight up in the middle, the horizon at the rim. */
const toDisc = (dir: V3): V2 => { const r = float(1).sub(asin(max(dir.y, 0)).div(Math.PI / 2)); return dir.xz.div(max(dir.xz.length(), 0.00001)).mul(r).mul(0.498).add(0.5) as V2; };

/** `level`: the height of the water. */
export function makeSky(level: number): Sky {
  const target = () => { const t = new THREE.RenderTarget(SIDE, SIDE, { type: THREE.HalfFloatType, depthBuffer: false }); t.scissorTest = true; return t; };
  let [older, newer, next] = [target(), target(), target()] as [THREE.RenderTarget, THREE.RenderTarget, THREE.RenderTarget];
  const p = uv().sub(0.5).div(0.498), r = p.length(), up = float(1).sub(r).clamp(0, 1).mul(Math.PI / 2);
  const eye = vec3(p.x.div(max(r, 0.00001)).mul(up.cos()), up.sin(), p.y.div(max(r, 0.00001)).mul(up.cos()));
  const roll = uniform(0), jitter = fract(fract(dot(screenCoordinate.xy.add(roll.mul(5.588238)), vec2(0.06711056, 0.00583715))).mul(52.9829189));
  // Where the camera was among the clouds, which the wind moves, when each picture was begun; it stands still for one picture, so that its strips meet.
  const place = new THREE.Vector3(), last = new THREE.Vector3(), from = uniform(new THREE.Vector3()), drift = uniform(new THREE.Vector2()), drawn = [uniform(new THREE.Vector3()), uniform(new THREE.Vector3())], keep = uniform(0), past = texture(newer.texture);
  // So do the sun and the weather, or a change would show the strips.
  const held = [toSun, cloudShade, cloudLit].map(of => ({ of, now: uniform(new THREE.Vector3()) })), kept = [lowered, roof].map(of => ({ of, now: uniform(0) })), [sun, shade, bright] = held.map(h => h.now), [cut, closed] = kept.map(h => h.now);
  const pass = new THREE.NodeMaterial();
  pass.depthTest = pass.depthWrite = false;
  pass.fragmentNode = (march as unknown as (o: object) => THREE.Node<'vec4'>)({ eye, jitter, sun, shade, lit: bright, place: from, drift, lowered: cut, roof: closed, past, pastS: sampler(past), gone: from.sub(drawn[1]!), keep, map: texture(cloudMap), mapS: sampler(texture(cloudMap)), heap: texture(heapMap), heapS: sampler(texture(heapMap)), cube: texture3D(cloudCube), cubeS: sampler(texture3D(cloudCube)) });
  const quad = new THREE.QuadMesh(pass);

  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  const dir = normalize(positionWorld.sub(cameraPosition)) as V3;
  // The mirror's camera is another than the one the pictures are drawn from, and stands under the water.
  const over = cameraPosition.y.sub(level), here = vec3(cameraPosition.x.add(wind.x), select(over.lessThan(EASED), over, float(HIGHEST).sub(exp(float(EASED).sub(over).div(HIGHEST - EASED)).mul(HIGHEST - EASED))), cameraPosition.z.add(wind.y));
  // Overhead one sees the clouds' undersides, low in the sky their sides.
  const seen = here.add(vec3(dir.x, max(dir.y, 0.004), dir.z).mul(mix(CLOUD_BASE + 330, CLOUD_BASE + 70, smoothstep(0.1, 0.7, dir.y)).sub(here.y).div(max(dir.y, 0.004)))).toVar(), at = (k: 0 | 1) => toDisc(normalize(seen.sub(drawn[k]!)) as V3), a = texture(older.texture, at(0)), b = texture(newer.texture, at(1)), blend = uniform(1);
  const clouds = mix(a, b, blend);
  // Ice far above: broad veils drawn out by the wind, slower across the sky than the clouds under them.
  const q = dir.xz.div(max(dir.y.add(0.06), 0.06)).mul(8500).add(high).add(cameraPosition.xz), along = vec2(q.x.mul(0.82).add(q.y.mul(0.57)), q.y.mul(0.82).sub(q.x.mul(0.57)));
  const read = (p: V2, x: number, y: number, level: number) => texture(cloudMap, p.div(vec2(x, y))).level(float(level));
  const slow = read(along.add(vec2(15300, 38700)) as V2, 90000, 90000, 3), bent = along.add(slow.gb.sub(0.5).mul(vec2(9000, 6000))) as V2;
  const wide = read(bent.add(vec2(39000, 6700)) as V2, 64000, 23000, 2.6).r, thread = read(bent.add(vec2(2300, 5100)) as V2, 21000, 6200, 1.8).r, fine = read(vec2(bent.x.add(bent.y.mul(0.6)), bent.y) as V2, 9000, 3300, 1.5).r;
  const veil = smoothstep(0.44, 0.74, slow.r.mul(0.6).add(wide.mul(0.4))), ice = veil.mul(smoothstep(0.34, 0.66, wide.mul(0.25).add(thread.mul(0.45)).add(fine.mul(0.3))).mul(0.65).add(0.35)).mul(iceShare.mul(5).pow(0.6).mul(0.36).min(0.6)).mul(smoothstep(0.01, 0.25, dir.y));
  const icy = mix(cloudShade, cloudLit, 0.72).mul(max(dot(dir, toSun), 0).pow(10).mul(0.7).add(1));
  const points = (stars as unknown as (o: object) => V3)({ dir, turn: skyTurn, out: starlight }).mul(0.6);
  const clear = (rainbow as unknown as (o: object) => V3)({ sky: mix(sky(dir).add(points), icy, ice), eye: dir, sun: toSun, out: bow }).add(discs(dir).mul(float(1).sub(ice.mul(0.6))).mul(clouds.a.pow(8)));
  m.colorNode = inMist(clear.mul(clouds.a).add(clouds.rgb) as V3, cameraPosition.add(dir.mul(12000)) as V3);
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 24), m);
  mesh.frustumCulled = false; mesh.renderOrder = 10;
  mesh.onBeforeRender = (_r, _s, camera) => { mesh.position.setFromMatrixPosition(camera.matrixWorld); mesh.scale.setScalar((camera as THREE.PerspectiveCamera).far / 5100); mesh.updateMatrixWorld(); };

  let strip = 0, hurry = 0;
  const advance = (renderer: THREE.WebGPURenderer, eye: THREE.Vector3, whole = false) => {
    place.set(eye.x + wind.value.x, risen(eye.y - level), eye.z + wind.value.y); const jumped = place.distanceTo(last) > JUMP; last.copy(place);
    const auto = renderer.autoClear; renderer.autoClear = false;
    if (whole) { strip = 0; keep.value = 0; }
    // After a jump both pictures that fade into each other are new.
    // A sun that moves fast, as when the clock does, has the pictures drawn faster and kept shorter.
    // Weather that comes over quickly does the same.
    const moved = sun!.value.distanceTo(toSun.value) + Math.abs(lowered.value - cut!.value) / 4000;
    // Another hour was chosen, or the camera is elsewhere: three pictures within half a second.
    if ((moved > 0.1 || jumped) && !hurry) { hurry = STRIPS * 3; strip = 0; keep.value = 0; } else if (jumped) hurry = STRIPS * 3;
    const tall = whole ? STRIPS : 1, many = whole ? 3 : hurry ? Math.min(hurry, 4) : moved > 0.012 || place.distanceTo(from.value) > FAST ? 2 : 1; hurry = whole ? 0 : Math.max(hurry - many, 0);
    for (let k = many; k--;) {
      if (!strip) { if (keep.value) keep.value = Math.max(0.72 - moved * 6, 0.3) * Math.max(1 - place.distanceTo(from.value) / 500, 0.02); drift.value.copy(wind.value); from.value.copy(place); for (const h of held) h.now.value.copy(h.of.value); for (const h of kept) h.now.value = h.of.value; }
      next.scissor.set(0, (strip * SIDE) / STRIPS, SIDE, (tall * SIDE) / STRIPS);
      renderer.setRenderTarget(next); quad.render(renderer);
      if ((strip += tall) === STRIPS) { strip = 0; roll.value = (roll.value + 1) % 64; [older, newer, next] = [newer, next, older]; a.value = older.texture; b.value = past.value = newer.texture; drawn[0]!.value.copy(drawn[1]!.value); drawn[1]!.value.copy(from.value); keep.value ||= 0.6; }
    }
    renderer.setRenderTarget(null); renderer.autoClear = auto;
    // The last picture comes in while the one after it is drawn.
    blend.value = (strip + 1) / STRIPS;
  };
  return { mesh, advance };
}
