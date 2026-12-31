// SPDX-License-Identifier: GPL-3.0-or-later
/** The player's cities in the browser's own store, the one that goes on on each map and the saves with a name: the city itself, and apart from it a few words that say what it is. */

/** What the menu says of a city without opening it. */
export interface Note { readonly map: string; readonly day: number; readonly residents: number; readonly at: number; /** Where the player was looking, as `Fly.view` takes it. */ readonly view: readonly number[] }
/** A city the player gave a name. Its `map` is where it stands in the store; `of` is the map it is on. */
export interface Save extends Note { readonly of: string; readonly name: string; readonly bytes: number }

const NAME = 'metrum-rise', CITIES = 'cities', NOTES = 'notes';
const done = <T>(ask: IDBRequest<T>): Promise<T> => new Promise((well, fail) => { ask.onsuccess = () => well(ask.result); ask.onerror = () => fail(ask.error); });
/** A write counts once it is on the disk. */
const ended = (t: IDBTransaction): Promise<void> => new Promise((well, fail) => { t.oncomplete = () => well(); t.onabort = t.onerror = () => fail(t.error); });

let base: Promise<IDBDatabase> | undefined;
const store = (): Promise<IDBDatabase> => base ??= (() => { const ask = indexedDB.open(NAME, 1); ask.onupgradeneeded = () => { ask.result.createObjectStore(CITIES); ask.result.createObjectStore(NOTES, { keyPath: 'map' }); }; return done(ask); })();

const all = async (): Promise<(Note | Save)[]> => done((await store()).transaction(NOTES).objectStore(NOTES).getAll() as IDBRequest<(Note | Save)[]>);
const named = (n: Note | Save): n is Save => 'name' in n;
/** The cities that go on, one a map. */
export const notes = async (): Promise<Note[]> => (await all()).filter(n => !named(n));
/** The saves with a name, the newest first. */
export const saves = async (): Promise<Save[]> => (await all()).filter(named).sort((a, b) => b.at - a.at);
/** The place of a save in the store; no map is called so. */
const place = (name: string) => `save/${name}`;
/** Copies one city over another. Nothing has changed until the copy is whole. */
async function copy(from: string, note: (city: ArrayBuffer) => Note | Save): Promise<void> {
  const t = (await store()).transaction([CITIES, NOTES], 'readwrite', { durability: 'strict' }), over = ended(t), city = await done(t.objectStore(CITIES).get(from) as IDBRequest<ArrayBuffer | undefined>);
  if (!city) { t.abort(); await over.catch(() => {}); throw new Error(`There is no city ${from}.`); }
  const n = note(city); t.objectStore(CITIES).put(city, n.map); t.objectStore(NOTES).put(n); await over;
}
/** Gives the city that goes on on a map a name, in place of the save that had it. */
export const name = (city: Note, called: string): Promise<void> => copy(city.map, ({ byteLength }) => ({ ...city, map: place(called), of: city.map, name: called, bytes: byteLength, at: Date.now() }));
/** The save goes on on its map, in place of the city there. */
export const open = ({ of, map, day, residents, at, view }: Save): Promise<void> => copy(map, () => ({ map: of, day, residents, at, view }));
export const kept = async (map: string): Promise<ArrayBuffer | undefined> => done((await store()).transaction(CITIES).objectStore(CITIES).get(map) as IDBRequest<ArrayBuffer | undefined>);
/** The old one stays until the new one is whole. */
export async function keep(note: Note, city: ArrayBuffer): Promise<void> {
  const t = (await store()).transaction([CITIES, NOTES], 'readwrite', { durability: 'strict' }); t.objectStore(CITIES).put(city, note.map); t.objectStore(NOTES).put(note); await ended(t);
}
/** Puts a city from elsewhere among the saves; one that is there already keeps its name, and this one gets a number. */
export async function add(save: Omit<Save, 'map' | 'bytes' | 'at'>, city: ArrayBuffer): Promise<void> {
  const taken = new Set((await saves()).map(s => s.name)); let { name } = save; for (let n = 2; taken.has(name); n++) name = `${save.name} ${n}`;
  await keep({ ...save, name, map: place(name), bytes: city.byteLength, at: Date.now() } as Save, city);
}
export async function drop(map: string): Promise<void> { const t = (await store()).transaction([CITIES, NOTES], 'readwrite'); t.objectStore(CITIES).delete(map); t.objectStore(NOTES).delete(map); await ended(t); }
