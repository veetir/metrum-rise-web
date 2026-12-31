// SPDX-License-Identifier: GPL-3.0-or-later
/** cards.html: the cards over a plain ground, with invented buildings and people. `?show=FLATS&night` opens one of them. */
import { KINDS, outer, type KindId, type RoadId } from '../../src/roads/kinds.ts';
import { kindBy } from '../../src/roads/own.ts';
import { tellBuilding } from '../../src/ui/cards/building.ts';
import { Card } from '../../src/ui/cards/card.ts';
import { PersonCard } from '../../src/ui/cards/person_card.ts';
import { RoadCard } from '../../src/ui/cards/road_card.ts';
import { el } from '../../src/ui/dom.ts';
import { BUILDINGS, PEOPLE } from './cards_samples.ts';

const asked = new URLSearchParams(location.search), look = document.getElementById('look')!, all = new Map<string, () => void>();
for (const [name, b] of Object.entries(BUILDINGS)) all.set(name, () => { const card = new Card('Building', 292); card.tell(tellBuilding(b)); card.stand(40, 90); });
for (const [name, a] of Object.entries(PEOPLE)) all.set(name, () => { const p = new PersonCard(to => console.log('go to', to.name), () => { p.following = true; }); p.following = name !== 'EERO'; p.show(a); });
for (const kind of Object.keys(KINDS) as KindId[]) all.set(kind, () => { const look = (k: RoadId) => ({ kind: k, look: kindBy(k)!, wide: outer(kindBy(k)!) * 2, long: 412, speed: 40 }), c = new RoadCard(look(kind), false, { attempt: async k => k === 'avenue' ? { why: 'A building is in the way' } : { cost: 1230, gone: k === 'country' ? 2 : 0, lasting: true }, accept: async k => { c.show(look(k)); return undefined; }, forget: () => {} }, () => {}); c.card.stand(40, 90); });
document.body.classList.toggle('night', asked.has('night'));
const night = el('button', '', 'Day or night'); night.addEventListener('click', () => document.body.classList.toggle('night'));
look.append(night, ...[...all].map(([name, open]) => { const b = el('button', '', name); b.addEventListener('click', open); return b; }));
all.get(asked.get('show') ?? 'HOME')!();
