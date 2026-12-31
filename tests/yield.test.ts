// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import { yieldSoon } from '../src/ui/yield.ts';

test('a browser without a yield of its own gets one that goes on in order', async () => {
  const scope = globalThis as unknown as { scheduler?: { yield(): Promise<void> } | undefined }, had = Object.getOwnPropertyDescriptor(globalThis, 'scheduler');
  Object.defineProperty(globalThis, 'scheduler', { value: undefined, writable: true, configurable: true });
  yieldSoon(); const order: number[] = [];
  await Promise.all([1, 2, 3].map(async n => { await scope.scheduler!.yield(); order.push(n); })); assert.deepEqual(order, [1, 2, 3]);
  const own = () => Promise.resolve(); scope.scheduler = { yield: own }; yieldSoon(); assert.equal(scope.scheduler.yield, own);
  if (had) Object.defineProperty(globalThis, 'scheduler', had); process.exitCode = 0; setTimeout(() => process.exit(), 50).unref();
});
