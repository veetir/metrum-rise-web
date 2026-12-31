// SPDX-License-Identifier: GPL-3.0-or-later
/** Falling rain round the eye, after the game's (godot/scripts/renderers/rain_fall.gd): each drop has its own place in the world, falls through it and comes back at the other side of a box about the eye. It is drawn as the line it falls in one exposure in the world, however the eye moves. */
import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, cameraProjectionMatrix, cross, dot, float, floor, Fn, length, max, min, mod, normalize, positionGeometry, screenSize, select, smoothstep, varying, varyingProperty, vec3 } from 'three/tsl';
import { lit, raining, roofTone, type F, type V3 } from './light';
import { sharedArray } from './shared.ts';
import { smooth, type Weather } from '../world/weather.ts';
import { HANDHELD } from '../ui/handheld.ts';

/** A phone draws this share of the drops, and draws them wider. */
const SHARE = HANDHELD ? 0.3 : 1, WIDER = HANDHELD ? 1.6 : 1;
/** A box in metres, its drops, how fast they fall, how wide and how strong they are drawn. */
const LAYERS = [{ wide: 16, high: 9, drops: 5200, falls: 7.6, width: 0.0032, most: 0.36 }, { wide: 26, high: 16, drops: 13000, falls: 8.4, width: 0.0052, most: 0.50 }, { wide: 76, high: 34, drops: 16000, falls: 9.2, width: 0.0110, most: 0.62 }].map(l => ({ ...l, drops: Math.round(l.drops * SHARE), width: l.width * WIDER }));
/** Heights of the eye over the ground between which the drops fade out; under the ground there are none. */
const FADE_FROM = 30, FADE_TO = 110, UNDER = -0.5;
/** What a fair day's wind does to a drop, metres a second, and the most any does. */
const WIND = 1.7, MOST_WIND = 6;
/** Seconds one is seen falling. */
const EXPOSURE = 0.028;

export class Rain {
  readonly mesh: THREE.Mesh;
  private readonly fallen = LAYERS.map(() => new THREE.Vector4()); private readonly speed = LAYERS.map(l => new THREE.Vector4(0, -l.falls, 0, 0));
  constructor() {
    let seed = 41; const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647, all = LAYERS.reduce((sum, l) => sum + l.drops, 0), places = new Float32Array(all * 4); let k = 0;
    // A quarter of the drops falls in the lightest rain, all of them in a downpour.
    LAYERS.forEach((l, layer) => { for (let i = 0; i < l.drops; i++) { places[k++] = random(); places[k++] = random(); places[k++] = random(); places[k++] = layer * 2 + Math.max(random() * 1.2 - 0.3, 0); } });
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('drop', new THREE.InstancedBufferAttribute(places, 4)); g.instanceCount = all;
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const drop = attribute<'vec4'>('drop', 'vec4'), layer = floor(drop.w.mul(0.5)), row = (list: THREE.Vector4[]) => (sharedArray(list as never, 'vec4' as never) as unknown as { element(i: unknown): THREE.Node<'vec4'> }).element(layer.toInt());
    const looks = row(LAYERS.map(l => new THREE.Vector4(l.wide, l.high, l.width, l.most))), fallen = row(this.fallen), speed = row(this.speed), strength = varyingProperty('float', 'vDrop');
    m.positionNode = Fn(() => {
      const box = looks.xyx as unknown as V3, ahead = drop.xyz.mul(box).add(fallen.xyz).sub(cameraPosition), off = ahead.sub(box.mul(floor(ahead.div(box)))).sub(box.mul(0.5)).toVar(), at = cameraPosition.add(off), away = length(off).toVar(), out = abs(off).div(box);
      // Never thinner than a pixel, but fainter; none so near that it would hang on the glass.
      const pixel = away.mul(2).div(abs((cameraProjectionMatrix as unknown as { element(i: number): THREE.Node<"vec4"> }).element(1).y).mul(screenSize.y)).toVar(), line = speed.xyz.mul(EXPOSURE), side = cross(line, off).toVar(), from = mod(drop.w, 2);
      strength.assign(looks.w.mul(fallen.w).mul(float(1).sub(smoothstep(0.36, 0.5, max(out.x, max(out.y, out.z))))).mul(smoothstep(1.8, 4.5, away)).mul(min(looks.z.div(pixel), 1)).mul(smoothstep(from, from.add(0.08), raining)));
      return select(strength.greaterThan(0.004).and(dot(side, side).greaterThan(1e-8)), at.add(line.mul(positionGeometry.y.sub(0.5))).add(normalize(side).mul(positionGeometry.x.mul(0.5).mul(max(looks.z, pixel)))), vec3(0, -1e5, 0));
    })();
    // A little of the sky and of the lamps near it: a drop is hardly lighter than what is behind it.
    const corner = varying(positionGeometry.xy);
    m.colorNode = lit(vec3(0.35) as V3, vec3(0, 1, 0) as V3, float(0) as F).add(roofTone.mul(0.8));
    m.opacityNode = (strength as unknown as F).mul(float(1).sub(corner.x.mul(corner.x).mul(0.7))).mul(smoothstep(0, 0.25, corner.y)).mul(float(1).sub(smoothstep(0.85, 1, corner.y)));
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 7; this.mesh.visible = false;
  }
  /** Moves it on with the wind's clock. `over`: metres of the eye over the ground. */
  fall(w: Weather, over: number): void {
    const shown = over > UNDER ? 1 - smooth(FADE_FROM, FADE_TO, over) : 0; this.mesh.visible = w.rain > 0 && shown > 0; if (!this.mesh.visible) return;
    const blown = WIND * Math.min(1, MOST_WIND / Math.max(w.gale * WIND, 0.001));
    LAYERS.forEach((l, i) => {
      const v = this.speed[i]!, f = this.fallen[i]!, wrap = (at: number, box: number) => at - box * Math.floor(at / box); v.x = w.wind[0] * blown; v.z = w.wind[1] * blown;
      f.set(wrap(f.x + v.x * w.passed, l.wide), wrap(f.y + v.y * w.passed, l.high), wrap(f.z + v.z * w.passed, l.wide), shown);
    });
  }
}
