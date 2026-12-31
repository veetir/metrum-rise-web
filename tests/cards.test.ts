// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { building, hit, MODELS } from '../src/buildings/site.ts';
import { tellBuilding } from '../src/ui/cards/building.ts';
import { tellPerson, Way } from '../src/ui/cards/person.ts';
import { metres, type Telling } from '../src/ui/cards/telling.ts';
import { AINO, BARE, EERO, FACTORY, FLATS, HOME, JARI, LORRY, RUIN, SITE } from './pages/cards_samples.ts';

/** The rows of a card in words: `!` before a yellow one, `!!` before a red one. */
const said = (t: Telling): string[] => t.parts.map(p => ({ warn: '! ', broken: '!! ', none: '' })[('tone' in p && p.tone) || 'none'] + ('notice' in p ? p.notice : 'cells' in p ? p.cells.map(c => `${c[0]} ${c[1]}`).join(', ') : 'line' in p ? `${p.line} ${p.value}` : [`${p.row} ${p.value}`, [p.sideLabel, p.side].filter(Boolean).join(' '), p.note?.replaceAll('\n', ' / ')].filter(Boolean).join(' | ')));

test('a home tells of its people, food and money, and marks what runs out', () => {
  const t = tellBuilding(HOME); assert.deepEqual([t.title, t.subtitle, t.ink], ['House 1', 'Level 1', 'housing']);
  assert.deepEqual(said(t), ['Residents 2', 'Happiness 44 | Falling', 'No work −18', 'Services near (4 of 6) +6', 'Smoke −4', 'Needs happiness 60 to improve ', '! Groceries 1.4 days | 2.7 kg | Waiting for shopper', 'Money $340, Power 9.6 kWh, Parking 1']);
  assert.deepEqual([0, 1].map(happiness_direction => said(tellBuilding({ ...HOME, happiness_direction }))[1]), ['Happiness 44', 'Happiness 44 | Rising']);
  assert.ok(said(tellBuilding({ ...HOME, household_stock_days_avg: 2.1 })).every(row => !row.startsWith('!')));
  assert.deepEqual(said(tellBuilding(FLATS)), ['Residents 60 | Homes 28 of 72', 'Adults 38, Children 16, Elders 6', 'Supplies, average 4.2 days | 492 kg | Lowest household 1.1 days / 3 homes restocking', '! Garbage 4 of 4 bins full | Not emptied for 5 days', 'Money per household $410', 'Poorest household $35', 'Power 265 kWh, Parking 24', 'Unusable parking places 2']);
});
test('a factory tells of its workers, stocks and days, and a ruin complains of nothing but itself', () => {
  assert.deepEqual(said(tellBuilding(FACTORY)), ['Workers 9 of 10 | Output 90%', '! Grain 7 hours | 60 kg', 'Machinery 2.6 days | 5.2 kg', 'Packaged food 1.4 t', 'Today +$620, Yesterday +$1,180, In the bank $12,600, Power 29.2 kWh, Parking 6, Loading bays 1 of 2']);
  assert.ok(said(tellBuilding({ ...FACTORY, worker_count: 4 }))[0]!.startsWith('! Workers'));
  const ruin = said(tellBuilding(RUIN)); assert.deepEqual(ruin.slice(0, 3), ['!! Its asset pack is missing', '! Deserted', 'Grain 60 kg']); assert.equal(ruin.filter(r => r.startsWith('!')).length, 2);
  assert.deepEqual(said(tellBuilding(SITE)), ['Under construction 9 hours left | 62%']);
});
test('a card says only what is known', () => assert.deepEqual(said(tellBuilding(BARE)), ['Parking 1']));

test('a person tells where they go or are, and what is wrong', () => {
  const a = tellPerson(AINO); assert.deepEqual([a.title, a.subtitle, a.trip!.to.name, a.trip!.left, a.trip!.mark, a.trip!.end], ['Aino', 'On foot', 'Grocery Kiosk 1', '510 m', 'trip_foot', 'place_shop']);
  assert.deepEqual(a.places.map(([n, p]) => `${n} ${p.name}`), ['Home House 21', 'Work Food Processing Factory 1']); assert.deepEqual(a.lines, [['Age', '34'], ['Schooling', 'Secondary']]);
  assert.deepEqual([tellPerson(EERO).subtitle, tellPerson(EERO).trip!.left], ['By car', '1.8 km']);
  const j = tellPerson(JARI); assert.deepEqual([j.subtitle, j.trouble, j.trip], ['At home', 'No way to Grocery Store 1', undefined]); assert.equal(tellPerson({ ...JARI, inside: JARI.work! }).subtitle, 'At work');
  const l = tellPerson(LORRY); assert.deepEqual([l.title, l.subtitle, l.places.length, l.lines.length], ['Lorry', 'Delivery', 0, 0]);
  assert.deepEqual([994, 995, 1832].map(metres), ['990 m', '1.0 km', '1.8 km']);
});
test('the way behind somebody never shrinks, and begins anew with the next trip', () => {
  const way = new Way(), at = (left: number, i = 0) => way.follow({ ...AINO, remaining_m: left, path_index: i, path_length: 10 });
  assert.equal(at(1000, 5), 0.5); assert.equal(at(500, 9), 0.75); assert.equal(at(700, 9), 0.75); assert.equal(at(0), 0.75);
  assert.equal(way.follow({ ...AINO, destination: AINO.home!, remaining_m: 400, path_index: 0 }), 0);
});

test('the pointer meets the walls and not the air over the yard', () => {
  const type = Object.keys(MODELS).find(t => MODELS[t]!.deep > 20)!, b = building(type, 0, 0, 0, 0), { deep, top } = MODELS[type]!, over = (z: number, share?: number) => hit([b], [0, top + 50, z], [0, -1, 0], share);
  assert.equal(over(0, 0.6), b); assert.equal(over(deep * 0.45, 0.6), undefined); assert.equal(over(deep * 0.45), b);
});
