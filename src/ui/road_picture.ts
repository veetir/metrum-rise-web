// SPDX-License-Identifier: GPL-3.0-or-later
/** A road seen from above, as its tile shows it: every surface at one scale, with a sign on each lane and walk. */
import { footpath, type Kind, type Part } from '../roads/kinds.ts';

const ASPHALT = '#38383d', WALK = '#948f85', CYCLING = '#6e544f', GRASS = '#4a7838', SHOULDER = '#6b665c', GRAVEL = '#8c8273', MARKING = '#ebebe0', KERB = '#c7c4bd', INK = '#f2f2f2';

function parts(k: Kind): readonly Part[] {
  if (k.parts) return k.parts;
  const [on, back] = k.lanes;
  if (footpath(k)) return [{ kind: 'path', wide: k.half * 2 }];
  const lane = (k.half * 2) / (on + back), side: Part[] = k.walk ? [{ kind: 'walk', wide: k.walk }] : k.gravel ? [] : [{ kind: 'shoulder', wide: k.shoulder }];
  return [...side, ...Array.from({ length: back }, (): Part => ({ kind: 'lane', wide: lane, ahead: false })), ...Array.from({ length: on }, (): Part => ({ kind: 'lane', wide: lane, ahead: true })), ...side];
}

/** `large` is the picture on a road's card: `turned` when the road is seen against the way it was drawn. */
export function roadPicture(k: Kind | 'cycling', width: number, height: number, large = false, turned = false): HTMLCanvasElement {
  const c = document.createElement('canvas'), sharp = Math.max(devicePixelRatio, 2); c.width = width * sharp; c.height = height * sharp;
  const g = c.getContext('2d')!; g.scale(sharp, sharp);
  const fill = (x: number, y: number, w: number, h: number, colour: string) => { g.fillStyle = colour; g.fillRect(x, y, w, h); };
  const stroke = (from: [number, number], to: [number, number], wide: number, colour: string) => { g.strokeStyle = colour; g.lineWidth = wide; g.beginPath(); g.moveTo(...from); g.lineTo(...to); g.stroke(); };
  const list: readonly Part[] = k === 'cycling' ? [{ kind: 'split', wide: 3.5, ahead: true }] : turned ? [...parts(k)].reverse().map(p => ({ ...p, ahead: !p.ahead })) : parts(k), total = list.reduce((s, p) => s + p.wide, 0);
  // Car roads share one scale, so a wide road looks wide; a path alone is drawn larger.
  const scale = Math.min(width / total, large ? (list.length === 1 ? 32 : 15) : list.length === 1 ? 8 : 4.6);
  const stones = (x: number, w: number, colour: string) => { for (let y = 3, row = 0; y < height - 1; y += 5, row++) for (let at = x + 2 + (row % 2) * 2.5; at < x + w - 1; at += 5) fill(at, y, 1.5, 1.5, colour); };
  const walker = (x: number, y: number, s: number) => {
    g.fillStyle = INK; g.beginPath(); g.arc(x + 12.5 * s, y + 4.5 * s, 2.2 * s, 0, 7); g.fill();
    for (const [a, b, d, e, w] of [[12, 7.5, 11, 14, 2], [11, 14, 8, 20.5, 1.8], [11, 14, 14.5, 20.5, 1.8], [12, 9, 8.5, 12.5, 1.6], [12, 9, 15.5, 11.5, 1.6]] as const) stroke([x + a * s, y + b * s], [x + d * s, y + e * s], w * s, INK);
  };
  const arrow = (x: number, y: number, side: number, ahead: boolean) => {
    const m = x + side / 2, tip = ahead ? y : y + side, tail = ahead ? y + side : y, head = side * 0.42 * (ahead ? 1 : -1);
    stroke([m, tail], [m, tip + head * 0.5], 2, INK); g.fillStyle = INK; g.beginPath(); g.moveTo(m, tip); g.lineTo(m - side * 0.32, tip + head); g.lineTo(m + side * 0.32, tip + head); g.fill();
  };
  const bicycle = (x: number, y: number, s: number) => {
    const p = { rear: [7.5, 19], front: [16.5, 19], crank: [11.5, 19], seat: [10, 15], head: [15.3, 15] } as const, at = (n: keyof typeof p): [number, number] => [x + p[n][0] * s, y + p[n][1] * s];
    g.strokeStyle = INK; g.lineWidth = Math.max(s, 1); for (const hub of ['rear', 'front'] as const) { g.beginPath(); g.arc(...at(hub), 3 * s, 0, 7); g.stroke(); }
    for (const [a, b] of [['rear', 'crank'], ['rear', 'seat'], ['seat', 'crank'], ['seat', 'head'], ['crank', 'head'], ['head', 'front']] as const) stroke(at(a), at(b), Math.max(s, 1), INK);
  };

  fill(0, 0, width, height, GRASS);
  let x = (width - total * scale) / 2;
  const gravel = k !== 'cycling' && k.gravel;
  if (gravel) { fill(x, 0, total * scale, height, GRAVEL); stones(x, total * scale, '#6d655a'); }
  for (const [i, p] of list.entries()) {
    const w = p.wide * scale, side = Math.min(w - 2, large ? 40 : 20), bx = x + (w - side) / 2, by = (height - side) / 2;
    if (!gravel) fill(x, 0, w, height, p.kind === 'lane' || p.kind === 'parking' || p.style === 1 ? ASPHALT : p.kind === 'shoulder' ? SHOULDER : p.style === 2 ? GRASS : WALK);
    if (p.kind === 'shoulder') { stones(x, w, '#908c85'); for (const e of [x, x + w]) stroke([e, 0], [e, height], 1.5, MARKING); }
    if (p.kind === 'split') { fill(p.ahead ? x + w / 2 : x, 0, w / 2, height, CYCLING); stroke([x + w / 2, 0], [x + w / 2, height], 1.5, MARKING); }
    if (p.style === 1) for (const e of [x + 1, x + w - 1]) stroke([e, 0], [e, height], 1.5, MARKING);
    if (p.kind === 'parking') for (const [e, on] of [[x, list[i - 1]?.kind === 'lane'], [x + w, list[i + 1]?.kind === 'lane']] as const) if (on) for (let y = 3; y < height; y += 8) stroke([e, y], [e, y + 4], 1.5, MARKING);
    if (p.kind === 'walk' || p.kerbed || (p.style ?? 1) > 1) { fill(x, 0, 2, height, KERB); fill(x + w - 2, 0, 2, height, KERB); }
    if (side > 2 && p.kind !== 'shoulder' && p.kind !== 'median') {
      const s = side / 24;
      if (p.kind === 'split') { fill(bx, by, side, side / 2, WALK); fill(bx, by + side / 2, side, side / 2, CYCLING); walker(bx + 6 * s, by + 0.6 * s, s / 2); stroke([bx, by + side / 2], [bx + side, by + side / 2], 1, MARKING); bicycle(bx, by, s); }
      else if (p.kind === 'lane') { if (!gravel) fill(bx, by, side, side, ASPHALT); arrow(bx + side * 0.18, by + side * 0.18, side * 0.64, p.ahead!); }
      else if (p.kind === 'parking') { fill(bx, by, side, side, ASPHALT); g.fillStyle = INK; g.font = `700 ${side * 0.8}px Menu,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('P', bx + side / 2, by + side * 0.54); }
      else { fill(bx, by, side, side, WALK); walker(bx, by, s); }
      if (!gravel && !large) { g.strokeStyle = '#00000080'; g.lineWidth = 1; g.strokeRect(bx, by, side, side); }
    }
    x += w;
    if (large && p.kind === 'lane' && list[i + 1]?.kind === 'lane' && !gravel) for (let y = 8; y < height; y += 32) stroke([x, y], [x, y + 16], 2, MARKING);
  }
  return c;
}
