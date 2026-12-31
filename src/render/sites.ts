// SPDX-License-Identifier: GPL-3.0-or-later
/** Draws the building sites: every model is one batch, and so are all boxes of slabs, scaffolds and walls. */
import * as THREE from 'three/webgpu';
import { attribute, cos, normalize, positionGeometry, positionWorld, sin, smoothstep, step, texture, varying, vec3, vec4 } from 'three/tsl';
import { hazed, lit, sunlight, wetted, type F, type V3 } from './light';
import { lens } from './lamps';
import { noiseTexture } from './noise';
import { shapes } from './roadside';
import { Rows } from './rows';
import { lifted } from './shades';
import { S, SHAPES, SOIL, type Place, type Put } from '../play/sites.ts';
import type { Warm } from './buildings';
import type { Casters } from './shadows';

const place = attribute<'vec4'>('place', 'vec4'), size = attribute<'vec4'>('size', 'vec4'), tint = attribute<'vec4'>('tint', 'vec4');
/** First its far end down, then about the vertical. */
function turned(v: V3): V3 {
  const a = cos(size.w), b = sin(size.w), c = cos(place.w), s = sin(place.w), y = v.y.mul(a).sub(v.z.mul(b)), z = v.y.mul(b).add(v.z.mul(a));
  return vec3(v.x.mul(c).add(z.mul(s)), y, z.mul(c).sub(v.x.mul(s))) as V3;
}
const stood = place.xyz.add(turned(positionGeometry.xyz.mul(32.767).mul(size.xyz) as V3)), facing = normalize(varying(turned(attribute<'vec4'>('axis', 'vec4').xyz.div(size.xyz) as V3))) as V3;

function paint(): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial(), own = varying(attribute<'vec4'>('paint', 'vec4'));
  m.positionNode = stood; m.colorNode = hazed(lit(own.rgb.mul(varying(tint).rgb) as V3, facing, sunlight(positionWorld.add(facing.mul(0.05)) as V3, 1.4, 0.12)).add(vec3(1, 0.93, 0.78).mul(own.a).mul(lens).mul(4)) as V3); return m;
}
/** Netting that hangs from the scaffold. */
function net(): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.positionNode = stood; m.colorNode = hazed(lit(varying(tint).rgb as V3, facing, sunlight(positionWorld as V3, 1.4, 0.4))); m.opacityNode = varying(tint).a; return m;
}
/** Bare soil that grass takes back, patch by patch, at the very end, when nearly all of the work is done. */
function sand(): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial(), n = (metres: number) => smoothstep(0.25, 0.75, texture(noiseTexture(), positionWorld.xz.div(metres)).g) as F;
  const patches = n(9).mul(0.55).add(n(2.2).mul(0.3)).add(n(0.7).mul(0.15));
  // As thick as it takes for the ground's own corners not to come through.
  m.positionNode = lifted(attribute<'vec4'>('pad', 'vec4').xyz as V3); m.colorNode = hazed(lit(wetted(vec3(...SOIL).mul(patches.mul(0.6).add(0.52).add(n(0.5).mul(0.42))) as V3), vec3(0, 1, 0) as V3, sunlight()));
  m.opacityNode = step(varying(attribute<'vec4'>('pad', 'vec4').w).sub(0.9).mul(10), patches); m.alphaTest = 0.5; return m;
}

export type SitesView = Awaited<ReturnType<typeof makeSites>>;
export async function makeSites(warm: Warm) {
  const forms = await shapes('/sites/models.bin'), group = new THREE.Group(), casters: Casters = { full: new THREE.Group(), light: new THREE.Group(), simple: new THREE.Group(), cast() {} };
  if (forms.length + 1 !== SHAPES.length) throw new Error('The models of the building sites are not those the page knows');
  const box = new THREE.InstancedBufferGeometry(), from = forms[S.box]!; for (const name of ['position', 'axis', 'paint']) box.setAttribute(name, from.getAttribute(name)); box.setIndex(from.index);
  const painted = paint(), shade = new THREE.MeshBasicNodeMaterial(); shade.positionNode = stood; shade.colorNode = vec4(1);
  const batches = [...forms, box].map((g, i) => {
    const mesh = new THREE.Mesh(g, i === S.net ? net() : painted), rows = new Rows(mesh, ['place', 'size', 'tint'], i === S.box ? 4096 : i === S.net ? 512 : 8), dark: THREE.Mesh[] = [];
    if (i === S.net) mesh.renderOrder = 4; group.add(mesh);
    // What moves throws none here: the map would have to be drawn again every frame.
    if (i < S.net && !moves(i)) for (const into of [casters.full, casters.light]) { const own = new THREE.Mesh(g, shade); own.frustumCulled = own.visible = false; into.add(own); dark.push(own); }
    return { rows, dark };
  });
  const put: Put = (shape, x, y, z, turn, wide, high, long, down, [r, g, b], covers) => {
    const { rows } = batches[shape]!, i = rows.next(), a = rows.array;
    a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = turn; a[i + 4] = wide; a[i + 5] = high; a[i + 6] = long; a[i + 7] = down; a[i + 8] = r; a[i + 9] = g; a[i + 10] = b; a[i + 11] = covers;
  };
  /** All that was put is drawn from now on, in place of what was: of the things that move, or of all others. */
  const done = (moving: boolean) => batches.forEach(({ rows, dark }, i) => { if (moves(i) !== moving) return; rows.done(); for (const d of dark) d.visible = rows.mesh.visible; });
  const pads = new THREE.Mesh(new THREE.BufferGeometry(), sand()); pads.frustumCulled = pads.visible = false; group.add(pads); let at = new Float32Array(0), index = new Uint32Array(0), corners = 0, cells = 0;
  const grow = () => { const g = new THREE.BufferGeometry(), all = new THREE.BufferAttribute(at, 4); g.setAttribute('pad', all); g.setAttribute('position', all); g.setIndex(new THREE.BufferAttribute(index, 1)); pads.geometry.dispose(); pads.geometry = g; };
  /** Bares the ground of a lot, middle and size, when so much is done; `step`: metres from corner to corner. */
  const bare = ({ x, z, yaw, ground }: Place, [mx, mz, w, d]: readonly number[], share: number, step: number) => {
    const wide = w! - 0.4, deep = d! - 0.4, n = Math.ceil(wide / step), m = Math.ceil(deep / step), c = Math.cos(yaw), s = Math.sin(yaw), more = corners + (n + 1) * (m + 1);
    if (more * 4 > at.length || (cells + n * m) * 6 > index.length) { const a = new Float32Array(more * 8), b = new Uint32Array((cells + n * m) * 12); a.set(at); b.set(index); at = a; index = b; grow(); }
    for (let j = 0, k = cells * 6; j < m; j++) for (let i = 0; i < n; i++) { const a = corners + j * (n + 1) + i; index[k++] = a; index[k++] = a + n + 1; index[k++] = a + 1; index[k++] = a + 1; index[k++] = a + n + 1; index[k++] = a + n + 2; }
    for (let j = 0, k = corners * 4; j <= m; j++) for (let i = 0; i <= n; i++) { const u = mx! + (i / n - 0.5) * wide, v = mz! + (j / m - 0.5) * deep, px = x + u * c + v * s, pz = z - u * s + v * c; at[k++] = px; at[k++] = ground(px, pz); at[k++] = pz; at[k++] = share; }
    corners = more; cells += n * m;
  };
  /** All that was bared is drawn in place of what was. */
  const bared = () => { const g = pads.geometry; pads.visible = cells > 0; if (cells) { g.setDrawRange(0, cells * 6); g.getAttribute('pad').needsUpdate = true; g.index!.needsUpdate = true; } corners = cells = 0; };
  for (const i of [S.box, S.net]) { const { mesh } = batches[i]!.rows; (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = 1; mesh.visible = true; await warm.mesh(mesh); mesh.visible = false; }
  bare({ x: 0, y: 0, z: 0, yaw: 0, key: 0, ground: () => 0 }, [0, 0, 1, 1], 0, 1); bared(); await warm.mesh(pads); pads.visible = false;
  return { group, casters, put, done, bare, bared };
}
/** The parts of the digger, all of the crane above its mast, and what the crew has. */
const moves = (shape: number): boolean => (shape >= S.digger && shape <= S.load && shape !== S.crane_base && shape !== S.crane_section) || shape === S.barrow || shape === S.hard_hat;
