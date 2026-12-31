// SPDX-License-Identifier: GPL-3.0-or-later
/** Land types painted by hand, one number a sample: the type, and whether bedrock was laid bare or covered there. */

export const WATER = 11, BARE = 16, COVERED = 32;
/** What the brush lays: a type, or a word about the rock. */
export type Paint = { readonly type: number } | { readonly rock: typeof BARE | typeof COVERED };
