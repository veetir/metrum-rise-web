// SPDX-License-Identifier: GPL-3.0-or-later
/** What the land along the streets can be for. */
export const USES = ['home_low', 'home_medium', 'home_high', 'shop_low', 'shop_medium', 'industrial', 'keep_empty'] as const;
export type Use = typeof USES[number];
/** The colour each is shown in. */
export const INK: Record<Use, string> = { home_low: '#2dbe60', home_medium: '#239454', home_high: '#187442', shop_low: '#2f7df6', shop_medium: '#265fd2', industrial: '#d8b22b', keep_empty: '#8d959c' };
