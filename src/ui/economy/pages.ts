// SPDX-License-Identifier: GPL-3.0-or-later
/** The five pages. Each is built once; filling it again touches only the texts and marks that differ. */
import { el, plain } from '../dom.ts';
import { Chart } from './chart.ts';
import * as F from './figures.ts';
import type { BudgetDay, BySchooling, EconomyOverview, EducationOverview, PolicyControl, PopulationOverview } from './source.ts';
import { Wish } from './wish.ts';

/** What the pages share with the window. */
export interface Host {
  /** How many closed days are shown, and the chosen policy. */
  readonly days: number; readonly chosen: string;
  range(days: number): void; choose(policy: string): void; say(why: string): void;
  fund(share: number): Promise<boolean>; set(policy: string, value: number): Promise<boolean>;
}

/** A text that changes. */
class Words {
  readonly node: HTMLElement; private said = '';
  constructor(as = '', tag: 'span' | 'b' | 'td' = 'span') { this.node = el(tag, as); }
  say(text: string): void { if (text !== this.said) this.node.textContent = this.said = text; }
}
/** Changes an element's style only when it differs. */
function styled(node: HTMLElement, name: string): (value: string) => void { let now = ''; return value => { if (value !== now) node.style.setProperty(name, now = value); }; }
const shown = (node: HTMLElement, on: boolean) => { if (node.hidden === on) node.hidden = !on; };
const bar = () => { const fill = el('i'); return { node: el('div', 'meter', fill), fill, wide: styled(fill, 'width') }; };
const share = (part: number) => `${Math.min(Math.max(part, 0), 1) * 100}%`;

const heading = (name: string, as = '') => { const words = new Words(as); return { node: el('h2', '', name, words.node), words }; };
const row = (name: string) => { const words = new Words('', 'b'); return { node: el('div', 'row', el('span', '', name), words.node), words }; };
const figure = (as: string, name = '') => { const words = new Words(as, 'b'), below = new Words('small'); below.say(name); return { node: el('div', 'figure', words.node, below.node), words, below }; };
const swatch = (colour: string, name: string) => { const square = el('i'); square.style.background = `var(${colour})`; return el('span', 'swatch', square, name); };
const key = (...named: [string, string][]) => el('div', 'key', ...named.map(([colour, name]) => swatch(colour, name)));

function segments(host: Host) {
  const all = ([[1, 'Yesterday'], [7, '7 days'], [30, '30 days']] as const).map(([days, name]) => { const b = el('button', '', name); b.addEventListener('click', () => host.range(days)); return [days, b] as const; });
  const node = el('div', 'segments', ...all.map(([, b]) => b)); node.role = 'group'; node.ariaLabel = 'Days';
  return { node, show: () => { for (const [days, b] of all) { const on = String(days === host.days); if (b.ariaPressed !== on) b.ariaPressed = on; } } };
}

/** A slider for a value the simulation keeps. */
function slider(name: string, [min, max, step]: readonly [number, number, number], send: (value: number) => Promise<boolean>, said: (value: number) => string, words: Words, host: Host) {
  const node = el('input'); node.type = 'range'; node.min = String(min); node.max = String(max); node.step = String(step); node.ariaLabel = name;
  const wish = new Wish(send, value => { node.valueAsNumber = value; const text = said(node.valueAsNumber); words.say(text); node.setAttribute('aria-valuetext', text); node.style.setProperty('--filled', share((node.valueAsNumber - min) / (max - min || 1))); }, why => host.say(why));
  node.addEventListener('input', () => wish.set(node.valueAsNumber));
  const release = () => { wish.held = false; for (const e of ['pointerup', 'pointercancel', 'blur']) removeEventListener(e, release, true); };
  node.addEventListener('pointerdown', () => { wish.held = true; for (const e of ['pointerup', 'pointercancel']) addEventListener(e, release, true); addEventListener('blur', e => { if (e.target === window) release(); }, { once: true }); });
  return { node, wish };
}

export class Budget {
  readonly root: HTMLElement;
  private readonly treasury = figure('big', 'Treasury'); private readonly net = figure('mid'); private readonly days: ReturnType<typeof segments>; private readonly graph = new Chart(150, 'Income and expenses by day'); private readonly charted: HTMLElement;
  private readonly income = heading('Income'); private readonly expenses = heading('Expenses'); private readonly paid = el('div');
  private readonly values: { field: keyof BudgetDay; words: Words; wide?: (value: string) => void }[] = []; private readonly blocks = new Map<string, HTMLElement>(); private sorted = '-';

  constructor(host: Host) {
    this.days = segments(host); const got = el('div');
    for (const [to, parts, colour] of [[got, F.INCOME, '--ink'], [this.paid, F.EXPENSES, '--bad']] as const) for (const [field, name, below = []] of parts) {
      const head = row(name), meter = bar(); meter.fill.style.background = `var(${colour})`; head.node.append(meter.node); head.node.classList.add('barred'); this.values.push({ field, words: head.words, wide: meter.wide });
      const block = el('div', 'part', head.node, ...below.map(([under, title]) => { const one = row(title); one.node.classList.add('under'); this.values.push({ field: under, words: one.words }); return one.node; }));
      this.blocks.set(field, block); to.append(block);
    }
    this.charted = el('div', 'graph', key(['--ink', 'Income'], ['--bad', 'Expenses']), this.graph.root);
    this.root = el('div', '', el('div', 'head', this.treasury.node, this.net.node, this.days.node), this.charted, el('div', 'two', el('div', '', this.income.node, got), el('div', '', this.expenses.node, this.paid)));
  }

  fill(overview: EconomyOverview, history: readonly BudgetDay[]): void {
    this.days.show(); this.treasury.words.say(F.money(overview.treasury)); this.net.words.say(F.signedMoney(F.sum(history, 'net'))); this.net.below.say(history.length < 2 ? 'Net' : `Net in ${history.length} days`);
    this.income.words.say(F.money(F.sum(history, 'income'))); this.expenses.words.say(F.money(F.sum(history, 'expenses')));
    const most = F.largest(history);
    for (const { field, words, wide } of this.values) { const all = F.sum(history, field); words.say(F.expense(all)); wide?.(share(all / most)); }
    // Sorted anew for other days, not while they are looked at.
    const days = F.series(history, 'day_index'), sorted = String(days);
    if (sorted !== this.sorted) { this.sorted = sorted; this.paid.append(...F.largestFirst(history).map(field => this.blocks.get(field)!)); }
    shown(this.charted, history.length > 0);
    this.graph.show({ days, up: [['--ink', F.series(history, 'income')]], down: [['--bad', F.series(history, 'expenses')]] }, F.shortMoney,
      i => { const day = history[i]!; return [['Income', F.money(day.income)], ['Expenses', F.money(day.expenses)], ['Net', F.signedMoney(day.net)], ['Treasury', F.money(day.treasury)]]; });
  }
}

export class Services {
  readonly root: HTMLElement;
  private readonly own = figure('big', "of the electricity is the city's own"); private readonly used = figure('mid', 'Used'); private readonly days: ReturnType<typeof segments>; private readonly graph = new Chart(220, 'Electricity by day'); private readonly charted: HTMLElement;
  private readonly funding: ReturnType<typeof slider>; private readonly net = heading('Net');
  private readonly made = row('Generated'); private readonly burned = row('Fuel burned'); private readonly left = row('Fuel left');
  private readonly fuel = row('Fuel and machinery'); private readonly wages = row('Wages'); private readonly itself = row('Power it used itself'); private readonly sold = row('Power sold');

  constructor(host: Host) {
    const funding = heading('Funding'); this.days = segments(host);
    this.funding = slider('Funding', [0, 1, 0.05], value => host.fund(value), value => F.policyValue(value, 'percent'), funding.words, host);
    this.charted = el('div', 'graph', key(['--a', 'Own plants'], ['--b', 'Bought from outside']), this.graph.root);
    this.root = el('div', '', el('div', 'head', this.own.node, this.used.node, this.days.node), this.charted, el('div', 'two',
      el('div', '', funding.node, el('div', 'wide', this.funding.node), this.made.node, this.burned.node, this.left.node), el('div', '', this.net.node, this.fuel.node, this.wages.node, this.itself.node, this.sold.node)));
  }

  fill(overview: EconomyOverview, history: readonly BudgetDay[], asked: number): void {
    this.days.show(); const electricity = overview.services.find(s => s.id === 'electricity'); if (electricity) this.funding.wish.follow(electricity.funding, asked);
    const all = (field: keyof BudgetDay) => F.sum(history, field), own = all('power_consumed'), bought = all('power_unmet'), part = F.ownShare(own, bought), itself = F.ownUse(history);
    shown(this.own.node, part !== undefined); this.own.words.say(`${part ?? 0}%`); this.used.words.say(F.amount(own + bought, 'kWh'));
    this.made.words.say(F.amount(all('power_produced'), 'kWh')); this.burned.words.say(F.amount(all('coal_consumed'), 'kg')); this.left.words.say(F.amount(history.at(-1)?.coal_inventory ?? 0, 'kg'));
    this.net.words.say(F.signedMoney(all('electricity_net'))); this.fuel.words.say(F.signedMoney(-all('electricity_fuel_cost'))); this.wages.words.say(F.signedMoney(-all('electricity_wage_cost'))); this.sold.words.say(F.signedMoney(all('electricity_revenue')));
    this.itself.words.say(F.signedMoney(-itself)); shown(this.itself.node, Math.round(itself) !== 0); shown(this.charted, history.length > 0);
    this.graph.show({ days: F.series(history, 'day_index'), up: [['--a', F.series(history, 'power_consumed')], ['--b', F.series(history, 'power_unmet')]] }, F.shortEnergy,
      i => { const day = history[i]!; return [['Own plants', F.amount(day.power_consumed, 'kWh')], ['Bought', F.amount(day.power_unmet, 'kWh')], ['Used', F.amount(day.power_consumed + day.power_unmet, 'kWh')]]; });
  }
}

const NAMES: Record<string, string> = { unemployment_max_days: 'Paid for at most', residential_property_tax_per_home_per_day: 'Property tax, homes', commercial_property_tax_per_building_per_day: 'Property tax, shops', industrial_property_tax_per_building_per_day: 'Property tax, industry', property_tax_level_multiplier: 'Extra per building level' };
const LAND: Record<string, [icon: string, ink: string]> = { residential_property_tax_per_home_per_day: ['place_home', '--housing'], commercial_property_tax_per_building_per_day: ['place_shop', '--commercial'], industrial_property_tax_per_building_per_day: ['place_work', '--industrial'] };
// Their field is all of the benefit or the tax, so the row shows no sum; its chart has that name.
const WHOLE: Record<string, string> = { unemployment_max_days: 'Unemployment benefit', property_tax_level_multiplier: 'Property tax' };

export class Policy {
  readonly root: HTMLElement;
  private readonly host: Host; private readonly taxes = el('div', 'policies'); private readonly benefits = el('div', 'policies'); private readonly days: ReturnType<typeof segments>;
  private readonly rows = new Map<string, { node: HTMLElement; wish: Wish; sum: Words }>(); private readonly title = figure('mid'); private readonly graph = new Chart(125, 'The chosen policy by day'); private readonly charted: HTMLElement;

  constructor(host: Host) {
    this.host = host; this.days = segments(host); this.charted = el('div', 'graph bare', this.graph.root);
    const side = (name: string, rows: HTMLElement) => el('div', '', el('h2', '', name, el('span', 'small', 'Yesterday')), rows);
    this.root = el('div', '', el('div', 'two first', side('Taxes', this.taxes), side('Benefits', this.benefits)), el('div', 'head chosen', this.title.node, this.days.node), this.charted);
  }

  private add({ id, label, group, unit, min, max, step }: PolicyControl) {
    const name = NAMES[id] ?? label, value = new Words('', 'b'), sum = new Words(), land = LAND[id], mark = land && plain(land[0]); if (mark) mark.style.color = `var(${land[1]})`;
    const { node: input, wish } = slider(name, [min, max, step], v => this.host.set(id, v), v => F.policyValue(v, unit), value, this.host);
    const node = el('div', 'policy', el('span', 'name', name, mark), input, value.node, sum.node);
    // A press anywhere on the row chooses it, and so does coming to its slider with the keys.
    node.addEventListener('click', () => this.host.choose(id)); input.addEventListener('focus', () => this.host.choose(id)); input.addEventListener('input', () => this.host.choose(id));
    (group === 'Taxes' ? this.taxes : this.benefits).append(node); const made = { node, wish, sum }; this.rows.set(id, made); return made;
  }

  fill(overview: EconomyOverview, history: readonly BudgetDay[], asked: number): void {
    const controls = overview.fiscal_policy_controls, chosen = controls.find(c => c.id === this.host.chosen) ?? controls.find(c => c.group === 'Taxes'), last = history.at(-1); this.days.show();
    for (const control of controls) {
      const { id, value, impact_field: field, impact_kind: kind } = control, { node, wish, sum } = this.rows.get(id) ?? this.add(control); wish.follow(value, asked);
      if (!(id in WHOLE)) sum.say(F.signedMoney((last?.[field] ?? 0) * (kind === 'expense' ? -1 : 1)));
      if (node.classList.contains('on') !== (control === chosen)) node.classList.toggle('on');
    }
    if (!chosen) return;
    const { id, label, impact_field: field, impact_kind: kind } = chosen, name = WHOLE[id] ?? NAMES[id] ?? label;
    this.title.words.say(name); this.title.below.say(`${F.money(F.sum(history, field))} ${kind === 'expense' ? 'paid' : 'collected'}`); shown(this.charted, history.length > 1);
    this.graph.show({ days: F.series(history, 'day_index'), ...(history.length > 1 && { line: F.series(history, field) }) }, F.shortMoney, i => [[name, F.money(history[i]![field])]]);
  }
}

const GROUPS = [['children', 'Children, under 18', '--b'], ['adults', 'Adults, 18 to 64', '--a'], ['elders', 'Elders, 65 and over', '--c']] as const;
const CHANGES = [['arrived', 'Moved in', 1], ['born', 'Born', 1], ['departed', 'Moved out', -1], ['died', 'Died', -1]] as const;
const EVENTS = [['came_of_age', 'Came of age'], ['retired', 'Retired'], ['buried_in_city', 'Buried in the city'], ['buried_outside', 'Buried outside the city']] as const;

const FEELINGS = [['happiness', 'Happiness', '', 'The mean of all families, from 0 to 100.\nFamilies that left unhappy or homeless in the last ten days count as 0.\nA happy city draws newcomers faster, an unhappy one slower.'],
  ['unhappy_percent', 'Unhappy families', '%', 'Families with a happiness under 40.'], ['left_in_ten_days', 'Left in 10 days', '', 'Families that left the city because they were unhappy or had no home.']] as const;

export class Population {
  readonly root: HTMLElement;
  private readonly all = figure('big', 'People'); private readonly age = figure('mid', 'Mean age'); private readonly aid = figure('mid', 'On food aid'); private readonly change = heading('Yesterday');
  private readonly groups = GROUPS.map(([, name, colour]) => { const count = new Words('mid', 'b'), part = new Words('small'), piece = el('i'); piece.style.background = `var(${colour})`; return { count, part, piece, wide: styled(piece, 'flex-grow'), node: el('div', 'figure', count.node, swatch(colour, name), part.node) }; });
  private readonly feelings = FEELINGS.map(([, name, , tip]) => { const one = figure('mid', name); one.node.title = tip; return one; });
  private readonly changes = CHANGES.map(([, name]) => row(name)); private readonly events = EVENTS.map(([, name]) => row(name));

  constructor() {
    this.root = el('div', '', el('div', 'head', this.all.node, this.age.node, this.aid.node), el('div', 'groups felt', ...this.feelings.map(f => f.node)), el('div', 'ages', ...this.groups.map(g => g.piece)), el('div', 'groups', ...this.groups.map(g => g.node)),
      el('div', 'two', el('div', '', this.change.node, ...this.changes.map(r => r.node)), el('div', '', el('h2', '', '\u00a0'), ...this.events.map(r => r.node))));
  }

  fill(people: PopulationOverview): void {
    const all = people.children + people.adults + people.elders, { on_food_aid: aided } = people;
    this.all.words.say(F.thousands(all)); this.age.words.say(F.thousands(people.mean_age));
    // A tenth of a percent: a well-run city has few of them.
    this.aid.words.say(`${F.thousands(aided)} ${aided === 1 ? 'household' : 'households'} (${((100 * aided) / Math.max(people.households, 1)).toFixed(1)}%)`);
    FEELINGS.forEach(([field, , unit], i) => { const n = people[field]; this.feelings[i]!.words.say(n === null ? '–' : F.thousands(n) + unit); });
    GROUPS.forEach(([field], i) => { const { count, part, wide, piece } = this.groups[i]!, n = people[field]; count.say(F.thousands(n)); part.say(`${Math.round((100 * n) / Math.max(all, 1))}%`); wide(String(n)); shown(piece, n > 0); });
    CHANGES.forEach(([field, , sign], i) => this.changes[i]!.words.say(F.signedCount(people[field] * sign))); this.change.words.say(F.signedCount(CHANGES.reduce((sum, [field, , sign]) => sum + people[field] * sign, 0)));
    EVENTS.forEach(([field], i) => this.events[i]!.words.say(F.thousands(people[field])));
  }
}

const COLUMNS = [['adults', 'Adults'], ['jobless', 'Without a job'], ['open_jobs', 'Open jobs']] as const;

export class Education {
  readonly root: HTMLElement;
  private readonly places = (['Schools', 'Universities'] as const).map(name => ({ ...heading(name), meter: bar() })); private readonly age = row('Children aged 7 to 17'); private readonly refused = row('Turned away yesterday');
  private readonly warning = new Words('warning'); private readonly lines = ['None', 'Secondary', 'University', 'All'].map(name => ({ name, cells: COLUMNS.map(() => new Words('', 'td')) }));

  constructor() {
    const cell = (text: string, scope: string) => { const c = el('th', '', text); c.scope = scope; return c; };
    const side = (i: 0 | 1, ...inside: HTMLElement[]) => { const { node, meter } = this.places[i]!; return el('div', '', node, el('div', 'wide', meter.node), ...inside); };
    this.root = el('div', '', el('div', 'two first', side(0, this.age.node, this.warning.node), side(1, this.refused.node)), el('div', 'work', el('h2', '', 'Work')),
      el('table', '', el('tr', '', cell('Schooling', 'col'), ...COLUMNS.map(([, name]) => cell(name, 'col'))), ...this.lines.map(({ name, cells }) => el('tr', name === 'All' ? 'all' : '', cell(name, 'row'), ...cells.map(c => c.node)))));
  }

  /** `without` children lack a school place, by the rule of the city's own notice. */
  fill(learning: EducationOverview, without: number): void {
    ([[learning.pupils, learning.school_places], [learning.students, learning.university_places]] as const).forEach(([used, places], i) => { const { words, meter } = this.places[i]!; words.say(`${F.thousands(used)} of ${F.thousands(places)} places`); meter.wide(share(used / Math.max(places, 1))); });
    this.age.words.say(F.thousands(learning.school_age)); this.refused.words.say(F.thousands(learning.university_refused));
    shown(this.warning.node, without > 0); this.warning.say(without === 1 ? '1 child has no school place' : `${F.thousands(without)} children have no school place`);
    COLUMNS.forEach(([field], c) => { const counts: BySchooling = learning[field]; [...counts, counts[0] + counts[1] + counts[2]].forEach((n, i) => this.lines[i]!.cells[c]!.say(F.thousands(n))); });
    learning.unfillable_jobs.forEach((n, i) => { const { classList } = this.lines[i]!.cells[2]!.node; if (classList.contains('warned') !== n > 0) classList.toggle('warned'); });
  }
}
