// SPDX-License-Identifier: GPL-3.0-or-later
/** Lamp posts and road signs beside the roads, as what drives there meets them: a lamp post stands, a sign is knocked over and lies until its stretch of road is built anew. */
import type { Sign, Solid } from './city.ts';

type Box = readonly [number, number, number, number];
/** Rows of five: x, y, z, turn and kind. */
export interface Roadside { poles: Float32Array; signs: Float32Array }
const ROW = 5, POLE = 0.12, SIGN = 0.1, HIGH = 2.6, MARKER = { kind: 30, high: 1.05 }, CULVERT = 31;
interface Piece { box: Box; rows: Roadside; down: Set<number> }

export class Posts {
  private readonly pieces = new Map<string, Piece>(); private readonly fell: (name: string, x: number, z: number, dx: number, dz: number) => void;
  /** `fell` hears which sign falls, and which way. */
  constructor(fell: (name: string, x: number, z: number, dx: number, dz: number) => void) { this.fell = fell; }

  /** What stands along a stretch of road now; the places where something may have changed come back. */
  put(name: string, rows: Roadside): readonly Box[] {
    const boxes: Box[] = [], had = this.pieces.get(name); if (had) boxes.push(had.box);
    let x = Infinity, z = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const list of [rows.poles, rows.signs]) for (let k = 0; k < list.length; k += ROW) { x = Math.min(x, list[k]!); x1 = Math.max(x1, list[k]!); z = Math.min(z, list[k + 2]!); z1 = Math.max(z1, list[k + 2]!); }
    if (x === Infinity) { this.pieces.delete(name); return boxes; }
    const box: Box = [x, z, x1, z1]; boxes.push(box); this.pieces.set(name, { box, rows, down: new Set() }); return boxes;
  }
  /** All that stands in a box. `gone` hears of a sign that no longer does. */
  within([x, z, x1, z1]: Box, put: (solid: Solid) => void, gone: (sign: Sign) => void): void {
    for (const [name, { box, rows: { poles, signs }, down }] of this.pieces) {
      if (box[0] > x1 || box[2] < x || box[1] > z1 || box[3] < z) continue;
      const out = (list: Float32Array, k: number) => list[k]! < x || list[k]! > x1 || list[k + 2]! < z || list[k + 2]! > z1;
      for (let k = 0; k < poles.length; k += ROW) if (!out(poles, k)) put({ made: 'pole', x: poles[k]!, y: poles[k + 1]!, z: poles[k + 2]!, reach: POLE, points: undefined, tall: 0 });
      for (let k = 0; k < signs.length; k += ROW) {
        const kind = signs[k + 4]!; if (kind === CULVERT || down.has(k) || out(signs, k)) continue;
        const sign: Sign = {
          made: 'sign', x: signs[k]!, y: signs[k + 1]!, z: signs[k + 2]!, reach: SIGN, points: undefined, tall: 0, high: kind === MARKER.kind ? MARKER.high : HIGH,
          fall: (dx, dz) => { if (down.has(k)) return; down.add(k); gone(sign); const l = Math.hypot(dx, dz); this.fell(name, sign.x, sign.z, l > 1e-6 ? dx / l : 1, l > 1e-6 ? dz / l : 0); },
        };
        put(sign);
      }
    }
  }
}
