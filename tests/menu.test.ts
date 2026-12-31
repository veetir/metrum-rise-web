// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { itemsOf, listFor, PAGES } from '../src/ui/catalogue.ts';
import { back, CLOSED, pick, press, showAll, toggle } from '../src/ui/state.ts';

test('a category opens its panel, comes back over a pick, then closes', () => {
  let s = press(CLOSED, 'roads'); assert.deepEqual([s.category, s.full, s.picked], ['roads', true, undefined]);
  s = pick('roads', 'type:street'); assert.equal(s.full, false);
  s = press(s, 'roads'); assert.deepEqual([s.full, s.picked], [true, 'type:street']);
  assert.deepEqual(press(s, 'roads'), CLOSED);
  assert.deepEqual(showAll(pick('roads', 'type:street')), s);
  assert.equal(press(s, 'zoning').picked, undefined);
});
test('Esc puts the pick down first, then closes', () => {
  const s = back(pick('terrain', 'remove')); assert.deepEqual([s.category, s.full, s.picked], ['terrain', true, undefined]); assert.deepEqual(back(s), CLOSED);
});
test('Bulldoze closes the menu and switches itself off again', () => {
  const s = press(pick('roads', 'type:street'), 'bulldoze'); assert.deepEqual([s.bulldoze, s.category, s.picked], [true, undefined, undefined]);
  assert.deepEqual(press(s, 'bulldoze'), CLOSED); assert.deepEqual(back(s), CLOSED); assert.equal(press(s, 'roads').bulldoze, false);
});
test("a tool's key takes it up and puts it away", () => {
  const s = toggle(CLOSED, 'roads', 'type:walkway'); assert.equal(s.picked, 'type:walkway'); assert.deepEqual(toggle(s, 'roads', 'type:walkway'), CLOSED);
});
test('the open list follows the pick, and stays where it already shows it', () => {
  assert.equal(listFor('roads', 'all', 'roundabout'), 'junctions'); assert.equal(listFor('buildings', 'parking', 'a:small_lot'), 'parking'); assert.equal(listFor('terrain', 'trees', undefined), 'trees');
});
test('every item has its own key, a picture that is there, and a tool or a reason', () => {
  for (const [name, page] of Object.entries(PAGES)) {
    const all = new Map(page.lists.flatMap(itemsOf).map(i => [i.key, i])), listed = page.lists.filter(l => l.id !== 'all' || name === 'roads').flatMap(itemsOf);
    assert.equal(all.size, listed.length, name);
    for (const i of all.values()) {
      const file = i.photo ?? i.picture ?? (i.icon && `/ui/icons/${i.icon}.svg`);
      if (file) assert.ok(existsSync(new URL(`../public${file}`, import.meta.url)), file); else assert.ok(i.road ?? i.cycling, i.key);
      assert.ok(i.road ?? i.building ?? i.shapes ?? i.plants ?? i.zone ?? i.mark ?? i.makes ?? i.by ?? i.note, i.key);
    }
    for (const l of page.lists) assert.ok(existsSync(new URL(`../public/ui/icons/${l.icon}.svg`, import.meta.url)), l.icon);
  }
});
