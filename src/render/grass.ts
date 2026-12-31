// SPDX-License-Identifier: GPL-3.0-or-later
import { HANDHELD } from '../ui/handheld.ts';
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cos, float, mix, positionGeometry, sin, smoothstep, texture, varying, vec2, vec3, vec4 } from 'three/tsl';
import { GRAIN } from '../sim/worked.ts';
import type { World } from '../world/world.ts';
import { laidOver } from './downwash';
import { pressed } from './pressed';
import { blows, hazed, lit, sunlight, time, wetted, type V3 } from './light';
import { Batch, capacity, type Layer } from './scatter.ts';

/** Blades of a tuft, and how much wider they are: a phone draws half of them. */
const BLADES = HANDHELD ? 8 : 16, WIDER = HANDHELD ? 1.9 : 1;
/** A fan of curved blades. The two halves of each blade narrow to one point. */
function tuft() {
  const p: number[] = [], shade: number[] = [], index: number[] = [];
  for (let i = 0; i < BLADES; i++) {
    const a = i * 2.4, dx = Math.cos(a), dz = Math.sin(a), r = 0.076 + i * 0.005;
    const h = 1 - i * 0.032 + 0.09 * Math.sin(i * 7), w = (0.007 + 0.003 * Math.sin(i * 4)) * WIDER;
    const k = p.length / 3;
    for (const t of [0, 0.56, 1]) {
      const lean = r * (0.62 + t * t * (0.65 + i * 0.115));
      for (const side of t === 1 ? [0] : [-1, 1]) {
        const off = side * w * (1 - 0.5 * t);
        p.push(dx * lean - dz * off, h * t, dz * lean + dx * off);
        shade.push((0.27 + t * 1.11) * (1 + 0.24 * Math.sin(i * 9.9)));
      }
    }
    index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3, k + 2, k + 3, k + 4);
  }
  // A slender seed head above the first blade in the taller tufts.
  const k = p.length / 3;
  if (!HANDHELD) for (const [t, w] of [[1, 0.002], [1.13, 0.002], [1.18, 0.009], [1.27, 0.006], [1.32, 0]] as const) {
    for (const side of [-1, 1]) {
      p.push(0.0965 + (t - 1) * 0.105, t, w * side);
      shade.push(-t);
    }
    const a = p.length / 3 - 2;
    if (a > k) index.push(a - 2, a - 1, a, a, a - 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
  g.setIndex(index);
  return g;
}

function grass(world: World, picture: THREE.Texture) {
  const root = attribute<'vec4'>('root', 'vec4'), growth = attribute<'vec4'>('growth', 'vec4');
  const d = root.xyz.distance(cameraPosition).div(growth.w);
  const share = float(1).sub(smoothstep(0.35, 1, d));
  const c = cos(root.w), s = sin(root.w), shade = attribute<'float'>('shade', 'float');
  const head = smoothstep(0.61, 0.79, growth.x);
  const p = mix(positionGeometry, vec3(0.0965, 1, 0), shade.lessThan(0).select(float(1).sub(head), float(0)));
  const across = vec2(p.x.mul(c).sub(p.z.mul(s)), p.x.mul(s).add(p.z.mul(c))).mul(growth.y).mul(share);
  const rise = p.y;
  const h = rise.mul(growth.x).mul(share);
  const wave = sin(root.x.mul(0.94).add(root.z.mul(0.43)).sub(time.mul(2.5))).mul(0.12)
    .add(sin(root.z.mul(2.8).sub(time.mul(3.6)).add(root.w.mul(0.23))).mul(0.065)).add(0.13);
  const bent = across.add(blows.mul(wave.mul(h).mul(rise)));
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  m.positionNode = root.xyz.add(laidOver(pressed(vec3(bent.x, h, bent.y) as V3, root.xyz as V3), root.xyz as V3)).sub(vec3(0, growth.x.mul(0.07).min(0.024), 0));
  const paint = texture(picture, root.xz.add(world.half).div(world.header.size)).level(float(0));
  // Grain is marked by a tone above 2, and has a colour of its own.
  const ripe = growth.z.greaterThan(2), own = growth.z.sub(ripe.select(2, 0)), tone = own.mul(mix(shade.abs(), float(1), ripe.select(0.55, 0)));
  const dry = smoothstep(0.94, 1.23, own).mul(p.y);
  const leaf = mix(vec3(0.65, 0.74, 0.78), vec3(1.08, 0.83, 0.94), dry).mul(tone);
  const green = ripe.select(vec3(0.37, 0.285, 0.115), mix(vec3(0.118, 0.145, 0.04), paint.rgb.mul(paint.rgb), paint.a)).mul(mix(vec3(1), leaf, share));
  const colour = varying(wetted(mix(green, vec3(0.27, 0.21, 0.08), shade.lessThan(0).select(share.mul(head), float(0))) as V3)) as V3;
  m.fragmentNode = vec4(hazed(lit(colour, vec3(0, 1, 0) as V3, sunlight())), 1);
  return m;
}

export function makeGrass(world: World, picture: THREE.Texture) {
  // In metres: spacing, fade end and where to add the layer.
  const grids = [[0.158, 6, 'field'], [0.29, 13, 'all'], [0.66, 25, 'all'], [1.66, 48, 'field'], [0.105, 3.5, 'lawn']] as const;
  const blades = new Batch(tuft(), grass(world, picture), grids.reduce((sum, [step, reach]) => sum + capacity(step, reach), 0));
  const layers: Layer[] = grids.map(([step, reach, kind]) => ({
    step, reach, plant(x, y, z, biome, seed) {
      const wild = biome <= 7 || biome === 9;
      if (wild) {
        if (kind !== 'all' || (seed >>> 28) < (biome === 3 ? 14 : 9)) return;
      } else if (biome === 8 || biome === GRAIN ? kind === 'lawn' : biome !== 12 && biome !== 13) return;
      const size = (seed >>> 20) / 4096, turn = (seed & 65535) * 0.00009587;
      let h = wild ? 0.13 + size * 0.14 : biome === 12 ? 0.12 : 0.07;
      if (biome === 8) {
        const patch = Math.sin(x * 1.3 + z * 0.41) * Math.sin(z * 1.1 - x * 0.36) + Math.sin(x * 0.44 + z * 0.63) * 0.6;
        h = (0.45 + patch * 0.14) * (0.63 + 0.83 * size);
      }
      if (biome === GRAIN) h = 0.68 + 0.16 * size;
      blades.put(x, y, z, turn, h, wild ? 0.78 : biome === 8 || biome === GRAIN ? 0.86 + size * 0.48 : 0.41, (biome === GRAIN ? 2.84 : 0.84) + (seed >>> 12 & 255) * 0.0015, reach);
    },
  }));
  return { layers, batches: [blades] };
}
