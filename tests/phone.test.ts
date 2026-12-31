// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KINDS, Ringer, rowsOf, zoneLine, type CityNews } from '../src/ui/phone/source.ts';
import { itemFor, nameOf, newsOf, type CityAnswer } from '../src/ui/phone/city.ts';
import { TOWN, WRONGS } from './pages/phone_samples.ts';

const with_ = (...wrongs: string[]): CityNews => Object.assign({}, TOWN, ...wrongs.map(w => WRONGS[w])) as CityNews, says = (...wrongs: string[]) => rowsOf(with_(...wrongs)).map(r => [r.kind, r.title, r.detail, r.deed?.does ?? '']);

test('a town where nothing is wrong has nothing to do', () => { assert.deepEqual(rowsOf(TOWN), []); });
test('everything at once has one row a kind, in the order of the game', () => { assert.deepEqual(rowsOf(with_(...Object.keys(WRONGS), 'stranded')).map(r => r.kind), [...KINDS]); });
test('each row says what the game says', () => {
  assert.deepEqual(says('death'), [['dead', 'Aino has died', 'Waiting to be fetched', 'drive_hearse']]);
  assert.deepEqual(says('deaths'), [['dead', 'Aino has died', '2 waiting to be fetched', 'drive_hearse']]);
  assert.deepEqual(says('jam'), [['jam', 'Traffic is stuck', 'At 2 junctions', '']]);
  assert.deepEqual(says('stranded'), [['stranded', "7 can't get home", 'At 1 junction, 1 needs a home', '']]);
  assert.deepEqual(says('homeless'), [['stranded', '3 need a home', 'Waiting on the road', '']]);
  assert.deepEqual(says('closing'), [['closing', 'Corner shop may close', 'Only 2 of 8 workers', '']]);
  assert.deepEqual(says('loss'), [['loss', 'Losing $1,240 a day', 'Biggest cost: road upkeep', 'open_economy']]);
  assert.deepEqual(says('graves').map(r => r[1]), ['No free graves', 'Too few hearses']);
  assert.deepEqual(says('schooling').map(r => r[1]), ['Too few schools', '6 jobs stay empty']);
  assert.deepEqual(says('lots'), [['lots', 'No free lots for homes', '31 homes wanted', 'zone_homes']]);
  assert.deepEqual(says('shop'), [['shops', 'People want a pharmacy', 'No free lots for shops', 'zone_shops_low']]);
});
test('bins count from the second day, and the truck needs a station', () => {
  assert.deepEqual(says('bins'), [['bins', 'Bins overflowing', '14 buildings, up to 6 days', 'build_waste_station']]);
  assert.equal(rowsOf({ ...with_('bins'), waste_station: true })[0]!.deed!.does, 'drive_garbage_truck');
});
test('more businesses than one, and a name too long for the line', () => {
  const { closing } = with_('closing');
  assert.deepEqual(rowsOf({ ...TOWN, closing: { ...closing!, count: 3, cause: 'inputs' } }).map(r => [r.title, r.detail]), [['3 businesses may close', 'One: short of supplies']]);
  assert.equal(rowsOf({ ...TOWN, closing: { ...closing!, name: 'A very long name' } })[0]!.title, 'A business may close');
});
test('a zone tells its need and its room', () => {
  assert.equal(zoneLine('residential', TOWN.growth.residential), '31 wanted, 4 vacant'); assert.equal(zoneLine('commercial', TOWN.growth.commercial), '2 needed, 1 free lot'); assert.equal(zoneLine('industrial', TOWN.growth.industrial), 'Not counted yet');
});

/** What rings, given [seconds, news, whether it may]. */
const rings = (...heard: [number, CityNews, boolean?][]) => { const r = new Ringer(); r.settle(0); return heard.map(([at, news, may = true]) => r.hear(rowsOf(news), may, at) ?? ''); };
test('something new rings once', () => { assert.deepEqual(rings([20, TOWN], [100, with_('jam')], [900, with_('jam')]), ['', 'jam', '']); });
test('what a loaded city has already does not ring', () => { assert.deepEqual(rings([5, with_('jam')], [100, with_('jam')]), ['', '']); });
test('another death is news again, ten minutes on', () => {
  assert.deepEqual(rings([100, with_('death')], [800, with_('deaths')]), ['dead', 'dead']); assert.deepEqual(rings([100, with_('death')], [600, with_('deaths')], [900, with_('deaths')]), ['dead', '', '']);
});
test('what comes within a minute of a ring waits for it to pass', () => { assert.deepEqual(rings([100, with_('jam')], [130, with_('jam', 'bins')], [161, with_('jam', 'bins')]), ['jam', '', 'bins']); });
test('what comes together rings once', () => { assert.deepEqual(rings([100, with_('jam', 'bins')], [200, with_('jam', 'bins')]), ['jam', '']); });
test('wishes never ring, nor does what came while it might not', () => { assert.deepEqual(rings([100, with_('lots', 'shop')], [200, with_('jam'), false], [300, with_('jam')]), ['', '', '']); });

const answer = (more: Partial<CityAnswer> = {}): CityAnswer => ({ ...TOWN, dead: [], streets: [], jams: [], stranded: { walkers: 0, waiting_for_home: 0, junctions: [] }, closing: null, cut_off: null, loss: null, shop: null, ...more });
test('five who cannot walk to work are news, and a footpath helps them', () => {
  assert.deepEqual(says('cut_off'), [['cut_off', "150 people can't get to work", 'No way there on foot', 'build_footpath']]);
  assert.deepEqual([4, 5].map(count => rowsOf({ ...TOWN, cut_off: { count, at: { x: 0, z: 0 } } }).length), [0, 1]); assert.ok(itemFor('build_footpath'));
});
test('a quiet answer of the simulation is a town with nothing to do', () => { assert.deepEqual(newsOf(answer()), TOWN); });
test('what the simulation answers comes to the row it is about, on the map', () => {
  const rows = rowsOf(newsOf(answer({
    dead: [{ id: 512, home_key: '18446744073709551615', at: [10, 82, -40] }], streets: [{ buildings: 9, days: 6, at: [1, 80, 2] }], waste_station: true, jams: [[3, 80, 4]], stranded: { walkers: 2, waiting_for_home: 0, junctions: [[5, 80, 6]] },
    closing: { count: 1, name: 'Corner shop', at: [7, 80, 8], cause: 'costs', workers: 0, jobs: 0 }, cut_off: { count: 150, at: [9, 80, 2] }, loss: { day: 1240, cost: 'roads' }, shop: { good: 'health_essentials', density: 'low' },
  })));
  assert.deepEqual(rows.map(r => [r.kind, r.at && [r.at.x, r.at.z]]), [['dead', [10, -40]], ['jam', [3, 4]], ['stranded', [5, 6]], ['closing', [7, 8]], ['cut_off', [9, 2]], ['loss', undefined], ['bins', [1, 2]], ['shops', undefined]]);
  assert.equal(rows[0]!.title, `${nameOf(512)} has died`); assert.deepEqual(rows[0]!.who, ['18446744073709551615']);
});
test('names are spread over the homes', () => { assert.equal(new Set(Array.from({ length: 2000 }, (_, home) => nameOf(home))).size, 60); });
test('a button is there only for what the menu can give', () => {
  assert.deepEqual(itemFor('zone_homes'), ['zoning', 'value:home_low']); assert.deepEqual(itemFor('build_waste_station'), ['buildings', 'a:jateasema']);
  for (const not of ['zone_shops_high', 'build_cemetery', 'build_school', 'drive_hearse'] as const) assert.equal(itemFor(not), undefined);
});
