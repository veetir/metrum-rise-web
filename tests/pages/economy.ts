// SPDX-License-Identifier: GPL-3.0-or-later
/** economy.html: the economy window over a plain ground with invented towns. `?sample=3&night&late=800&refuse` sets it up. */
import { el } from '../../src/ui/dom.ts';
import { openEconomy } from '../../src/ui/economy/window.ts';
import { answering, SAMPLES } from './economy_samples.ts';

const asked = new URLSearchParams(location.search), look = document.getElementById('look')!;
let at = Number(asked.get('sample') ?? 1) - 1;
const show = () => { openEconomy(answering(SAMPLES[at]!, Number(asked.get('late') ?? 0), asked.has('refuse'))); };
document.body.classList.toggle('night', asked.has('night'));
const night = el('button', '', 'Day or night'); night.addEventListener('click', () => document.body.classList.toggle('night'));
look.append(night, ...SAMPLES.map(({ name }, i) => { const b = el('button', '', name); b.addEventListener('click', () => { at = i; show(); }); return b; }));
show();
