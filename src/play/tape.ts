// SPDX-License-Identifier: GPL-3.0-or-later
/** The see-through marks on the ground of what is being built or taken away, and the words by the pointer. */
import { HANDHELD } from '../ui/handheld.ts';
import * as THREE from 'three/webgpu';
import { attribute, mix, uniform, varying, vec3 } from 'three/tsl';
import { boxOf, MODELS, toWorld, type Building } from '../buildings/site.ts';
import type { P2 } from '../roads/path.ts';
import type { World } from '../world/world';
import type { Overlook } from './overlook';

/** A place on the ground, or at a height of its own. */
export type At = readonly [x: number, z: number, y?: number];
/** A colour of its own. */
export type Ink = readonly [number, number, number];

const HINT = new THREE.Color(0.75, 0.9, 1), REFUSE = new THREE.Color(1.6, 0.09, 0.05);

export class Tape {
  readonly mesh: THREE.Mesh;
  private position: number[] = []; private strength: number[] = []; private ink: number[] = []; private index: number[] = [];
  private readonly shape = new THREE.BufferGeometry(); private readonly tint = uniform(new THREE.Color()); private readonly strong = uniform(0.2);
  private readonly world: World; private readonly view: Overlook; private readonly label: HTMLElement;

  constructor(world: World, view: Overlook, label: HTMLElement) {
    this.world = world; this.view = view; this.label = label;
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    // A strip with a colour of its own has the strength it says; the others share the tape's.
    const ink = varying(attribute<'vec4'>('ink', 'vec4')), strength = varying(attribute<'float'>('strength', 'float'));
    m.colorNode = mix(vec3(this.tint as unknown as THREE.Node<'vec3'>), ink.xyz, ink.w); m.opacityNode = strength.mul(mix(this.strong, 1, ink.w)).min(0.95);
    this.mesh = new THREE.Mesh(this.shape, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 10; this.mesh.visible = false;
  }

  /** Metres from the eye to what it looks at. */
  get far(): number { return this.view.far; }

  begin(): void { this.position = []; this.strength = []; this.ink = []; this.index = []; }
  /** A band given by its two sides, all the way along. */
  strip(sides: readonly (readonly [At, At])[], strength: number, ink?: Ink): void {
    const [r, g, b] = ink ?? [0, 0, 0], own = ink ? 1 : 0;
    const put = ([x, z, y]: At) => { this.position.push(x, (y ?? Math.max(this.world.ground(x, z), this.world.level(x, z))) + 0.3, z); this.strength.push(strength); this.ink.push(r, g, b, own); };
    sides.forEach(([one, two], i) => { const k = this.strength.length; put(one); put(two); if (i) this.index.push(k - 2, k - 1, k, k + 1, k, k - 1); });
  }
  end(bad: boolean): void {
    this.shape.dispose();
    this.shape.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3)); this.shape.setAttribute('strength', new THREE.Float32BufferAttribute(this.strength, 1)); this.shape.setAttribute('ink', new THREE.Float32BufferAttribute(this.ink, 4)); this.shape.setIndex(this.index);
    this.mesh.visible = this.index.length > 0;
    this.tint.value.copy(bad ? REFUSE : HINT); this.strong.value = bad ? 0.5 : 0.2;
  }
  clear(): void { this.mesh.visible = false; this.label.style.display = 'none'; }

  say(text: string, at: P2 | undefined, bad = false): void {
    const { style } = this.label; style.display = text && at ? 'block' : 'none';
    if (!at) return;
    // The simulation speaks of a mouse and keys.
    if (HANDHELD && /^(Click|Drag) /.test(text)) text = text.split(', ')[0]!.replace('Click', 'Tap');
    this.label.textContent = text; this.label.toggleAttribute('data-bad', bad);
    const x = ((at[0] + 1) / 2) * innerWidth + 18; style.left = `${HANDHELD ? Math.min(x, innerWidth - this.label.offsetWidth - 10) : x}px`; style.top = `${((1 - at[1]) / 2) * innerHeight + 14}px`;
  }
}

/** A line round a building's lot. */
export function lot(tape: Tape, b: Building, fill = 0): void {
  const { wide, deep } = MODELS[b.type]!, box = boxOf(b), [w, d] = [wide / 2, deep / 2], t = Math.max(tape.far * 0.003, 0.25);
  const run = (a: P2, c: P2, out: P2) => { const n = Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / 3); tape.strip(Array.from({ length: n + 1 }, (_, i) => { const x = a[0] + ((c[0] - a[0]) * i) / n, z = a[1] + ((c[1] - a[1]) * i) / n; return [toWorld(b, x, z), toWorld(b, x + out[0] * t, z + out[1] * t)]; }), 4.5); };
  run([-w - t, -d], [w + t, -d], [0, -1]); run([w, -d], [w, d], [1, 0]); run([w + t, d], [-w - t, d], [0, 1]); run([-w, d], [-w, -d], [-1, 0]);
  if (!fill) return;
  const n = Math.ceil((box[2] - box[0] + box[3] - box[1]) / 12);
  for (let i = 0; i < n; i++) tape.strip(Array.from({ length: n + 1 }, (_, j) => [toWorld(b, -w + (2 * w * i) / n, -d + (2 * d * j) / n), toWorld(b, -w + (2 * w * (i + 1)) / n, -d + (2 * d * j) / n)]), fill);
}
