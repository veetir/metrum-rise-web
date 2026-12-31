// SPDX-License-Identifier: GPL-3.0-or-later
/** What the planting brushes can hold. */
import { inYards, type PresetId } from '../world/plants.ts';
import type { Paint } from '../world/types.ts';

export type Planting = { readonly preset: PresetId } | { readonly paint: Paint } | { readonly line: 'hedge' } | { readonly clears: true };
export type Hand = 'preset' | 'yard' | 'paint' | 'clears' | 'line';
export const handOf = (p: Planting): Hand => ('preset' in p ? (inYards(p.preset) ? 'yard' : 'preset') : 'line' in p ? 'line' : 'paint' in p ? 'paint' : 'clears');
/** Radius in metres, least and most. A planting brush at its least sets out single plants. */
export const SIZES: Record<Hand, readonly [number, number]> = { preset: [1, 256], yard: [1, 64], paint: [8, 256], clears: [1, 1024], line: [1, 1] };
