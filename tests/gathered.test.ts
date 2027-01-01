// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gathered } from '../src/render/gathered.ts';

/** A graphics card that keeps what is in its buffers, and does a job's copies when the job is sent. */
function card() {
  const told: string[] = [];
  class Buffer { data: Uint8Array; gone = false; constructor(size: number) { this.data = new Uint8Array(size); } destroy() { this.gone = true; } }
  class Queue {
    writeBuffer(to: Buffer, offset: number, data: Uint8Array, from = 0, size = data.length) { told.push(`wrote ${size}`); to.data.set(data.subarray(from, from + size), offset); }
    submit(jobs: (() => void)[]) { told.push(`${jobs.length} jobs`); for (const job of jobs) job(); }
  }
  const device = { createBuffer: (d: { size: number }) => new Buffer(d.size), createCommandEncoder: () => { const all: (() => void)[] = []; return { finish: () => () => all.forEach(c => c()), copyBufferToBuffer: (a: Buffer, i: number, b: Buffer, j: number, n: number) => all.push(() => { assert.ok(!b.gone); b.data.set(a.data.subarray(i, i + n), j); }) }; } };
  const queue = Object.create(Queue.prototype) as Queue; gathered(device as never, queue as never, Buffer.prototype as never);
  return { told, Buffer, queue: queue as unknown as { writeBuffer(to: Buffer, at: number, data: ArrayBufferView | ArrayBuffer, from?: number, size?: number): void; submit(jobs: unknown[]): void } };
}

test('all writes go with the next job, ahead of it, the last one last', () => {
  const { told, Buffer, queue } = card(), to = new Buffer(16); let seen: number[] = [];
  queue.writeBuffer(to, 4, new Uint8Array([1, 2, 3, 4])); queue.writeBuffer(to, 4, new Uint8Array([5, 6, 7, 8])); assert.deepEqual(told, []);
  queue.submit([() => { seen = [...to.data.subarray(0, 8)]; }]); assert.deepEqual(told, ['wrote 4', '2 jobs']); assert.deepEqual(seen, [0, 0, 0, 0, 5, 6, 7, 8]);
  queue.submit([() => {}]); assert.deepEqual(told, ['wrote 4', '2 jobs', '1 jobs']);
});
test('a part of an array is counted in its numbers, of a plain buffer in bytes', () => {
  const { Buffer, queue } = card(), to = new Buffer(8), all = new Uint16Array([9, 1, 2, 3, 4]);
  queue.writeBuffer(to, 0, all.subarray(1), 1, 2); queue.writeBuffer(to, 4, all.buffer, 2, 4); queue.submit([]);
  assert.deepEqual([...new Uint16Array(to.data.buffer)], [2, 3, 1, 2]);
});
test('a buffer let go of is there until its writes are done', () => {
  const { Buffer, queue } = card(), to = new Buffer(4), other = new Buffer(4);
  queue.writeBuffer(to, 0, new Uint8Array(4)); to.destroy(); other.destroy(); assert.deepEqual([to.gone, other.gone], [false, true]); queue.submit([]); assert.ok(to.gone);
});
test('a large write goes by itself, after the small ones before it', () => {
  const { told, Buffer, queue } = card(), to = new Buffer(300 * 1024);
  queue.writeBuffer(to, 0, new Uint8Array([1, 1, 1, 1])); queue.writeBuffer(to, 0, new Uint8Array(300 * 1024).fill(2)); queue.submit([]);
  assert.deepEqual(told, ['wrote 4', '1 jobs', 'wrote 307200', '0 jobs']); assert.equal(to.data[0], 2);
});
test('writes over a part of each other stay in order', () => {
  const { Buffer, queue } = card(), to = new Buffer(8); const four = (n: number) => new Uint8Array(4).fill(n);
  queue.writeBuffer(to, 0, four(1)); queue.writeBuffer(to, 0, new Uint8Array(8).fill(2)); queue.writeBuffer(to, 0, four(3)); queue.submit([]); assert.deepEqual([...to.data], [3, 3, 3, 3, 2, 2, 2, 2]);
});
test('what does not fit any more goes after what is there', () => {
  const { told, Buffer, queue } = card(), a = new Buffer(200 * 1024), b = new Buffer(200 * 1024);
  queue.writeBuffer(a, 0, new Uint8Array(200 * 1024).fill(3)); queue.writeBuffer(b, 0, new Uint8Array(200 * 1024).fill(4)); queue.submit([]);
  assert.deepEqual(told, ['wrote 204800', '1 jobs', 'wrote 204800', '1 jobs']); assert.deepEqual([a.data[9], b.data[9]], [3, 4]);
});
