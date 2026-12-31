// SPDX-License-Identifier: GPL-3.0-or-later
/** Files fetched together. Drop the group once its last member has been read. */
type Entry = [string, number, number, number];
const groups = new Map<string, { bytes: Promise<ArrayBuffer>; read: Set<string> }>();
async function get(path: string): Promise<Response> {
  const r = await fetch(path); if (!r.ok) throw Error(`Could not load ${path} (${r.status})`); return r;
}
/** None from a server that was started without the groups: it answers with the page, and gives each file by itself. */
let list: Promise<Record<string, Entry> | undefined> | undefined;
const listed = () => (list ??= get('/files.json').then(r => (r.headers.get('content-type')?.includes('json') ? r.json() as Promise<Record<string, Entry>> : undefined)));
/** Whether there is such a file. Those for phones may not have been made. */
export const has = async (path: string): Promise<boolean> => { const index = await listed(); return !index || path in index; };
export async function file(path: string): Promise<ArrayBuffer> {
  const index = await listed();
  if (!index) return (await get(path)).arrayBuffer();
  const entry = index[path]; if (!entry) throw Error(`Missing file ${path}`);
  const [key, at, size, count] = entry;
  let group = groups.get(key);
  if (!group) {
    const bytes = get(`/assets/${key}.pack`).then(r => r.arrayBuffer());
    groups.set(key, group = { bytes, read: new Set() });
  }
  try {
    const bytes = await group.bytes;
    if (at < 0 || size <= 0 || at + size > bytes.byteLength) throw Error(`Incomplete file ${path}`);
    group.read.add(path); if (group.read.size === count) groups.delete(key);
    return bytes.slice(at, at + size);
  } catch (e) { groups.delete(key); throw e; }
}
