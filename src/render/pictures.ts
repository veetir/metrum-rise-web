// SPDX-License-Identifier: GPL-3.0-or-later
/** Houses' and vehicles' pictures. A phone has no room for them whole: it gets copies of its own, made by `tools/phone_pictures.py` and `tools/shrink_pictures.py`. */
import * as THREE from 'three/webgpu';
import { file, has } from '../files.ts';
import { HANDHELD } from '../ui/handheld.ts';

/** Every layer of an array of pictures is written with the whole array beside it, and Safari sends all of that to its graphics process each time: 64 layers of 8 MB are half a gigabyte there. This gives it the one layer. It is set for every queue: Safari lets go of `device.queue` and of what was set on it. */
export function sparing(queues: GPUQueue = GPUQueue.prototype): void {
  const write = queues.writeTexture;
  queues.writeTexture = function (this: GPUQueue, to, data: GPUAllowSharedBufferSource, layout, size: GPUExtent3DDict) {
    const { height = 1, depthOrArrayLayers = 1 } = size, { offset = 0, bytesPerRow = Infinity, rowsPerImage = height } = layout, bytes = Math.min(bytesPerRow * rowsPerImage, data.byteLength - offset);
    if (depthOrArrayLayers > 1 || bytes === data.byteLength) { write.call(this, to, data, layout, size); return; }
    const [whole, from] = ArrayBuffer.isView(data) ? [data.buffer, data.byteOffset] : [data, 0];
    write.call(this, to, new Uint8Array(whole as ArrayBuffer, from + offset, bytes), { bytesPerRow, rowsPerImage }, size);
  } as GPUQueue['writeTexture'];
}
const pending = new Set<THREE.Texture>();
export function upload(renderer: THREE.WebGPURenderer): void {
  for (const t of pending) handOver(renderer, t);
}
export async function unpack(path: string, limit = Infinity): Promise<THREE.Texture> {
  const as: ImageBitmapOptions = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
  let bitmap = await createImageBitmap(new Blob([await file(path)]), as); const share = limit / Math.max(bitmap.width, bitmap.height);
  if (share < 1) { const whole = bitmap; bitmap = await createImageBitmap(whole, { ...as, resizeWidth: Math.round(whole.width * share), resizeHeight: Math.round(whole.height * share), resizeQuality: 'high' }); whole.close(); }
  const t = new THREE.Texture(bitmap); t.needsUpdate = true; t.flipY = false; pending.add(t); return t;
}
/** So many are unpacked at once; hundreds would each need room of their own. */
const AT_ONCE = 8;
let busy = 0; const waiting: (() => void)[] = [];
/** Where a picture is fetched from. */
export const pictureAt = (path: string): string => (HANDHELD ? `/phone${path}` : path);
const inLine = async <T>(work: () => Promise<T>): Promise<T> => {
  if (busy >= AT_ONCE) await new Promise<void>(go => waiting.push(go)); else busy++;
  try { return await work(); } finally { const next = waiting.shift(); if (next) next(); else busy--; }
};
/** Houses, vehicles and trees. A phone gets them as its graphics card reads them, a quarter of the room or less, if they were made. */
export const picture = (path: string, limit = Infinity): Promise<THREE.Texture> => inLine(async () => { const small = pictureAt(path).replace('.webp', '.astc'); return HANDHELD && await has(small) ? blocks(small) : unpack(path, limit); });
const FORMATS: Readonly<Record<number, THREE.CompressedPixelFormat>> = { 4: THREE.RGBA_ASTC_4x4_Format, 6: THREE.RGBA_ASTC_6x6_Format };
/** A file of `tools/phone_pictures.py`: width, height, side of a block, and the blocks of every size, the largest first. */
export function sizesOf(file: ArrayBuffer): { wide: number; high: number; block: number; sizes: { data: Uint8Array<ArrayBuffer>; width: number; height: number }[] } {
  const [wide, high, block] = new Uint16Array(file, 0, 3) as unknown as [number, number, number], sizes = []; let at = 6;
  for (let width = wide, height = high; ; width = Math.max(width >> 1, 1), height = Math.max(height >> 1, 1)) {
    const long = Math.ceil(width / block) * Math.ceil(height / block) * 16; sizes.push({ data: new Uint8Array(file, at, long), width, height }); at += long;
    if (width === 1 && height === 1) return { wide, high, block, sizes };
  }
}
async function blocks(path: string): Promise<THREE.Texture> {
  const { wide, high, block, sizes } = sizesOf(await file(path)), t = new THREE.CompressedTexture(sizes, wide, high, FORMATS[block]);
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
  // Once it is on the graphics card, the page's own copy goes.
  t.onUpdate = () => { for (const s of sizes) s.data = NONE; }; return t;
}
const NONE = new Uint8Array(0);
/** Puts a picture on the graphics card and lets go of the page's own copy. */
export function handOver(renderer: THREE.WebGPURenderer, t: THREE.Texture): void {
  pending.delete(t); renderer.initTexture(t); const image: unknown = t.image; if (!(image instanceof ImageBitmap)) return;
  t.image = { width: image.width, height: image.height }; image.close();
}
