// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three/webgpu';
import { attribute, cameraProjectionMatrix, cameraViewMatrix, dot, exp, max, mix, normalize, positionGeometry, smoothstep, varying, vec3, vec4 } from 'three/tsl';
import { hazed, lit, sunlight, type V3 } from './light';
import { shared } from './shared.ts';
import { colours, LampGrid, lens, type Point } from './lamps';
import { place, Roadside, shapes, stood, tint, turned } from './roadside';
import { signs } from './signs';
import { Rows } from './rows';
import type { Warm } from './buildings';

function pole(): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial(), paint = varying(attribute<'vec4'>('paint', 'vec4'));
  const axis = attribute<'vec4'>('axis', 'vec4'), normal = normalize(varying(turned(axis.xyz as V3))) as V3;
  const colour = mix(paint.rgb, vec3(.57, .57, .54), paint.a) as V3;
  m.positionNode = stood;
  m.colorNode = hazed(lit(colour, normal, sunlight()).add(varying(tint).rgb.mul(paint.a).mul(lens).mul(4)) as V3);
  return m;
}

// The game's 30 cm halo. Beyond it a head still covers 2.2 pixels either side.
const pixel = shared(0);
function glows(): Rows {
  const g = new THREE.InstancedBufferGeometry(), plane = new THREE.PlaneGeometry(2, 2);
  g.setAttribute('position', plane.attributes.position!); g.setIndex(plane.index);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const centre = cameraViewMatrix.mul(vec4(place.xyz, 1)), radius = max(.3, centre.z.negate().mul(pixel));
  m.vertexNode = cameraProjectionMatrix.mul(centre.add(vec4(positionGeometry.xy.mul(radius), 0, 0)));
  const q = varying(positionGeometry.xy), energy = varying(mix(.35, 1, smoothstep(.3, 1.8, radius)));
  m.colorNode = varying(tint).rgb.mul(exp(dot(q, q).mul(-4))).mul(energy).mul(lens).mul(4);
  g.instanceCount = 0;
  return new Rows(new THREE.Mesh(g, m), ['place', 'tint'], 1024);
}

export async function street(half: number, warm: Warm) {
  const grid = new LampGrid(half), poles = new Roadside(await shapes('/street/poles.bin'), pole(), [140, 420, 1400], colours.map((tint, model) => ({ tint, model })));
  const boards = await signs();
  const glow = glows(), heads = new Map<string, Point[]>();
  poles.group.add(glow.mesh, boards.group);
  poles.casters.full.add(boards.casters.full); poles.casters.light.add(boards.casters.light);
  await boards.ready(warm);
  await poles.ready(warm);
  let changed = false;
  const road = (name: string, { poles: rows, signs }: { poles: Float32Array; signs: Float32Array }) => {
    boards.put(name, signs);
    const points = grid.put(name, rows, false);
    if (!points) return;
    poles.put(name, rows);
    if (points.length) heads.set(name, points); else heads.delete(name);
    changed = true;
  };
  const follow = (camera: THREE.PerspectiveCamera, height: number) => {
    const eye = camera.position;
    poles.follow(camera); boards.follow(camera); grid.follow(eye.x, eye.z);
    pixel.value = 4.4 / (camera.projectionMatrix.elements[5]! * height);
    if (lens.value && changed) {
      changed = false;
      for (const points of heads.values()) for (const p of points) {
        const k = glow.next(), a = glow.array, c = colours[p.kind]!;
        a[k] = p.x; a[k + 1] = p.y; a[k + 2] = p.z;
        a[k + 4] = c[0]; a[k + 5] = c[1]; a[k + 6] = c[2];
      }
      glow.done();
    }
    glow.mesh.visible = lens.value > 0 && heads.size > 0;
  };
  /** A sign falls this way; `done` hears once it lies. */
  const fall = (name: string, x: number, z: number, dx: number, dz: number, done: () => void) => boards.fall(name, x, z, dx, dz, done);
  return { grid, road, fall, follow, group: poles.group, casters: poles.casters };
}
export type Street = Awaited<ReturnType<typeof street>>;
