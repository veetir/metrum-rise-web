// SPDX-License-Identifier: GPL-3.0-or-later
/** The conditions wheel: C opens a ring of slices round the middle of the view. Looks, Time and Weather each open a ring of their own; Live gives both back to the city. The pointer picks by its direction alone. */
import './wheel.css';
import { mistyDay } from '../world/mist.ts';

/** Sky overhead, sky at the horizon and ground: a hint of each choice. */
type Hint = readonly [string, string, string];
interface Slice { name: string; hour?: number; hint?: Hint; now: boolean; does(): void }
export interface Conditions {
  /** -1 while the city moves the weather itself, else its number. */ weather(): number;
  /** Holds a weather, or gives it back to the city with -1. */ choose(weather: number): void;
  /** Something else has the keys. */ busy(): boolean;
}

const MISTY: Hint = ['#a9b9cf', '#e8d9c4', '#7d8b86'], NOON: Hint = ['#3f7fd6', '#9cc6f0', '#3d6b3a'], GOLD: Hint = ['#6f9fd8', '#f4c27a', '#4a4020'], DUSK: Hint = ['#5a3f86', '#e0633a', '#1d1410'], NIGHT: Hint = ['#2b3f66', '#7d97bd', '#141c22'];
const GREY: Hint = ['#8d949b', '#b7bcc1', '#3e4a3f'], RAIN: Hint = ['#59626b', '#848c93', '#2c362d'], STORM: Hint = ['#14181e', '#3a434e', '#1d2419'], OWN: Hint = ['#4a5356', '#6b7679', '#363e41'];
/** Name, hour of the day and number of the weather. */
const LOOKS: readonly (readonly [string, number, number, Hint])[] = [
  ['Misty Lake Morning', 4.5, 0, MISTY], ['Fair Summer Midday', 12, 1, NOON], ['Golden Hour', 20.25, 1, GOLD], ['Midsummer Sunset', 21.3, 1, DUSK],
  ['Overcast Day', 12, 2, GREY], ['Rainy Afternoon', 16, 4, RAIN], ['Storm at Dusk', 19.5, 3, STORM], ['Bright Summer Night', 0, 0, NIGHT],
];
const HOURS: readonly (readonly [string, number, Hint])[] = [
  ['Midnight', 0, NIGHT], ['Early Morning', 4.5, MISTY], ['Morning', 6, ['#7fa9dc', '#d9e6f0', '#3d6b3a']], ['Midday', 12, NOON], ['Afternoon', 16, ['#4a86d4', '#b9d6ef', '#3d6b3a']],
  ['Evening', 19.5, ['#5f8fcf', '#e9c99a', '#3a4a2a']], ['Golden Hour', 20.25, GOLD], ['Sunset', 21.3, DUSK],
];
/** In the order of the simulation's numbers. */
const WEATHERS: readonly (readonly [string, Hint])[] = [['Clear', ['#3f7fd6', '#a9cff2', '#3d6b3a']], ['Fair Cumulus', ['#3f7fd6', '#eef2f6', '#3d6b3a']], ['Overcast', GREY], ['Storm', STORM], ['Rain', RAIN], ['After rain', ['#397ebe', '#f6e5bb', '#355458']]];

const HUB = 46, RING = 320, LIVE = 0.8, GAP = 1.5;
const two = (n: number) => String(n).padStart(2, '0'), clock = (h: number) => `${two(Math.floor(h))}:${two(Math.round((h % 1) * 60))}`;
/** The corner of a slice: `far` out at this angle, half the gap to the side. */
const corner = (angle: number, far: number, side: number) => `${(Math.sin(angle) * far + Math.cos(angle) * side).toFixed(1)},${(-Math.cos(angle) * far + Math.sin(angle) * side).toFixed(1)}`;

export class Wheel {
  /** The hour the light is held at, while the city's own clock goes on. */
  hour: number | undefined;
  /** The day whose mist is shown, for the look of a misty morning. */ day: number | undefined;
  private readonly box = document.createElement('div'); private readonly conditions: Conditions; private slices: Slice[] = []; private hot = -1; private inner = false;

  constructor(conditions: Conditions) {
    this.conditions = conditions; const { box } = this; box.id = 'wheel'; box.hidden = true; document.body.append(box);
    addEventListener('keydown', e => { if (!e.metaKey && !e.ctrlKey && !e.altKey && this.key(e)) { e.preventDefault(); e.stopImmediatePropagation(); } }, { capture: true });
    box.addEventListener('pointermove', e => this.point(e));
    box.addEventListener('pointerdown', e => { e.preventDefault(); this.point(e); if (e.button === 2) this.outer(); else if (e.button === 0) this.pick(this.hot); });
    box.addEventListener('contextmenu', e => e.preventDefault()); box.addEventListener('wheel', e => e.preventDefault(), { passive: false });
    addEventListener('resize', () => { if (this.open) this.show(); });
  }
  get open(): boolean { return !this.box.hidden; }
  close(): void { this.box.hidden = true; }

  private key({ code, repeat, target }: KeyboardEvent): boolean {
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(code);
    if (!this.open) { if (code !== 'KeyC' || repeat || this.conditions.busy() || (target as Element).matches?.('input,textarea,select')) return false; this.box.hidden = false; this.outer(); return true; }
    if (code === 'KeyC' || code === 'Escape') { if (!repeat) this.close(); } else if (code === 'Backspace') this.outer(); else if (digit) { if (!repeat) this.pick(Number(digit[1]) - 1); } else return false;
    return true;
  }
  private point(e: PointerEvent): void {
    const x = e.clientX - innerWidth / 2, y = e.clientY - innerHeight / 2, n = this.slices.length, turn = Math.PI * 2;
    const hot = Math.hypot(x, y) < HUB * this.scale ? -1 : Math.round(((Math.atan2(x, -y) + turn) % turn) / (turn / n)) % n;
    if (hot !== this.hot) { this.hot = hot; this.box.querySelectorAll('.slice').forEach((s, i) => s.classList.toggle('hot', i === hot)); }
  }
  private pick(i: number): void { const s = this.slices[i]; if (!s) return; this.inner = false; s.does(); if (!this.inner) this.close(); }
  private ring(slices: Slice[]): void { this.slices = slices; this.inner = true; this.show(); }

  private outer(): void {
    const { conditions, hour } = this, weather = conditions.weather(), hold = (h: number | undefined, day?: number) => { this.hour = h; this.day = day; };
    const looks = () => this.ring(LOOKS.map(([name, at, w, hint]) => ({ name, hour: at, hint, now: at === hour && w === weather, does: () => { hold(at, hint === MISTY ? mistyDay() : undefined); conditions.choose(w); } })));
    const times = () => this.ring([{ name: 'Follow clock', hint: OWN, now: hour === undefined, does: () => hold(undefined) }, ...HOURS.map(([name, at, hint]) => ({ name, hour: at, hint, now: at === hour, does: () => hold(at) }))]);
    const weathers = () => this.ring([{ name: 'Automatic', hint: OWN, now: weather < 0, does: () => conditions.choose(-1) }, ...WEATHERS.map(([name, hint], w) => ({ name, hint, now: w === weather, does: () => conditions.choose(w) }))]);
    this.ring([{ name: 'Looks', now: false, does: looks }, { name: 'Time', now: false, does: times }, { name: 'Weather', now: false, does: weathers }, { name: 'Live', now: hour === undefined && weather < 0, does: () => { hold(undefined); conditions.choose(-1); } }]);
  }

  private get scale(): number { return Math.min(Math.max(Math.min(innerWidth, innerHeight) / 1000, 0.6), 2); }
  private show(): void {
    const { slices, scale } = this, n = slices.length, step = (Math.PI * 2) / n, outside = n === 4; this.hot = -1;
    this.box.innerHTML = `<svg width="${RING * 2 * scale}" height="${RING * 2 * scale}" viewBox="${-RING} ${-RING} ${RING * 2} ${RING * 2}">${slices.map(({ name, hour, hint, now }, i) => {
      const far = outside && i === n - 1 ? RING * LIVE : RING, mid = i * step, a = mid - step / 2, b = mid + step / 2, x = Math.sin(mid) * (HUB + far) * 0.56, y = -Math.cos(mid) * (HUB + far) * 0.56, kx = Math.sin(mid) * (HUB + 20), ky = -Math.cos(mid) * (HUB + 20);
      const rim = `M${corner(a, far - 2, GAP)}A${far},${far} 0 0 1 ${corner(b, far - 2, -GAP)}`, shape = `M${corner(a, HUB, GAP)}L${corner(a, far, GAP)}A${far},${far} 0 0 1 ${corner(b, far, -GAP)}L${corner(b, HUB, -GAP)}A${HUB},${HUB} 0 0 0 ${corner(a, HUB, GAP)}Z`;
      const [top, low, land] = hint ?? [], words = hint ? `<linearGradient id="hint${i}" x2="0" y2="1"><stop stop-color="${top}"/><stop offset="1" stop-color="${low}"/></linearGradient><rect x="${x - 44}" y="${y - 52}" width="88" height="33" fill="url(#hint${i})"/><rect x="${x - 44}" y="${y - 19}" width="88" height="19" fill="${land}"/>` : '';
      return `<g class="slice" role="button" aria-label="${name}" aria-pressed="${now}"><path d="${shape}"/><path class="edge" d="${rim}"/>${words}<text class="${hint ? '' : 'big'}" x="${x}" y="${y + (hint ? 19 : 6)}">${name}</text>${hour === undefined ? '' : `<text class="hour" x="${x}" y="${y + 36}">${clock(hour)}</text>`}<rect class="cap" x="${kx - 7}" y="${ky - 7}" width="14" height="14"/><text class="key" x="${kx}" y="${ky + 4}">${i + 1}</text></g>`;
    }).join('')}<circle class="hub" r="${HUB - 6}"/></svg>`;
  }
}
