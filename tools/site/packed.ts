// SPDX-License-Identifier: GPL-3.0-or-later
/** Files served with gzip. World grids already have their own compression. */
export const packed = /^\/(?:sim\/.+\.(wasm|tables|json)|assets\/[a-f0-9]+\.pack|(?:cars|sites|people|aircraft|low|sky|street|models)\/.+\.(?:bin|glb))$/;
