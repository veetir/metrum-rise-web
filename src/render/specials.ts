// SPDX-License-Identifier: GPL-3.0-or-later
/** The vehicles that work, which only the player drives: read as the traffic's are, each from its own file. */
import { cornersOf } from './corners.ts';
import * as THREE from 'three/webgpu';
import { picture as fetched } from './pictures';
import type { Model } from './cars.ts';
import list from '../../made/specials.json' with { type: 'json' };

/** What each can do besides driving. */
const DOES: Readonly<Record<string, Partial<Model['make']>>> = { ambulanssi_ela: { siren: true }, katuharja: { sweeps: true } };

export async function loadSpecials(): Promise<Model[]> {
  return Promise.all(list.map(async made => {
    const make = { ...made, ...DOES[made.name] }, at = `/cars/special/${make.name}`, [answer, ...maps] = await Promise.all([fetch(`${at}.bin`), ...['albedo', 'orm', 'lamps'].map(async what => {
      const t = await fetched(`${at}_${what}.webp`); t.anisotropy = 8; t.colorSpace = what === 'orm' ? THREE.NoColorSpace : THREE.SRGBColorSpace; return t;
    })]);
    if (!answer.ok) throw new Error(`Could not load ${make.name}`);
    const raw = await answer.arrayBuffer(), shape = new THREE.BufferGeometry(); for (const [key, a] of Object.entries(cornersOf(raw, make.corners))) shape.setAttribute(key, a);
    shape.setIndex(new THREE.BufferAttribute(new Uint32Array(raw, make.corners * 24, make.index).slice(), 1)); return { make, maps, shape };
  }));
}
