// SPDX-License-Identifier: GPL-3.0-or-later
import type * as THREE from 'three/webgpu';
import { HANDHELD } from '../ui/handheld.ts';
/** So many things are drawn for the first time in one picture. All in one took a phone's browser a gigabyte, and the phone closed it. */
const AT_ONCE = HANDHELD ? 6 : 32;
/**
 * Draws everything of a scene once, also what nobody sees yet, so that no frame has to stop for what comes into view first.
 * Pipelines belong to where they draw to, so this goes through the frame's own `render`, mirrors and all; `drawn` waits for the graphics card.
 */
export async function drawAll(scene: THREE.Scene, render: () => void, drawn: () => Promise<unknown>, water?: THREE.Object3D): Promise<void> {
  const back: (() => void)[] = [], meshes: THREE.Object3D[] = [];
  scene.traverse(o => {
    const { visible, frustumCulled } = o, { mask } = o.layers, m = o as THREE.Mesh, g = m.geometry as THREE.InstancedBufferGeometry | undefined, many = g?.isInstancedBufferGeometry ? g.instanceCount : undefined;
    // Hidden vehicles already have the vertex layout of their near model.
    if (m.isMesh && !g?.attributes.position) return;
    back.push(() => { o.visible = visible; o.frustumCulled = frustumCulled; o.layers.mask = mask; if (many !== undefined) g!.instanceCount = many; });
    o.visible = true; o.frustumCulled = false; if (many !== undefined) g!.instanceCount = 1; if (m.isMesh && o.parent !== water) { o.layers.mask = 0; meshes.push(o); }
  });
  try { for (let i = 0; i < meshes.length; i += AT_ONCE) { const now = meshes.slice(i, i + AT_ONCE); for (const o of now) o.layers.mask = 1; render(); await drawn(); for (const o of now) o.layers.mask = 0; } } finally { for (const b of back) b(); }
}
