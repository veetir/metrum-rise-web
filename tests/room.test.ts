// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Room } from '../src/render/room.ts';

test('no two pieces share a place, and all of it comes back', () => {
  const room = new Room(), all = 5000, used = new Uint8Array(all), held: [number, number][] = []; room.reset(all);
  let seed = 3, full = 0; const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let k = 0; k < 4000; k++) {
    if (random() < 0.6) {
      const many = 1 + Math.floor(random() * 300), at = room.take(many); if (at === undefined) { full++; continue; }
      assert.ok(at >= 0 && at + many <= all); for (let i = at; i < at + many; i++) { assert.equal(used[i], 0); used[i] = 1; } held.push([at, many]);
    } else if (held.length) { const [[at, many]] = held.splice(Math.floor(random() * held.length), 1) as [[number, number]]; used.fill(0, at, at + many); room.give(at, many); }
    assert.ok(used.lastIndexOf(1) < room.end);
  }
  assert.ok(full > 10); for (const [at, many] of held) room.give(at, many); assert.equal(room.end, 0); assert.equal(room.take(all), 0);
});
