// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Sim, type Port } from '../src/sim/sim.ts';
import { FROM, SAID, shuffled, STEPS } from '../src/ui/loading.ts';

const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
test('the game goes through every step in turn', () => {
  assert.deepEqual([...main.matchAll(/loading\.next\('([^']+)'\)/g)].map(m => m[1]), STEPS.slice(1));
});
test('everything is said once, and more coffee comes after coffee', () => {
  for (let n = 0; n < 50; n++) { const all = shuffled(); assert.equal(new Set(all).size, SAID.length + 1); assert.equal(all.length, SAID.length + 1); assert.equal(all.indexOf('Boiling more coffee'), all.indexOf('Boiling the coffee') + 1); }
});
test('the bar has a place for every step and only goes forward', () => {
  assert.equal(FROM.length, STEPS.length + 1); assert.equal(FROM[0], 0); assert.equal(FROM.at(-1), 100);
  for (let i = 1; i < FROM.length; i++) assert.ok(FROM[i]! > FROM[i - 1]!);
});
test('the page hears how much of the simulation has arrived', () => {
  const port: Port = { postMessage() {}, onmessage: null }, sim = new Sim(port), heard: number[] = []; sim.arrives = share => { heard.push(share); };
  port.onmessage!({ data: { arrived: 0.5 } } as MessageEvent); assert.deepEqual(heard, [0.5]); assert.equal(sim.pieces.length, 0);
});
