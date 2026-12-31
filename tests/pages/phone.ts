// SPDX-License-Identifier: GPL-3.0-or-later
/** phone.html: the phone with an invented town. The buttons make things go wrong in it, or right again. */
import { el } from '../../src/ui/dom.ts';
import { openEconomy } from '../../src/ui/economy/window.ts';
import { Phone } from '../../src/ui/phone/phone.ts';
import { answering, SAMPLES } from './economy_samples.ts';
import { TOWN, WRONGS } from './phone_samples.ts';

const wrong = new Set<string>(), told = el('span'), lit = el('span'), tell = (what: string) => { told.textContent = what; }, buzz = new Audio('/sounds/ui.phone.0.ogg');
const economy = () => { openEconomy(answering(SAMPLES[0]!, 0, false)); };
const phone = new Phone({
  news: async () => Object.assign({}, TOWN, ...[...wrong].map(w => WRONGS[w])), look: () => tell('Looks there'), can: () => true, economy, tellOfDead: () => {}, mayRing: () => true, light: on => { lit.textContent = on ? 'News' : ''; },
  act: async deed => { tell(deed); if (deed === 'open_economy') economy(); return deed === 'drive_hearse' ? 'The city hearse was faster' : undefined; }, buzz: () => { tell('Buzz'); void buzz.play().catch(() => tell('Buzz (click the page once to hear it)')); },
});
const button = (name: string, does: (b: HTMLButtonElement) => void) => { const b = el('button', '', name); b.addEventListener('click', () => { does(b); b.blur(); }); return b; };
document.getElementById('look')!.append(button('Phone (Tab)', () => phone.toggle()), ...Object.keys(WRONGS).map(w => button(w, b => { if (!wrong.delete(w)) wrong.add(w); b.style.fontWeight = wrong.has(w) ? 'bold' : ''; })), told, lit);
addEventListener('keydown', e => { if (e.code === 'Tab') { e.preventDefault(); phone.toggle(); } });
