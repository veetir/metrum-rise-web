// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { settingsFrom } from '../src/ui/settings.ts';
import { MAPS } from '../src/world/maps.ts';

const usual = { volume: 1, sharpness: 'normal', rate: true };
test('settings come back as they were kept', () => {
  const mine = { volume: 0, sharpness: 'fast', rate: false };
  assert.deepEqual(settingsFrom(JSON.stringify(mine)), mine);
});
test('what makes no sense is as usual', () => {
  for (const text of [null, '', 'null', '7', '{', '{"volume":2,"sharpness":"toString","rate":"no"}']) assert.deepEqual(settingsFrom(text), usual, String(text));
});
test('every map has its files', () => {
  for (const { id } of MAPS) for (const file of [`world/${id}/world.json`, `ui/maps/${id}.jpg`]) assert.ok(existsSync(new URL(`../public/${file}`, import.meta.url)), file);
});
