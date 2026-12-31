// SPDX-License-Identifier: GPL-3.0-or-later
/** Rings round the junctions where traffic is stuck, red, and where people have no way home, blue (gridlock_display.gd, stranded_display.gd). Seen through everything. */
import * as THREE from 'three/webgpu';
import { attribute, positionGeometry, varying, vec3 } from 'three/tsl';
import type { V3 } from './light';
import { Rows } from './rows.ts';

type Point = readonly [x: number, y: number, z: number];
const RADIUS = 14, PIECES = 32, LIFT = 1, STUCK = new THREE.Color().setRGB(1, 0.25, 0.15, THREE.SRGBColorSpace), STRANDED = new THREE.Color().setRGB(0.25, 0.65, 1, THREE.SRGBColorSpace);

export class StuckRings {
  readonly group = new THREE.Group(); readonly mesh: THREE.Mesh; private readonly rows: Rows;
  /** `glows`: a colour as bright as the hour asks. */
  constructor(glows: (colour: V3) => V3) {
    const at: number[] = []; for (let k = 0; k < PIECES; k++) for (const end of [k, k + 1]) { const turn = Math.PI * 2 * end / PIECES; at.push(Math.cos(turn) * RADIUS, LIFT, Math.sin(turn) * RADIUS); }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    const m = new THREE.LineBasicNodeMaterial({ transparent: true, opacity: 0.95, depthTest: false, depthWrite: false }); m.positionNode = vec3(positionGeometry).add(attribute<'vec4'>('place', 'vec4').xyz); m.colorNode = glows(varying(attribute<'vec4'>('look', 'vec4').xyz) as unknown as V3);
    this.mesh = new THREE.LineSegments(g, m) as unknown as THREE.Mesh; this.mesh.renderOrder = 5; this.rows = new Rows(this.mesh, ['place', 'look'], 16); this.group.add(this.mesh);
  }
  show(stuck: readonly Point[], stranded: readonly Point[]): void { for (const [places, color] of [[stuck, STUCK], [stranded, STRANDED]] as const) for (const p of places) { const i = this.rows.next(), a = this.rows.array; a.set(p, i); a[i + 4] = color.r; a[i + 5] = color.g; a[i + 6] = color.b; } this.rows.done(); }
}
