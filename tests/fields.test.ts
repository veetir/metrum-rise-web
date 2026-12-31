// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beyond, crosses, SimFields, telling, type Quote } from '../src/play/simfields.ts';
import { areasOf, edges, felledOf } from '../src/sim/worked.ts';
import { tellBuilding } from '../src/ui/cards/building.ts';

const soon = () => new Promise(r => setTimeout(r));
Object.assign(globalThis, { innerWidth: 1000, innerHeight: 1000 });
const lot: [number, number][] = [[0, 0], [20, 0], [20, 20], [0, 20]];

function hand() {
  const asked: unknown[][] = [], said: string[] = [], sounds: string[] = []; let red = false;
  const state = { quote: { good: true, area: 60000, price: 120000, utilities: 40, takes: 0, lots: [] } as Quote, done: { good: true, why: null } as { good: boolean; why: string | null } };
  const sim = { ask: (...q: unknown[]) => { asked.push(q); return Promise.resolve(state.quote); }, order: (...q: unknown[]) => { asked.push(q); return Promise.resolve(state.done); } };
  const view = { seen: '', far: 100, pick: (x: number, z: number) => ({ x, z }) }, tape = { far: 100, begin: () => {}, strip: () => {}, end: (bad: boolean) => { red = bad; }, say: (what: string) => { said.push(what); }, clear: () => { said.push(''); } };
  const fields = new SimFields(sim as never, view as never, tape as never); fields.deed = s => sounds.push(s);
  const go = async (x: number, z: number) => { fields.move([x, z]); fields.update(); await soon(); }, click = async (x: number, z: number) => { await go(x, z); fields.press(); fields.release(); await soon(); fields.update(); await soon(); };
  return { fields, asked, said, sounds, state, go, click, red: () => red };
}

test('corners are clicked, the first one closes the area, and the city builds what it priced', async () => {
  const { fields, asked, said, sounds, click, red } = hand(); fields.begin({ id: 7, lot, reach: 10 });
  await click(80, 80); assert.deepEqual([said.at(-1), red(), sounds.at(-1)], ['Start the production area within 10 m of the building', true, 'ui.error']);
  await click(25, 0); await click(225, 0); await click(225, 300);
  assert.deepEqual(asked.at(-1), ['area_quote', 7, [[25, 0], [225, 0], [225, 300]], true]);
  assert.equal(said.at(-1), 'Area 6.00 ha: setup $120.0k\nUtilities $40/day if imported');
  await click(26, 1); assert.deepEqual(asked.slice(-2), [['area_quote', 7, [[25, 0], [225, 0], [225, 300]], true], ['area_build', 7, [[25, 0], [225, 0], [225, 300]], false]]);
  assert.deepEqual([fields.on, sounds.at(-1)], [false, 'world.building_place']);
});

test('a line that crosses itself, a refusal and roads that cannot be built keep the area open', async () => {
  const { fields, asked, said, state, go, click } = hand(); fields.begin({ id: 7, lot, reach: 10 });
  await click(25, 0); await click(225, 0); await click(225, 300); const count = asked.length;
  await click(125, -50); assert.equal(said.at(-1), 'Production area edges cannot cross'); assert.equal(asked.length, count);
  state.quote = { ...state.quote, roads: { good: false, say: 'A gravel road this area needs cannot be built here: water', lines: [], half: 4 } };
  await click(25, 0); assert.equal(said.at(-1), state.quote.roads!.say); assert.equal(asked.some(q => q[0] === 'area_build'), false);
  state.quote = { ...state.quote, roads: { good: true, say: 'Builds 300 m', lines: [[[0, 0], [9, 9]]], half: 4 } }; state.done = { good: false, why: 'too dear' };
  await go(400, 400); await click(25, 0); assert.deepEqual([asked.at(-1)![0], asked.at(-1)![3], said.at(-1), fields.on], ['area_build', true, 'Too dear', true]);
  fields.back(); await go(100, 300); assert.deepEqual(asked.at(-1)![2], [[25, 0], [225, 0], [100, 300]]);
  assert.equal(fields.cancel(), true); assert.deepEqual([asked.at(-1), fields.on, fields.cancel()], [['area_drop', 7], false, false]);
});

test('a corner that is dragged and refused goes back and says why', async () => {
  const { fields, asked, said, state, go, click } = hand(), was = [[0, 0], [200, 0], [200, 300]] as const; fields.change(9, was);
  await click(100, 100); assert.deepEqual(asked, []);
  const drag = async () => { await go(200, 300); fields.press(); await go(260, 320); fields.release(); await soon(); };
  state.done = { good: false, why: 'water in the way' }; await drag();
  assert.deepEqual([asked.at(-1), said.at(-1)], [['area_change', 9, [[0, 0], [200, 0], [200, 300]], [[0, 0], [200, 0], [260, 320]]], 'Water in the way']);
  state.done = { good: true, why: null }; await drag(); assert.deepEqual(asked.at(-1), ['area_change', 9, [[0, 0], [200, 0], [200, 300]], [[0, 0], [200, 0], [260, 320]]]);
  await go(260, 320); fields.press(); await go(300, 300); fields.release(); await soon(); assert.deepEqual(asked.at(-1)![2], [[0, 0], [200, 0], [260, 320]]);
  assert.equal(fields.cancel(), true); assert.equal(asked.some(q => q[0] === 'area_drop'), false);
});

test('lots and lines are measured', () => {
  assert.deepEqual([beyond(lot, [5, 5]), beyond(lot, [30, 10]), beyond(lot, [23, 24])], [0, 10, 5]);
  assert.deepEqual([crosses([[0, 0], [9, 0], [9, 9], [4, -4]], false), crosses([[0, 0], [9, 0], [9, 9], [0, 9]], true), crosses([[0, 0], [9, 9], [9, 0], [0, 9]], true)], [true, false, true]);
  assert.equal(telling({ good: true, area: 10000, price: -1500, utilities: 2, takes: 2 }, true), 'Area 1.00 ha: expansion -$1.5k\nUtilities $2/day if imported\nDemolishes 2 buildings');
});

const f = (m: number) => new Uint32Array(new Float32Array([m]).buffer)[0]!;
test('areas are read, and each place knows how far inside which one it is', () => {
  const words = Uint32Array.from([2, 1, 4, f(1), f(0), f(0), f(40), ...[0, 0, 40, 0, 40, 40, 0, 40].map(f), 3, 3, f(0), f(1), f(5), f(80), ...[50, 0, 130, 0, 50, 60].map(f)]), [field, peat] = areasOf(words) as [ReturnType<typeof areasOf>[0], ReturnType<typeof areasOf>[0]];
  assert.deepEqual([field.kind, peat.kind, peat.box, peat.frame], [1, 3, [50, 0, 130, 60], [0, 1, 5, 80]]);
  assert.deepEqual([field.holds(20, 20), field.holds(45, 20), peat.holds(60, 10), peat.holds(120, 50)], [true, false, true, false]);
  const wide = 74, all = edges([field, peat], -8, -8, 2, wide, 42, -8, 32), at = (x: number, z: number) => { const k = (Math.floor((z + 8) / 2) * wide + Math.floor((x + 8) / 2)) * 2; return [Math.round(all[k]! / 255 * 32 - 8), all[k + 1]]; };
  assert.deepEqual([at(20, 11), at(43, 20), at(47, 20), at(20, 72)], [[11, 1], [-3, 1], [-3, 2], [-8, 0]]);
});

test('a felled part is bare until its grass is back, and only what changed is said to have', () => {
  const bytes = (cut: number, day: number) => { const b = new Uint8Array(4 * 3 * 2); b[cut * 2] = 255; b[cut * 2 + 1] = day; return Uint32Array.from([4, 3, f(-16), f(0), ...new Uint32Array(b.buffer)]); };
  const a = felledOf(bytes(5, 128 + 120))!, b = felledOf(bytes(6, 3))!;
  assert.deepEqual([a.bare(5, 20, 126), a.bare(5, 20, 120 + 13), a.bare(20, 20, 126), a.bare(5, 20, 128 + 2), a.bare(5, 20, 20)], [true, false, false, true, false]);
  assert.deepEqual(a.parts, [[-32, -16, 64, 80]]);
  assert.deepEqual([b.since(a), a.since(a), felledOf(new Uint32Array(0))], [[[0, 16, 32, 32]], [], undefined]);
});

test('the card of a mine, a farm and a log landing says what their land gives', () => {
  const lines = (more: object) => tellBuilding({ asset_display_name: 'X', zone_type: 'government', ...more }), read = (more: object) => { const { subtitle, parts } = lines(more); return [subtitle, ...parts.map(p => ('row' in p ? `${p.row}: ${p.value}${p.side ? ` ${p.side}` : ''}${p.tone ?? ''}` : 'line' in p ? `${p.line}: ${p.value}` : 'notice' in p ? p.notice : ''))]; };
  assert.deepEqual(read({ extractor_resource: 'coal', extractor_has_site: true, extractor_area_m2: 75000, extractor_total_reserve_units: 9000000, extractor_available_reserve_units: 0 }), ['Coal pit', 'Left in the pit: 0 kg of 9,000 twarn', 'Pit area: 75,000 m²']);
  assert.deepEqual([read({ extractor_resource: 'peat', extractor_has_site: false }), read({ field_resource: 'grain', field_has_site: false })], [['Peat pit', 'No pit'], ['Farm', 'No field']]);
  assert.deepEqual(read({ field_resource: 'logs', field_has_site: true, field_area_m2: 250000, forest_summary: '25 ha', log_pile: '3.0 t' }), ['Forestry', 'Forest area: 250,000 m²', 'Yield: 25 ha', 'Log pile: 3.0 t']);
});
