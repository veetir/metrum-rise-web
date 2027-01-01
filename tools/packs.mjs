// SPDX-License-Identifier: GPL-3.0-or-later
// Group files used together. Shared parts have one home, even when several houses need them.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

export function packs(root) {
  const read = path => readFileSync(root + 'public/' + path);
  const uses = new Map(), add = (file, group) => {
    if (!uses.has(file)) uses.set(file, new Set());
    uses.get(file).add(group);
  };
  const { materials, buildings, things } = JSON.parse(readFileSync(root + 'made/catalogue.json'));
  for (const [type, model] of Object.entries({ ...buildings, ...things })) {
    for (const { lods } of model.parts) for (const { file } of lods) {
      const path = 'buildings/' + file, bytes = read(path);
      add(path, type);
      const glb = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
      for (const { name } of glb.materials) for (const [i, swap] of (model.looks ?? [{}]).entries()) {
        const m = materials[swap[name] ?? name];
        for (const map of [m.albedo, m.windows, m.orm, m.normal]) if (map) {
          const small = 'phone/buildings/' + map.replace('.webp', '.astc');
          add('buildings/' + map, 'paint/' + type + '/' + i); if (existsSync(root + 'public/' + small)) add(small, 'phone/paint/' + type + '/' + i);
        }
      }
    }
  }
  // A phone reads the models of a folder and not its pictures, of which it has its own.
  for (const folder of ['trees', 'floor', 'ground', 'low', 'street', 'phone/trees', 'phone/floor', 'phone/ground', 'phone/low', 'phone/street', 'impostors', 'phone/impostors', 'cars', 'cars/special', 'phone/cars', 'phone/cars/special']) if (existsSync(root + 'public/' + folder)) {
    for (const f of readdirSync(root + 'public/' + folder)) if (/\.(png|glb|webp|astc)$/.test(f)) add(folder + '/' + f, folder + (f.endsWith('.glb') ? ' models' : ''));
  }
  for (const [id, event] of Object.entries(JSON.parse(read('sounds/sounds.json')))) {
    if (!event.loop) for (let i = 0; i < event.count; i++) add('sounds/' + id + '.' + i + '.ogg', 'sounds');
  }
  const groups = Map.groupBy([...uses.keys()], file => [...uses.get(file)].join(','));
  const index = {}, files = new Map();
  for (const group of groups.values()) {
    const data = group.map(read), key = createHash('sha256').update(Buffer.concat(data)).digest('hex').slice(0, 20);
    files.set(key, group);
    let at = 0;
    group.forEach((file, i) => { index['/' + file] = [key, at, data[i].length, group.length]; at += data[i].length; });
  }
  const pack = (key, level) => gzipSync(Buffer.concat(files.get(key).map(read)), { level });
  return { index, files, pack };
}
