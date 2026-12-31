// SPDX-License-Identifier: GPL-3.0-or-later
/** What a corner of a road's or a lot's surface says of itself. */
/** What a piece of surface is made of. */
export const ZONE = { asphalt: 0, kerb: 1, walk: 2, gravel: 3, bank: 4, concrete: 5, paint: 6, lawn: 7 } as const;
/** Concrete inside a tunnel, where no sun comes. */
export const LINED = ZONE.concrete + 0.25;
/** Floats of a vertex: place 3, normal 3, across, along, to go, half width, zone, paint, crossing here, crossing there. */
export const VERTEX = 14;
export interface Surface { vertices: Float32Array; index: Uint32Array }
