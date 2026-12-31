// SPDX-License-Identifier: GPL-3.0-or-later
import type { Bedrock } from '../src/world/bedrock.ts';
import type { Rect } from '../src/world/terrain.ts';
/** A land without rock, for the tests that are about something else. */
export const SOIL = { over: () => 0, reshaped() {}, retyped() {}, graded() {}, settle() {}, reach: (r: Readonly<Rect>) => r } as unknown as Bedrock;
