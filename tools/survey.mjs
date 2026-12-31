// SPDX-License-Identifier: GPL-3.0-or-later
// survey.mjs MAP: works out where a map's bare rock and water plants are, from its files in the folder it is run in.
import { gzipSync } from 'node:zlib';
import { readFile, writeFile } from 'node:fs/promises';
import { World } from '../src/world/world.ts';
import { WaterPlants } from '../src/world/water_plants.ts';

const map = process.argv[2];
globalThis.fetch = async path => new Response(await readFile('public' + path));
const world = await World.load(map, false), beds = new WaterPlants(world);
await writeFile(`public/world/${map}/survey.bin`, gzipSync(Buffer.concat([world.rock.bare, beds.reed, beds.lily])));
console.log('rock blocks', world.rock.shows.reduce((n, v) => n + v, 0), 'squares', world.trees.size);
