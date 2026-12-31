// SPDX-License-Identifier: GPL-3.0-or-later
/** Draws the player's own car: the nearest shape of a model of the traffic, with a body that moves on its springs over the wheels. */
import { cornersOf } from './corners.ts';
import * as THREE from 'three/webgpu';
import { pictureAt } from './pictures';
import { abs, attribute, cameraPosition, cos, dot, float, mix, modelWorldMatrix, normalize, positionLocal, positionWorld, pow, sin, step, texture, uniform, uv, varying, vec3, vec4 } from 'three/tsl';
import type { DrivenCar } from '../drive/car.ts';
import type { Parts } from '../drive/crew.ts';
import { DOORS, type Door } from '../drive/seat.ts';
import { Tools } from '../drive/tools.ts';
import { Beacons } from './beacons';
import { beaming, CAR, carLook, DUSK, glowing, lampSquares, LORRY, shine, type Model } from './cars.ts';
import closeups from '../../made/closeups.json' with { type: 'json' };
import { glossy, hazed, lamp, lampWay, light, sunlight, type F, type V3 } from './light';
import { Rows } from './rows';
import { OwnShade } from './own_shade.ts';
import { square, type Shades } from './shades';
import { soiled, stuff } from './stuff';
import type { Soil } from '../drive/dirt.ts';
import { BrushSpray, brushed, pressed, type Brushes } from './sweeping';

/** What of its lamps is on, a sum: brake, left, right, reverse. */
export const LAMP = { brake: 1, left: 2, right: 4, reverse: 8 } as const;
const isLorry = (make: { high: number }): boolean => make.high > 3;
/** Whether a vehicle has a model for near, and so may be driven: the others are made for the traffic. */
export const isDetailed = (model: Model): boolean => model.make.name in closeups;
/** Colours as the menu shows them, red, green and blue from 0 to 1. */
export const paintsOf = (model: Model): readonly (readonly number[])[] => (model.make.painted === false ? [] : model.make.paints?.length ? model.make.paints : isLorry(model.make) ? LORRY : CAR);
/** The body turns about this height over the ground. */
const AXIS = 0.35;
/** Strength of the two headlights together. */
const LAMPS = 450;

/** Parts of the near models: the driver, and the door beside them; and how far that swings, radians. */
const DRIVER = 20, DOOR = 25, SWING = 1.1;
/** What a crew moves on a vehicle: the part, whether it swings about an upright hinge or up about an axle, where that is, how far it turns, and by which of `Parts`. */
interface Moved { part: number; up?: boolean; at: readonly [number, number]; turn: number; by: 'x' | 'y' | 'z' | 'w' }
const MOVED: Readonly<Record<string, readonly Moved[]>> = {
  ambulanssi_ela: [{ part: 9, at: [0.85, -2.998], turn: 1.75, by: 'x' }, { part: 10, at: [-0.85, -2.998], turn: -1.75, by: 'x' }],
  garbage_truck_18t: [{ part: 19, at: [-1.145, 3.6], turn: -SWING, by: 'y' }, { part: 23, up: true, at: [1.38, -3.8], turn: 1, by: 'w' }],
  hearse: [{ part: 19, at: [-0.915, 1.455], turn: -SWING, by: 'y' }, { part: 22, up: true, at: [1.8, -2.5], turn: 1.693, by: 'z' }],
}, /** The stretcher inside. */ STRETCHER = 11;
/** The doors that are not a car's or a lorry's. */
const OWN: Readonly<Record<string, Door>> = { ambulanssi_ela: DOORS.van, katuharja: DOORS.sweeper, hearse: DOORS.hearse };
/** A sweeper raises all of its dust from this pace, m/s. */
const DUSTY = 1.5;
/** The near model of a vehicle, which has an inside and doors: drawn as soon as it is here. */
interface Near { body: THREE.Mesh; glass: THREE.Mesh; door: Door; hinge: THREE.UniformNode<'vec2', THREE.Vector2>; state: 'none' | 'coming' | 'here' }

export class DrivenView {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.Mesh[]; private readonly glow: Rows; private readonly beams: Rows; private readonly shades: Shades; private readonly models: readonly Model[];
  private readonly night = uniform(0); private readonly pixel = uniform(0); private readonly pose = uniform(new THREE.Vector4(0, 0, 0, 1)); private readonly paint = uniform(new THREE.Vector4(1, 1, 1, 0)); private readonly body = uniform(new THREE.Vector3());
  private readonly turn = new THREE.Matrix4(); private readonly whole = new THREE.Matrix4(); /** The ground it stands on. */ private readonly flat = new THREE.Matrix4(); private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ'); private readonly edge = new THREE.Vector3(); private readonly colour = new THREE.Color();
  private readonly flash = uniform(new THREE.Vector2()); /** The brushes' angle and lift. */ private readonly brush = uniform(new THREE.Vector2()); private readonly beacons = new Beacons(); private readonly spray = new BrushSpray(); private readonly shade = new OwnShade();
  private kind = 0; private readonly near: (Near | undefined)[] = []; private readonly open = uniform(0); private readonly empty = uniform(0); /** What its crew moves: rear doors, the door beside the driver, tailgate, lifter; and whether the stretcher is out. */ private readonly moved = uniform(new THREE.Vector4()); private readonly out = uniform(0);

  constructor(models: readonly Model[], shades: Shades) {
    this.models = models; this.shades = shades; this.group.visible = false;
    const { body, pose, paint, night, pixel, brush } = this, flash = mix(this.flash.y, this.flash.x, step(0, positionLocal.x)) as F;
    const sprung = (v: V3): V3 => {
      const p = v.sub(vec3(0, AXIS, 0)), cl = cos(body.z), sl = sin(body.z), x = p.x.mul(cl).sub(p.y.mul(sl)), y = p.x.mul(sl).add(p.y.mul(cl)), cp = cos(body.y), sp = sin(body.y);
      return vec3(x, y.mul(cp).add(p.z.mul(sp)).add(AXIS).add(body.x), p.z.mul(cp).sub(y.mul(sp))) as V3;
    };
    this.meshes = models.map(({ make, maps, shape }) => {
      const g = new THREE.BufferGeometry(); for (const name of ['position', 'normal', 'uv', 'ids']) g.setAttribute(name, shape.getAttribute(name)); g.setIndex(shape.getIndex());
      const m = new THREE.Mesh(g, carLook(maps, make.wheels, night, { place: vec4(0), pose, paint }, { body: sprung, world: v => modelWorldMatrix.mul(vec4(v, 0)).xyz as V3, flash }));
      m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false; this.group.add(m); return m;
    });
    const world = (v: V3) => modelWorldMatrix.mul(vec4(v, 0)).xyz as V3, held = (hinge: THREE.UniformNode<'vec2', THREE.Vector2>) => (v: V3, part: F, turnOnly: boolean): V3 => {
      return mix(v, swung(v, hinge.x as F, hinge.y as F, this.open.mul(SWING) as F, turnOnly), is(part, DOOR)).mul(float(1).sub(is(part, DRIVER).mul(turnOnly ? 0 : this.empty))) as V3;
    };
    models.forEach(({ make }, k) => {
      if (!(make.name in closeups)) return;
      // The game's places have the nose along -z, the models along +z.
      const door: Door = OWN[make.name] ?? (isLorry(make) ? DOORS.lorry : DOORS.car), hinge = uniform(new THREE.Vector2(-door.hinge![0], -door.hinge![1])), swings = make.name in MOVED ? this.manned(MOVED[make.name]!, held(hinge)) : held(hinge), { brushes } = closeups[make.name as keyof typeof closeups] as { brushes?: Brushes }, turns = brushes && brushed(brushes, brush.x as F, brush.y as F), open = (v: V3, part: F, turnOnly: boolean) => swings(turns ? turns(v, part, turnOnly) : v, part, turnOnly), maps = ['albedo', 'orm', 'lamps'].map(what => {
        const t = new THREE.TextureLoader().load(pictureAt(`/cars/close/${make.name}_${what}.webp`)); t.flipY = false; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.colorSpace = what === 'orm' ? THREE.NoColorSpace : THREE.SRGBColorSpace; return t;
      });
      const body = new THREE.Mesh(blank(), carLook(maps, make.wheels, night, { place: vec4(0), pose, paint }, { body: brushes ? pressed(brushes, sprung) : sprung, world, open, flash, made: (from, p, n, w) => stuff(varying(attribute<'vec4'>('ids', 'vec4').z.mul(255)).add(0.5).floor() as F, p, n, w, positionWorld as V3, from) }));
      const glass = new THREE.Mesh(body.geometry, glazed(maps, v => sprung(open(v, attribute<'vec4'>('ids', 'vec4').x.mul(255) as F, false)), v => world(open(v, attribute<'vec4'>('ids', 'vec4').x.mul(255) as F, true)))); glass.renderOrder = 5; (body.material as THREE.Material).transparent = true; body.renderOrder = 2; /* After the shadow under it. */
      for (const m of [body, glass]) { m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false; this.group.add(m); }
      this.near[k] = { body, glass, door, hinge, state: 'none' }; this.shade.add(k, body);
    });
    this.glow = new Rows(new THREE.Mesh(lampSquares(), glowing(night, pixel)), ['place', 'head', 'tail'], 1); this.beams = new Rows(new THREE.Mesh(square(), beaming(night)), ['place', 'head', 'tail'], 1);
    for (const r of [this.beams, this.glow]) { r.mesh.renderOrder = 6; r.mesh.visible = false; this.group.add(r.mesh); }
    this.group.add(this.beacons.mesh, this.spray.mesh, this.shade.mesh);
  }
  /** Makes the shadow of every model ready; the models themselves `drawAll` draws once. */
  ready(renderer: THREE.WebGPURenderer): Promise<void> { return this.shade.ready(renderer); }
  /** How one gets into the vehicle as it is drawn now. */
  get door(): Door { const n = this.near[this.kind]; return n?.state === 'here' ? n.door : DOORS.plain; }
  /** What a crew moves, on top of what else does. */
  private manned(all: readonly Moved[], rest: Moves): Moves {
    return (v, part, turnOnly) => {
      let out = rest(v, part, turnOnly); for (const { part: k, up, at: [a, b], turn, by } of all) { const angle = this.moved[by].mul(turn) as F; out = mix(out, up ? raised(v, a, b, angle, turnOnly) : swung(v, float(a) as F, float(b) as F, angle, turnOnly), is(part, k)) as V3; }
      return out.mul(float(1).sub(is(part, STRETCHER).mul(turnOnly ? 0 : this.out))) as V3;
    };
  }
  /** How dirty it is, and up to where along it a wash has come. */
  soil([level, r, g, b]: Soil, washed: number): void { soiled.level.value = level; soiled.tint.value.set(r, g, b); soiled.washed.value = washed; }
  /** What its crew has open. */
  work(parts: Parts): void { this.moved.value.set(parts.rear, parts.side, parts.gate, parts.lift); this.out.value = parts.empty ? 1 : 0; }
  /** The driver's door, 0 to 1, and whether nobody sits behind the wheel. */
  crew(open: number, empty: boolean): void { this.open.value = open; this.empty.value = empty ? 1 : 0; }
  /** Fetches a near model ahead of need. */
  async fetch(kind: number): Promise<void> {
    const n = this.near[kind], { name } = this.models[kind]!.make; if (!n || n.state !== 'none') return; n.state = 'coming';
    try {
      const answer = await fetch(`/cars/close/${name}.bin`); if (!answer.ok) throw new Error(`Could not load ${name}`);
      const raw = await answer.arrayBuffer(), { corners, body, glass } = closeups[name as keyof typeof closeups], index = new THREE.BufferAttribute(new Uint32Array(raw, corners * 24).slice(), 1), shapes = [[n.body, 0, body], [n.glass, body, glass]] as const;
      const parts = cornersOf(raw, corners); for (const [mesh, first, count] of shapes) { const g = new THREE.BufferGeometry(); for (const [key, a] of Object.entries(parts)) g.setAttribute(key, a); g.setIndex(index); g.setDrawRange(first, count); mesh.geometry = g; }
      n.state = 'here'; if (this.group.visible) this.show(true);
    } catch (why) { n.state = 'none'; console.error(why); }
  }
  private show(on: boolean): void { const n = this.near[this.kind], close = n?.state === 'here'; this.meshes[this.kind]!.visible = on && !close; if (n) n.body.visible = n.glass.visible = on && close; }
  /** Draws the shadow of the vehicle as it stands now. */
  cast(renderer: THREE.WebGPURenderer, eye: THREE.Vector3): void { if (this.group.visible) this.shade.draw(renderer, eye); }
  hide(): void { this.group.visible = false; this.spray.stop(); lamp.value.w = 0; }
  /** Another model or colour. */
  pick(kind: number, paint: number): void {
    this.show(false); this.kind = kind; this.show(true); void this.fetch(kind);
    const model = this.models[kind]!, { beacons, siren, long, wide, high } = model.make, [r, g, b] = paintsOf(model)[paint] ?? [1, 1, 1]; this.beacons.fit(beacons ?? [], !!siren, long, wide, high); this.spray.stop(); this.colour.setRGB(r!, g!, b!, THREE.SRGBColorSpace); this.paint.value.set(this.colour.r, this.colour.g, this.colour.b, this.paint.value.w);
  }

  update(seconds: number, car: DrivenCar, tools: Tools, lamps: number, camera: THREE.PerspectiveCamera, runs: boolean): void {
    const { make } = this.models[this.kind]!, { tip, track, size, body } = car, near = this.near[this.kind], heading = car.heading + Math.PI, { whole, turn, edge } = this;
    whole.makeRotationFromEuler(this.euler.set(-car.pitch, heading, car.lean)).setPosition(car.x, car.y, car.z); this.flat.copy(whole);
    if (tip.angle !== 0) {
      // Over the outer wheels; its side is wider than those and does not sink into the ground.
      const x = -Math.sign(tip.angle) * track / 2; turn.makeRotationZ(tip.angle); edge.set(x, 0, 0).applyMatrix4(turn); turn.setPosition(x - edge.x, -edge.y, 0); whole.multiply(turn);
      whole.elements[13]! += Math.max(size.wide - track, 0) / 2 * Math.abs(Math.sin(tip.angle));
    }
    for (const mesh of [this.meshes[this.kind], near?.body, near?.glass]) if (mesh?.visible) { mesh.matrix.copy(whole); mesh.matrixWorldNeedsUpdate = true; }
    this.body.value.set(body.y - car.y, body.pitch - car.pitch, body.lean - car.lean); this.pose.value.set(0, car.steer, car.rolled, 1); this.paint.value.w = lamps;
    this.night.value = !runs ? 0 : Math.min(Math.max((DUSK[0] - light.height) / (DUSK[0] - DUSK[1]), 0), 1); this.pixel.value = 2 * Math.tan(camera.fov * Math.PI / 360) / 1084;
    if (this.night.value > 0) { shine(this.glow, make, car.x, car.y, car.z, heading, body.pitch, 1); shine(this.beams, make, car.x, car.y, car.z, heading, car.pitch, 1); this.beams.array[5] = 0; /* Ahead shines the real lamp. */ }
    const { head } = make, c = Math.cos(body.pitch); lampWay.value.set(Math.sin(heading) * c, Math.sin(body.pitch), Math.cos(heading) * c); lamp.value.set(car.x + Math.sin(heading) * (head[2]! + 0.1), car.y + head[1]!, car.z + Math.cos(heading) * (head[2]! + 0.1), LAMPS * this.night.value);
    this.glow.done(); this.beams.done(); this.flash.value.set(tools.flash(0), tools.flash(1)); this.brush.value.set(tools.angle, tools.lift);
    this.beacons.show(whole, this.flash.value.x, make.beacons?.length === 1 ? 0 : this.flash.value.y, Math.min(Math.max((DUSK[0] - light.height) / (DUSK[0] - DUSK[1]), 0), 1));
    if (tools.brushes) this.spray.follow(seconds, whole, -Math.sin(car.travel) * car.speed, -Math.cos(car.travel) * car.speed, tools.sweeping ? Math.min(Math.abs(car.speed) / DUSTY, 1) * tools.meets : 0, tools.sweeping);
    // Boxes stand in until the near model is here.
    if (near?.state === 'here') this.shade.follow(this.kind, whole, this.flat, make, Math.max(1 - Math.abs(tip.angle), 0)); else { this.shade.hide(); this.shades.add(car.x, car.y, car.z, heading, make.wide, make.high, make.long, car.pitch, 1, isLorry(make) ? -1 : make.high > 2 ? -0.95 : -0.85, isLorry(make) ? 0.95 : make.high > 2 ? 0.7 : 0.3, 0.25); }
  }
}

type Moves = (v: V3, part: F, turnOnly: boolean) => V3;
const is = (part: F, k: number): F => step(abs(part.sub(k)), 0.5) as F;
/** Turned about an upright hinge. */
function swung(v: V3, x: F, z: F, angle: F, turnOnly: boolean): V3 { const at = turnOnly ? vec3(0) : vec3(x, 0, z), c = cos(angle), s = sin(angle), d = v.sub(at); return at.add(vec3(d.x.mul(c).sub(d.z.mul(s)), d.y, d.x.mul(s).add(d.z.mul(c)))) as V3; }
/** Turned up at the back, about an axle across the vehicle. */
function raised(v: V3, y: number, z: number, angle: F, turnOnly: boolean): V3 { const at = turnOnly ? vec3(0) : vec3(0, y, z), c = cos(angle), s = sin(angle), d = v.sub(at); return at.add(vec3(d.x, d.y.mul(c).sub(d.z.mul(s)), d.y.mul(s).add(d.z.mul(c)))) as V3; }

/** One corner laid out like a near model's, so that its look can be made ready before the model is here. */
function blank(): THREE.BufferGeometry { const g = new THREE.BufferGeometry(); for (const [key, a] of Object.entries(cornersOf(new ArrayBuffer(72), 3))) g.setAttribute(key, a); g.setIndex(new THREE.BufferAttribute(new Uint32Array(3), 1)); return g; }

/** Panes that one sees through, less at a glancing angle. */
function glazed([albedo, orm]: THREE.Texture[], place: (v: V3) => V3, facing: (v: V3) => V3): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }); m.positionNode = place(positionLocal as V3);
  const pane = texture(albedo!, uv()), normal = normalize(varying(facing(attribute<'vec4'>('normal', 'vec4').xyz as V3))) as V3, view = normalize(cameraPosition.sub(positionWorld)) as V3;
  m.colorNode = hazed(glossy(pane.rgb as V3, normal, view, texture(orm!, uv()).g as F, float(0) as F, sunlight(), float(1) as F, 0.6)); m.opacityNode = mix(pane.a, 1, pow(float(1).sub(abs(dot(normal, view))), 4).mul(0.7));
  return m;
}
