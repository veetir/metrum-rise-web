// SPDX-License-Identifier: GPL-3.0-or-later
/** Gathered at a time; what is larger is written by itself. */
const MOST = 256 * 1024;
/**
 * A picture takes hundreds of small writes, and each costs a phone's Safari time and memory. This sends them as one, and copies them to their places in the
 * first of the page's own jobs. Of writes to the same place only the last is sent.
 */
export function gathered(device: GPUDevice, queues: GPUQueue = GPUQueue.prototype, buffers: GPUBuffer = GPUBuffer.prototype): void {
  const { writeBuffer, submit } = queues, { destroy } = buffers, room = new Uint8Array(MOST), block = device.createBuffer({ size: MOST, usage: 4 | 8 /* copied from and to */ });
  /** Of each write its buffer, its place there, its bytes and its place in `room`; of each buffer the last write to it. */
  const to: GPUBuffer[] = [], where: number[] = [], last = new Map<GPUBuffer, number>(), doomed: GPUBuffer[] = []; let at = 0;
  const send = (queue: GPUQueue, after: readonly GPUCommandBuffer[]) => {
    if (at) {
      writeBuffer.call(queue, block, 0, room, 0, at); const copies = device.createCommandEncoder();
      for (let i = 0; i < to.length; i++) copies.copyBufferToBuffer(block, where[i * 3 + 2]!, to[i]!, where[i * 3]!, where[i * 3 + 1]!);
      after = [copies.finish(), ...after]; to.length = where.length = at = 0; last.clear();
    }
    submit.call(queue, after); for (const b of doomed) destroy.call(b); doomed.length = 0;
  };
  queues.writeBuffer = function (this: GPUQueue, buffer, offset, data: GPUAllowSharedBufferSource, from = 0, size?: number) {
    const view = ArrayBuffer.isView(data), unit = (view && (data as Uint8Array).BYTES_PER_ELEMENT) || 1, long = size === undefined ? data.byteLength - from * unit : size * unit;
    if (!long) return;
    if (long > MOST) { if (last.has(buffer)) send(this, []); writeBuffer.call(this, buffer, offset, data, from, size); return; }
    let i = last.get(buffer);
    if (i === undefined || where[i * 3] !== offset || where[i * 3 + 1] !== long) { if (at + long > MOST) send(this, []); i = to.length; to.push(buffer); where.push(offset, long, at); at += long; last.set(buffer, i); }
    room.set(new Uint8Array((view ? data.buffer : data) as ArrayBuffer, (view ? data.byteOffset : 0) + from * unit, long), where[i * 3 + 2]!);
  } as GPUQueue['writeBuffer'];
  queues.submit = function (this: GPUQueue, jobs) { send(this, [...jobs]); } as GPUQueue['submit'];
  // What is still to be written to has to live until then.
  buffers.destroy = function (this: GPUBuffer) { if (last.has(this)) doomed.push(this); else destroy.call(this); } as GPUBuffer['destroy'];
}
