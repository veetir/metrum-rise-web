// SPDX-License-Identifier: GPL-3.0-or-later
/** A city as a file: a save as the browser's store has it, its few words on the first line and the city after it, packed by gzip, whose sum tells when anything is damaged. */
import type { Save } from './shelf.ts';

type Told = Omit<Save, 'map' | 'bytes' | 'at'>;
/** What the simulation writes first in a city. */
const FIRST = 'MRTABLE1', END = 10;
const through = (what: Blob, by: CompressionStream | DecompressionStream) => new Response(what.stream().pipeThrough(by as ReadableWritablePair<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>));

export async function pack({ of, name, day, residents, view }: Told, city: ArrayBuffer): Promise<File> {
  const told: Told = { of, name, day, residents, view };
  const packed = await through(new Blob([JSON.stringify(told), '\n', city]), new CompressionStream('gzip')).blob();
  return new File([packed], `${name.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'City'}.metrum`, { type: 'application/octet-stream' });
}

/** The save in a file; fails when it is damaged, no city, or on none of these maps. */
export async function unpack(file: Blob, maps: readonly string[]): Promise<{ told: Told; city: ArrayBuffer }> {
  const all = new Uint8Array(await through(file, new DecompressionStream('gzip')).arrayBuffer()), end = all.indexOf(END), text = new TextDecoder();
  if (end < 0 || text.decode(all.subarray(end + 1, end + 1 + FIRST.length)) !== FIRST) throw new Error('There is no city in the file.');
  const { of, name, day, residents, view } = JSON.parse(text.decode(all.subarray(0, end))) as Told, whole = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;
  if (!maps.includes(of) || typeof name !== 'string' || !name.trim() || !whole(day) || !whole(residents) || !Array.isArray(view) || view.length !== 6 || !view.every(Number.isFinite)) throw new Error('What the file says of its city makes no sense.');
  return { told: { of, name: name.trim().slice(0, 40), day, residents, view }, city: all.slice(end + 1).buffer };
}
