// SPDX-License-Identifier: GPL-3.0-or-later
import { renderGroup, uniform, uniformArray } from 'three/tsl';

/**
 * A value that is the same for all that is drawn. It is sent to the graphics card once for a picture;
 * a plain `uniform` is sent for every mesh that uses it, each time it changes.
 */
export const shared = ((value: never) => (uniform(value) as unknown as { setGroup(g: unknown): unknown }).setGroup(renderGroup)) as unknown as typeof uniform;
export const sharedArray = ((values: never, type: never) => (uniformArray(values, type) as unknown as { setGroup(g: unknown): unknown }).setGroup(renderGroup)) as unknown as typeof uniformArray;
