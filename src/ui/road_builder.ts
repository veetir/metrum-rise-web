// SPDX-License-Identifier: GPL-3.0-or-later
/** The window where the player makes a road type: the road from above, what it is made of from left to right, and what the simulation says of it. */
import './menu.css';
import './road_builder.css';
import { CYCLING, kindOf, LANES, MEDIANS, PATH, SPEEDS, STEP, WALK, type OwnType, type Side, type Style, type Verdict } from '../roads/own.ts';
import type { Kind } from '../roads/kinds.ts';
import { el, plain, scale } from './dom.ts';
import { roadPicture } from './road_picture.ts';

const WIDE = 880, HIGH = 150;
/** What the window asks of whoever keeps the types. Each of the last two gives the reason when it could not be done. */
export interface TypeHost { check(type: OwnType): Promise<Verdict>; save(type: OwnType): Promise<string | undefined>; remove?(type: OwnType): Promise<string | undefined> }

let open: (() => void) | undefined;
/** Opens the window on `type`, in place of one that is open; gives what closes it. */
export function openRoadBuilder(type: OwnType, host: TypeHost, closed: () => void = () => {}): () => void {
  open?.();
  const { remove } = host, { path, road } = type, root = el('div'), sheet = el('div'), said = el('div', 'notice'), figures = el('div', 'figures'), name = el('input'); root.id = 'types'; root.role = 'dialog'; root.ariaLabel = 'Road type'; said.role = 'status';
  let picture = el('canvas'), verdict: Verdict | undefined, round = 0, over = false, busy = false, /** The player gave it its name. */ named = Boolean(type.name), refused = '';
  name.maxLength = 40; name.ariaLabel = 'Name'; name.value = type.name; name.spellcheck = false;

  const foot = el('div', 'foot'), cancel = el('button', 'press', 'Cancel'), main = el('button', 'press main', remove ? 'Save' : 'Create road');
  const tell = () => {
    const why = refused || (verdict?.why ?? (named ? verdict?.misnamed : undefined)); said.textContent = why || ''; said.hidden = !why; main.disabled = busy || !verdict || Boolean(why);
  };
  const show = (v: Verdict) => {
    verdict = v; if (!named && v.called) name.value = type.name = v.called;
    const k: Kind = kindOf(type, v), fresh = roadPicture(k, WIDE, HIGH, true); picture.replaceWith(fresh); picture = fresh;
    const cell = (what: string, value: string) => el('div', '', el('span', '', what), el('b', '', value));
    figures.replaceChildren(...(path ? [] : [cell('Width', `${Number(v.wide.toFixed(1))} m`)]), ...(v.price === null ? [] : [cell('Price', `$${v.price.toFixed(2)} / m`)])); tell();
  };
  /** Asks what the type is now; an answer to an older one is dropped. */
  const ask = () => { const now = ++round; refused = ''; if (!named) type.name = ''; host.check(type).then(v => { if (now === round && !over) show(v); }, (why: unknown) => { console.error(why); refused = 'The city does not answer'; tell(); }); };
  const change = (what: () => void) => { what(); build(); ask(); };

  const steps = (shown: string, less: (() => void) | false, more: (() => void) | false, what: string) => {
    const b = (sign: string, word: string, does: (() => void) | false) => { const e = el('button', '', sign); e.ariaLabel = `${what}: ${word}`; e.disabled = !does; if (does) e.addEventListener('click', () => change(does)); return e; };
    return el('span', 'steps', b('−', 'less', less), el('span', '', shown), b('+', 'more', more));
  };
  const tick = (what: string, on: boolean, does: () => void) => { const b = el('button', 'option tick', el('span', 'box'), what); b.ariaPressed = String(on); b.addEventListener('click', () => change(does)); return b; };
  const line = (what: string, ...inside: HTMLElement[]) => el('div', 'line', el('span', '', what), ...inside), metres = (n: number) => `${Number(n.toFixed(1))} m`;

  const sideOf = (title: string, s: Side) => {
    const wider = () => { s.wide = s.wide ? s.wide + STEP : WALK.least; }, narrower = () => { s.wide = s.wide > WALK.least ? s.wide - STEP : 0; if (s.wide < CYCLING) s.cycling = false; if (!s.wide) s.parking = false; };
    return el('div', '', el('h3', '', title), line('Sidewalk', steps(s.wide ? metres(s.wide) : 'None', s.wide > 0 && narrower, s.wide < WALK.most && wider, `${title}, sidewalk`)),
      el('div', 'line', tick('Cycling', s.cycling, () => { s.cycling = !s.cycling; if (s.cycling) s.wide = Math.max(s.wide, CYCLING); })),
      el('div', 'line', tick('Parking', s.parking, () => { s.parking = !s.parking; if (s.parking) s.wide = Math.max(s.wide, WALK.least); })));
  };
  const lanes = (title: string, way: 'back' | 'on', plan: NonNullable<OwnType['road']>) => el('div', '', el('h3', '', title), line('Lanes', steps(String(plan[way]), plan[way] > 0 && (() => { plan[way]--; if (!plan.back || !plan.on) plan.median = undefined; }), plan[way] < LANES && (() => { plan[way]++; }), title)));
  const middle = (plan: NonNullable<OwnType['road']>) => {
    const { median } = plan, of = median && MEDIANS[median.style], pick = (what: string, style?: Style) => { const b = el('button', 'option pick', what); b.ariaPressed = String(median?.style === style); b.addEventListener('click', () => change(() => { plan.median = style && { style, wide: MEDIANS[style].first }; })); return b; };
    return el('div', '', el('h3', '', 'Median'), el('div', 'choice', pick('None'), ...([1, 2, 3] as const).map(s => pick(MEDIANS[s].name, s))),
      ...(median && of ? [line('Width', steps(metres(median.wide), median.wide > of.least && (() => { median.wide -= STEP; }), median.wide < of.most && (() => { median.wide += STEP; }), 'Median'))] : []));
  };
  let parts = el('div'), rest = el('div');
  const build = () => {
    const now = road ? el('div', 'parts', sideOf('Left side', road.left), lanes('Towards', 'back', road), middle(road), lanes('Ahead', 'on', road), sideOf('Right side', road.right))
      : el('div', 'parts one', el('div', '', line('Width', steps(metres(path!.wide), path!.wide > PATH.least && (() => { path!.wide -= STEP; if (path!.wide < CYCLING) path!.cycling = false; }), path!.wide < PATH.most && (() => { path!.wide += STEP; }), 'Width'), tick('Cycling', path!.cycling, () => { path!.cycling = !path!.cycling; if (path!.cycling) path!.wide = Math.max(path!.wide, CYCLING); }))));
    const at = SPEEDS.indexOf(type.speed as (typeof SPEEDS)[number]), speeds = road ? [el('div', 'line', el('span', '', 'Speed'), steps(`${type.speed} km/h`, at > 0 && (() => { type.speed = SPEEDS[at - 1]!; }), at < SPEEDS.length - 1 && (() => { type.speed = SPEEDS[at + 1]!; }), 'Speed')), tick('Zoning', type.zoning, () => { type.zoning = !type.zoning; }), ...([['left', 'Left turn pocket'], ['right', 'Right turn pocket']] as const).map(([way, what]) => tick(what, Boolean(type.turns?.[way]), () => { type.turns = { left: false, right: false, ...type.turns, [way]: !type.turns?.[way] }; }))] : [];
    const then = el('div', 'wide', ...speeds, tick('Street lights', type.lights, () => { type.lights = !type.lights; }));
    parts.replaceWith(now); rest.replaceWith(then); parts = now; rest = then;
  };

  const run = (what: () => Promise<string | undefined>) => { if (busy) return; busy = true; tell(); what().then(why => { busy = false; if (why) { refused = why; tell(); } else close(); }, (why: unknown) => { console.error(why); busy = false; refused = 'The city does not answer'; tell(); }); };
  main.addEventListener('click', () => run(() => host.save(type))); cancel.addEventListener('click', () => close());
  if (remove) { const off = el('button', 'press off', 'Delete'); let sure = false; off.addEventListener('click', () => { if (sure) run(() => remove(type)); else { sure = true; off.textContent = 'Delete for good'; } }); foot.append(off); }
  foot.append(cancel, main);
  // A name left empty is given again by the game.
  name.addEventListener('input', () => { type.name = name.value.trim(); named = true; ask(); }); name.addEventListener('blur', () => { if (!type.name) { named = false; ask(); } }); name.addEventListener('keydown', e => { if (e.key === 'Enter' && !main.disabled) main.click(); });
  const cross = el('button', 'cross', plain('close')); cross.ariaLabel = 'Close'; cross.addEventListener('click', () => close());
  sheet.append(picture, parts, rest, el('div', 'wide', el('div', 'line', el('span', '', 'Name'), name), figures), said, foot);
  root.append(el('div', 'top', el('b', '', remove ? 'Edit road type' : road ? 'New road type' : 'New walking and cycling path'), cross), sheet);

  for (const kind of ['pointerdown', 'wheel', 'keydown', 'keyup', 'click', 'dblclick'] as const) root.addEventListener(kind, e => e.stopPropagation(), { passive: true });
  root.addEventListener('contextmenu', e => e.preventDefault()); root.addEventListener('click', e => { if (e.detail > 0) (e.target as Element).closest('button')?.blur(); });
  const escape = (e: KeyboardEvent) => { if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); } }, fit = () => { const zoom = scale(); root.style.setProperty('zoom', String(zoom)); root.style.left = `${Math.max((innerWidth / zoom - WIDE) / 2, 0)}px`; };
  addEventListener('keydown', escape, { capture: true }); addEventListener('resize', fit);
  const close = () => { if (over) return; over = true; open = undefined; removeEventListener('keydown', escape, { capture: true }); removeEventListener('resize', fit); root.remove(); closed(); };
  document.body.append(root); fit(); build(); tell(); ask();
  return open = close;
}
