// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sparing } from '../src/render/pictures.ts';

type Write = [to: unknown, data: Uint8Array, layout: GPUTexelCopyBufferLayout, size: unknown];
const queue = () => { const wrote: Write[] = [], q = { writeTexture: (...w: Write) => { wrote.push(w); } } as unknown as GPUQueue; sparing(q); return { q, wrote }; };
const to = {} as GPUTexelCopyTextureInfo;

test('of an array of pictures only the layer that is written goes along', () => {
  // Three layers of 2 x 2 pixels of 4 bytes, a little into their buffer.
  const { q, wrote } = queue(), all = new Uint8Array(new ArrayBuffer(56), 8, 48); all.forEach((_, i) => { all[i] = i; });
  for (let layer = 0; layer < 3; layer++) q.writeTexture(to, all, { offset: layer * 16, bytesPerRow: 8 }, { width: 2, height: 2 });
  assert.deepEqual(wrote.map(([, data, { offset = 0 }]) => [data.length, data[0], offset]), [[16, 0, 0], [16, 16, 0], [16, 32, 0]]);
});
test('packed pictures count rows of blocks', () => { const { q, wrote } = queue(); q.writeTexture(to, new Uint8Array(128), { offset: 64, bytesPerRow: 32, rowsPerImage: 2 }, { width: 8, height: 8 }); assert.equal(wrote[0]![1].length, 64); });
test('one picture, and several layers at once, go as they are', () => {
  const { q, wrote } = queue(), data = new Uint8Array(32); q.writeTexture(to, data, { bytesPerRow: 8 }, { width: 2, height: 4 }); q.writeTexture(to, data, { bytesPerRow: 8 }, { width: 2, height: 2, depthOrArrayLayers: 2 });
  assert.ok(wrote.every(w => w[1] === data));
});
