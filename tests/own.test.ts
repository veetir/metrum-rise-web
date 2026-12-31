// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { outer } from '../src/roads/kinds.ts';
import { begun, freeId, hold, keptTypes, kindBy, kindOf, partsOf, roadIds, telling, type OwnType, type Verdict } from '../src/roads/own.ts';
import { typed } from '../src/play/simbuild.ts';
import { lookOf } from '../src/play/simroad.ts';
import { find, ownRoads, PAGES } from '../src/ui/catalogue.ts';

const said = (v: Partial<Verdict> = {}): Verdict => ({ why: null, misnamed: null, called: 'X', widths: [], wide: 0, price: 20, upkeep: 1, ...v });
const full: OwnType = { id: 'own:4', name: 'Boulevard', speed: 40, zoning: true, lights: true, road: { left: { wide: 3.5, cycling: true, parking: true }, back: 1, median: { style: 2, wide: 3 }, on: 2, right: { wide: 0, cycling: false, parking: false } } };
const WIDTHS = [3.5, 2.5, 3.5, 3, 3.5, 3.5];
afterEach(() => { hold([], []); ownRoads(); });

test('a road is told from left to right, those that come towards first', () => {
  assert.deepEqual(partsOf(full), [{ kind: 'walk', wide: 3.5, cycling: true }, { kind: 'parking' }, { kind: 'lane', ahead: false }, { kind: 'median', style: 2, wide: 3 }, { kind: 'lane', ahead: true }, { kind: 'lane', ahead: true }]);
  assert.deepEqual(partsOf(begun('own:1', true)), [{ kind: 'path', wide: 3.5, cycling: true }]);
});
test('lanes for turning are told only of a type that has them', () => { assert.deepEqual([telling({ ...full, turns: { left: true, right: false } }).left, 'left' in telling(full)], [true, false]); });
test('it is as wide as its parts, with cycling next to the lanes', () => {
  const k = kindOf(full, said({ widths: WIDTHS, wide: 19.5 })); assert.deepEqual([k.half * 2, outer(k) * 2, k.lanes], [16, 19.5, [2, 1]]);
  assert.deepEqual(k.parts![0], { kind: 'split', wide: 3.5, ahead: true, kerbed: true });
  const other = kindOf({ ...full, road: { ...full.road!, left: full.road!.right, right: full.road!.left } }, said({ widths: [3.5, 3, 3.5, 3.5, 2.5, 3.5], wide: 19.5 })); assert.equal(other.parts!.at(-1)!.ahead, false);
});
test('a new type is like the road drawn last, and one of its own', () => {
  assert.deepEqual(begun('own:1', false, 'oneway2').road, { left: { wide: 2.5, cycling: false, parking: false }, back: 0, median: undefined, on: 2, right: { wide: 2.5, cycling: false, parking: false } });
  assert.deepEqual([begun('own:1', false, 'walkway').road!.back, begun('own:1', false, 'own:99').road!.back], [1, 1]);
  hold([full], [said()]); const like = begun('own:5', false, 'own:4'); assert.deepEqual([like.id, like.name, like.road], ['own:5', '', full.road]); like.road!.left.wide = 2; assert.equal(full.road!.left.wide, 3.5); assert.equal(freeId(), 'own:5');
});
test('the player’s types are listed, drawn and known on the map; one that cannot be built says so', () => {
  hold([full, { ...full, id: 'own:7', name: 'Bad' }], [said({ widths: WIDTHS, wide: 19.5, price: 31.255 }), said({ why: 'No' })]); ownRoads();
  const list = PAGES.roads.lists.find(l => l.id === 'own')!; assert.deepEqual([list.count, list.groups[0]!.items.map(i => i.key)], [2, ['type:own:4', 'type:own:7', 'new:road', 'new:path']]);
  const item = find('roads', 'type:own:4')!; assert.deepEqual([item.size, item.road, Boolean(find('roads', 'type:own:7')!.road)], ['19.5 m', kindBy('own:4'), false]);
  assert.deepEqual([typed('own:4'), typed('avenue'), roadIds().includes('own:4'), roadIds().includes('own:7')], ['own:4', 'builtin:road_4l', true, false]);
  assert.equal(lookOf({ edge: 1, type: 'own:4', name: 'Boulevard', lanes: [2, 1], width: 16, walk: 3.5, wide: 19.5, gravel: false, speed: 40, long: 9, line: [] }).look, kindBy('own:4'));
});
test('what the browser kept is read, and what is none of it left out', () => {
  assert.deepEqual(keptTypes(JSON.stringify([full, { id: 'own:x' }, null, { id: 'own:2', name: 'N' }])), [full]); assert.deepEqual([keptTypes('{'), keptTypes(null), keptTypes('5')], [[], [], []]);
});
