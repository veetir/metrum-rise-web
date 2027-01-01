// SPDX-License-Identifier: GPL-3.0-or-later
/** One repeated grid. An outer square takes four times the land of an inner one. */
import * as THREE from 'three/webgpu';
import { attribute, float, max, normalize, positionGeometry, smoothstep, texture, uniform, varying, vec2, vec3 } from 'three/tsl';
import { HANDHELD } from '../ui/handheld.ts';
import type { World } from '../world/world.ts';
import type { V3 } from './light';
import { Wedge } from './wedge.ts';

const SIDE = 32, REACH = 128, PIECE = 4;
type Meets = (x0: number, z0: number, x1: number, z1: number) => boolean;
/** Sunk this far, a sample is a hole: no triangle that meets there is drawn. */
export const HOLE = 1000;

/** `sunk`: how far below the land it is drawn, where a finer ground lies on it; more so the coarser it is itself. */
export function terrain(world: World, relief: THREE.Texture, sunk?: THREE.Texture) {
  const { cell, samples, lake } = world.header;
  const geometry = new THREE.InstancedBufferGeometry();
  const grid = new THREE.PlaneGeometry(SIDE, SIDE, SIDE, SIDE);
  grid.rotateX(-Math.PI / 2).translate(SIDE / 2, 0, SIDE / 2);
  geometry.setIndex(grid.index);
  geometry.setAttribute('position', grid.getAttribute('position'));
  // At most (REACH / SIDE + 2)^2 parents are split at a level.
  const extent = world.half + 720, levels = Math.ceil(Math.log2(2 * extent / (SIDE * cell)));
  const tiles = new THREE.InstancedBufferAttribute(new Float32Array(3 * (1 + 4 * levels * (REACH / SIDE + 2) ** 2)), 3);
  /** Those a phone draws: what lies in the view. */ const seen = HANDHELD ? tiles.clone() : tiles, wedge = new Wedge();
  geometry.setAttribute('tile', seen);
  const centre = uniform(new THREE.Vector2()), tile = attribute<'vec3'>('tile', 'vec3');
  const at = positionGeometry.xz.mul(tile.z).add(tile.xy);
  // Collapse odd vertices onto their even neighbours before a parent replaces its children.
  const far = at.sub(centre).abs().div(tile.z);
  const blend = smoothstep(REACH * 0.78, REACH, max(far.x, far.y));
  const xz = at.sub(positionGeometry.xz.round().mod(2).mul(tile.z).mul(blend));
  const uv = xz.add(world.half).div(cell).add(0.5).div(samples);
  const here = texture(relief, uv).level(float(0)), h = (x: number, z: number) => texture(relief, uv.add(vec2(x / samples, z / samples))).level(float(0)).r;
  const normal = varying(normalize(vec3(h(-1, 0).sub(h(1, 0)), 2 * cell, h(0, -1).sub(h(0, 1))))) as V3;
  const under = sunk ? texture(sunk, uv).level(float(0)).r : float(0);
  // A corner that is no number takes its triangles with it.
  const none = uniform(NaN), low = under.greaterThan(HOLE / 2).select(none, under.mul(tile.z.div(cell)));
  const position = vec3(xz.x, here.r.add(lake).sub(low), xz.y) as V3;
  const cursor = vec3(xz.x, max(position.y, here.g.add(lake + 0.15)), xz.y) as V3;

  // Pieces of the same tiles for what is drawn over a part of the land: only those that meet it, on the very same corners.
  const over = new THREE.InstancedBufferGeometry(), some = new THREE.InstancedBufferAttribute(new Float32Array(tiles.array.length * (SIDE / PIECE) ** 2), 3), piece = new THREE.PlaneGeometry(PIECE, PIECE, PIECE, PIECE).rotateX(-Math.PI / 2).translate(PIECE / 2, 0, PIECE / 2);
  over.setIndex(piece.index); over.setAttribute('position', piece.getAttribute('position')); over.setAttribute('tile', some); over.instanceCount = 0;
  let pieces = 0;
  const split = (x: number, z: number, side: number, step: number, meets: Meets) => {
    // A corner on its way to its neighbour is up to a step off.
    const wide = side * step; if (!meets(x - step, z - step, x + wide + step, z + wide + step)) return;
    if (side === PIECE) { some.setXYZ(pieces++, x, z, step); return; }
    const w = wide / 2; split(x, z, side / 2, step, meets); split(x + w, z, side / 2, step, meets); split(x, z + w, side / 2, step, meets); split(x + w, z + w, side / 2, step, meets);
  };
  const pick = (meets: Meets) => {
    pieces = 0; for (let k = 0; k < count; k++) split(tiles.getX(k), tiles.getY(k), SIDE, tiles.getZ(k), meets);
    if (pieces) { some.clearUpdateRanges(); some.addUpdateRange(0, pieces * 3); some.needsUpdate = true; } over.instanceCount = pieces;
  };

  let count = 0;
  const visit = (x: number, z: number, step: number) => {
    const wide = SIDE * step;
    if (x >= extent || z >= extent || x + wide <= -extent || z + wide <= -extent) return;
    const eye = centre.value;
    if (step > cell && Math.max(x - eye.x, z - eye.y, eye.x - x - wide, eye.y - z - wide) < step * REACH / 2) {
      const w = wide / 2, next = step / 2;
      visit(x, z, next); visit(x + w, z, next); visit(x, z + w, next); visit(x + w, z + w, next);
    } else tiles.setXYZ(count++, x, z, step);
  };
  const follow = (camera: THREE.PerspectiveCamera) => {
    const { x: ex, z: ez } = camera.position; centre.value.set(ex, ez);
    const step = cell * 2 ** levels, start = -SIDE * step / 2;
    count = 0; visit(start, start, step);
    let shown = count;
    if (HANDHELD) {
      wedge.of(camera); shown = 0;
      // A corner on its way to its neighbour is up to a step off.
      for (let k = 0; k < count; k++) { const x = tiles.getX(k), z = tiles.getY(k), step = tiles.getZ(k), half = SIDE * step / 2; if (wedge.meets(x + half, z + half, half + step)) seen.setXYZ(shown++, x, z, step); }
    }
    seen.needsUpdate = true; geometry.instanceCount = shown;
  };
  return { geometry, over, pick, normal, position, cursor, follow };
}
