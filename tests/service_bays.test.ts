// SPDX-License-Identifier: GPL-3.0-or-later
// The simulation gives a waste station and a street depot one vehicle for each loading bay. Packs older than the simulation have none there, and nobody fetches the garbage or sweeps.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const packs = JSON.parse(readFileSync(new URL('../public/sim/packs.json', import.meta.url), 'utf8')) as { manifest: string }[];

for (const base of ['jateasema', 'katuvarikko']) test(`${base} has bays for its vehicles`, () => {
  const found = packs.find(({ manifest }) => manifest.includes(`asset_id = "building.government.${base}"`));
  assert.ok(found?.manifest.includes('type = "loading_bay"'), 'public/sim/packs.json is from an older game than the simulation: npm run assets');
});
