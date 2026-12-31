// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inTab } from '../src/ui/handheld.ts';

test('only a phone whose browser says it is not on the home screen is told of it', () => {
  assert.ok(inTab(true, { standalone: false }));
  assert.ok(!inTab(true, { standalone: true }), 'opened from the home screen'); assert.ok(!inTab(true, {}), 'a phone that cannot'); assert.ok(!inTab(false, { standalone: false }), 'a computer');
});
