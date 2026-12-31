// SPDX-License-Identifier: GPL-3.0-or-later
/** A person from near: the game's figure with its bones, posed from its clips or put together for the water, the car and the scooter. */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { attribute, cos, float, interleavedGradientNoise, modelWorldMatrix, normalLocal, normalize, positionLocal, positionWorld, screenCoordinate, sin, smoothstep as smooth, step, time, uniform, uniformArray, uv, varying, vec3, vec4 } from 'three/tsl';
import { AFLOAT, type Strides, type Walker } from '../drive/walker.ts';
import { lerp, smoothstep } from '../drive/sums.ts';
import type { Warm } from './buildings';
import { hazed, lit, sunlight, type F, type V3 } from './light';

type Tone = readonly [number, number, number];
/** Colours of skin, top, layer, trousers, shoes, sole, hair, white of the eyes, iris, pupil, band and trim, as a screen shows them. */
const PIECES: readonly Tone[] = [[0.88, 0.70, 0.61], [0.24, 0.32, 0.42], [0.80, 0.79, 0.76], [0.25, 0.30, 0.38], [0.17, 0.16, 0.16], [0.80, 0.79, 0.76], [0.50, 0.40, 0.28], [0.78, 0.76, 0.74], [0.40, 0.47, 0.52], [0.03, 0.03, 0.03], [0.78, 0.80, 0.74], [0.10, 0.10, 0.11]];
export interface Look { name: string; file: string; strides: Strides; wears: Readonly<Record<number, Tone>> }
export const PEOPLE: readonly Look[] = [
  { name: 'Man', file: 'man', strides: { walk: 1.5, run: 3.1 }, wears: { 1: [0.27, 0.34, 0.30] } },
  { name: 'Woman', file: 'woman', strides: { walk: 1.41, run: 2.9 }, wears: { 1: [0.60, 0.50, 0.38], 2: [0.30, 0.33, 0.40], 3: [0.13, 0.17, 0.25], 6: [0.70, 0.58, 0.40] } },
];
/** Whoever rides the jet ski: a life vest over an old shirt, shorts, dark glasses. */
export const RIDER: Look = { name: 'Rider', file: 'rider', strides: { walk: 1.5, run: 3.1 }, wears: { 0: [0.84, 0.63, 0.51], 1: [0.90, 0.27, 0.11], 2: [0.27, 0.30, 0.31], 3: [0.14, 0.17, 0.25], 4: [0.111, 0.131, 0.15], 5: [0.065, 0.079, 0.095], 6: [0.25, 0.17, 0.12], 10: [0.105, 0.111, 0.125], 11: [0.163, 0.18, 0.202] } };
/** On its saddle: the hips, the left wrist from its grip, the left ankle, how far out the elbows are. */
const SADDLE_HIPS = [0, 0.80, -0.30] as const, SADDLE_WRIST = [0, 0.05, -0.08] as const, SADDLE_FOOT = [0.365, 0.245, -0.10] as const, ELBOWS = 0.95;
/** How they stand on the scooter, modelled on the man: each bone's turn, and hands and feet that the others are held to. */
const RIDE: Readonly<Record<string, readonly [number, number, number, number]>> = {
  hips: [-0.7049, 0.0452, 0.0561, 0.7057], spine: [0.0495, -0.0071, -0.0008, 0.9988], chest: [0.0297, -0.0043, -0.0005, 0.9996], neck: [-0.0523, -0.0037, -0.0984, 0.9938],
  arm_L: [-0.0764, 0.0307, -0.0496, 0.9954], arm_R: [0.0467, 0.0136, -0.0303, 0.9984], fore_L: [-0.4400, 0.3070, -0.2959, 0.7903], fore_R: [-0.5442, -0.2456, 0.3358, 0.7285],
  fing_L: [0.6660, 0.0376, 0.3797, 0.6410], fing_R: [0.6668, -0.1105, -0.3637, 0.6410], thigh_L: [-0.3170, 0.0384, -0.0092, 0.9476], thigh_R: [-0.1205, 0.0442, 0.0018, 0.9917], shin_L: [0.3787, 0.0592, 0.0047, 0.9236], shin_R: [0.3921, -0.1659, -0.0116, 0.9048],
};
const HANDS = { L: new THREE.Quaternion(0.9300, -0.0451, 0.2532, -0.2625).normalize(), R: new THREE.Quaternion(0.9275, -0.0025, -0.2561, -0.2722).normalize() }, FEET = { L: new THREE.Quaternion(-0.7062, 0.0353, 0.0353, 0.7062).normalize(), R: new THREE.Quaternion(-0.6916, -0.1474, -0.1474, 0.6916).normalize() };
/** On the scooter: the hips, the hands in the frame of its bars, the feet on its deck; how far the back bends with all of the weight forward, and back. */
const RIDE_HIPS = [0.0041, 1.015, -0.12] as const, RIDE_HANDS = [0.216, 0.8173, -0.095] as const, RIDE_FEET = { L: [0.043, 0.065], R: [-0.043, -0.235] } as const, BOW = [0.34, 0.26] as const, DECK = 0.1625;
/** Thrown off it: when, the hips' height for the man, how far they are pitched forward, and from the hips forward and over the ground the hands, the feet; how the feet and the neck are bent. Over the bars, onto the hands and the stomach, a while there, up on hands and knees, crouched, standing. */
const TUMBLE = [
  [0, 1.02, 0.25, 0.42, 0.98, 0.02, 0.17, 0, 0], [0.22, 1.05, 0.95, 0.70, 0.78, -0.62, 0.62, 0.9, -0.3], [0.45, 0.42, 1.42, 0.72, 0.10, -0.80, 0.50, 1.5, -0.7], [0.60, 0.19, 1.52, 0.70, 0.07, -0.88, 0.16, 1.6, -0.6],
  [0.95, 0.15, 1.55, 0.62, 0.05, -0.90, 0.10, 1.6, -0.2], [1.25, 0.16, 1.50, 0.46, 0.05, -0.88, 0.10, 1.5, -0.5], [1.60, 0.52, 1.15, 0.42, 0.06, -0.42, 0.12, 1.2, -0.5], [1.90, 0.58, 0.75, 0.38, 0.42, -0.04, 0.10, 0, -0.3], [2.30, 0.96, 0, 0.06, 0.82, 0, 0.10, 0, 0],
] as const, TUMBLE_ASIDE = [0.27, 0.11] as const;
/** The man's hips at rest over his soles. */
const HIPS = 0.96;
/** A breast stroke by the share of it done: from the hips towards the head, aside and before the chest, the hands; towards the feet and aside, the feet. */
const STROKE = [[0, 1.02, 0.09, 0.10, 0.86, 0.10], [0.28, 0.82, 0.48, 0.16, 0.84, 0.10], [0.46, 0.46, 0.30, 0.30, 0.66, 0.16], [0.60, 0.56, 0.10, 0.30, 0.50, 0.24], [0.74, 0.86, 0.08, 0.16, 0.66, 0.42], [0.88, 1.02, 0.09, 0.10, 0.86, 0.12], [1, 1.02, 0.09, 0.10, 0.86, 0.10]] as const;
/** The hips' depth and the back's pitch, upright to the chin and lying forward. */
const DEEP = [0.64, 0.38] as const, PITCH = [0.10, 1.26] as const, BREATH = 5;
const RIGHT = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0), BACK = new THREE.Vector3(0, 0, 1);
const SIDES = ['L', 'R'] as const;

/** One of a model's clips: what turns each bone, and what moves the hips. */
interface Clip { long: number; turns: (THREE.Interpolant | undefined)[]; hips: THREE.Interpolant | undefined }

export class Figure {
  readonly mesh: THREE.SkinnedMesh; readonly strides: Strides; private readonly model: THREE.Object3D;
  private readonly bones: THREE.Bone[]; private readonly rest: { turn: THREE.Quaternion; at: THREE.Vector3 }[]; private readonly clips = new Map<string, Clip>(); private readonly bone = new Map<string, number>(); private readonly over: number[]; /** The bones of both arms. */ private readonly hands: number[];
  /** Each bone's turn and place in the figure's frame, worked out when asked for. */ private readonly hips: number; private readonly tall: number; /** The foot's height at rest. */ private readonly ankle: number; private rested = 0;
  private readonly held: THREE.Quaternion[]; private readonly heldHips = new THREE.Vector3(); private readonly gone = uniform(0); private readonly wind = uniform(0);
  private readonly q = Array.from({ length: 6 }, () => new THREE.Quaternion()); private readonly v = Array.from({ length: 10 }, () => new THREE.Vector3());

  constructor(scene: THREE.Object3D, clips: readonly THREE.AnimationClip[], look: Look) {
    this.model = scene; this.strides = look.strides; let mesh: THREE.SkinnedMesh | undefined; scene.traverse(o => { if (o instanceof THREE.SkinnedMesh) mesh = o; }); if (!mesh) throw new Error(`${look.file} has no bones`);
    this.mesh = mesh; mesh.frustumCulled = false; const bones = this.bones = mesh.skeleton.bones; bones.forEach((b, i) => this.bone.set(b.name, i));
    this.hands = bones.flatMap((b, i) => (/^(clav|arm|fore|hand|fing)_/.test(b.name) ? [i] : [])); this.over = bones.map(b => bones.indexOf(b.parent as THREE.Bone)); this.rest = bones.map(b => ({ turn: b.quaternion.clone(), at: b.position.clone() })); this.held = bones.map(b => b.quaternion.clone()); this.hips = this.bone.get('hips')!; this.tall = this.rest[this.hips]!.at.y / HIPS; this.ankle = this.placeOf(this.bone.get('foot_L')!, new THREE.Vector3()).y;
    for (const c of clips) {
      const own: Clip = { long: c.duration, turns: bones.map(() => undefined), hips: undefined };
      for (const t of c.tracks) {
        const [name, what] = t.name.split('.') as [string, string], k = this.bone.get(name); if (k === undefined) continue;
        // Its own room for the answer, which is read at once.
        const reads = (t as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant(); if (what === 'quaternion') own.turns[k] = reads; else if (what === 'position' && k === this.hips) own.hips = reads;
      }
      this.clips.set(c.name, own);
    }
    mesh.material = clothed(PIECES.map((p, i) => look.wears[i] ?? p), this.gone, this.wind);
  }
  /** All of them, made ready and hidden. */
  static async all(scene: THREE.Scene, warm: Warm): Promise<Figure[]> {
    const all = await Promise.all(PEOPLE.map(p => Figure.load(p)));
    for (const f of all) { scene.add(f.object); await warm.mesh(f.mesh); f.object.visible = false; }
    return all;
  }
  static async load(look: Look): Promise<Figure> { const file = await new GLTFLoader().loadAsync(`/people/${look.file}.glb`); return new Figure(file.scene, file.animations, look); }

  get object(): THREE.Object3D { return this.model; }
  /** Seen through by a share: 1 is gone. */ fade(share: number): void { this.gone.value = share; }
  /** The wind of going in their clothes, metres a second. */ blow(speed: number): void { this.wind.value = speed; }

  private turnOf(c: Clip, k: number, share: number, out: THREE.Quaternion): THREE.Quaternion { const t = c.turns[k]; return t ? out.fromArray(t.evaluate(share * c.long) as unknown as number[]) : out.copy(this.rest[k]!.turn); }
  private hipsOf(c: Clip, share: number, out: THREE.Vector3): THREE.Vector3 { return c.hips ? out.fromArray(c.hips.evaluate(share * c.long) as unknown as number[]) : out.copy(this.rest[this.hips]!.at); }

  /** As the walker is after `seconds`. */
  walk(w: Walker, seconds: number): void {
    this.blow(0); this.rested = (this.rested + seconds) % 60;
    if (w.afloat < 1) this.pose(w.phase, w.reach, w.running > 0.001 ? w.running : 0);
    if (w.afloat > 0) { if (w.afloat < 1) this.hold(); this.swim(w.stroke, w.lying); this.easeFromHeld(smoothstep(0, 1, w.afloat)); }
  }
  pose(phase: number, walking: number, running: number): void {
    const stand = this.clips.get('stand')!, walk = this.clips.get('walk')!, run = this.clips.get('run')!, breath = this.rested / BREATH % 1, [q] = this.q as [THREE.Quaternion], [v] = this.v as [THREE.Vector3];
    this.bones.forEach((b, k) => { this.turnOf(stand, k, breath, b.quaternion); if (walking > 0) b.quaternion.slerp(this.turnOf(walk, k, phase, q), walking); if (running > 0) b.quaternion.slerp(this.turnOf(run, k, phase, q), running); });
    this.hipsOf(stand, breath, this.bones[this.hips]!.position).lerp(this.hipsOf(walk, phase, v), walking).lerp(this.hipsOf(run, phase, v), running);
  }
  /** Breathes on where only `pose` is used. */ breathe(seconds: number): void { this.rested = (this.rested + seconds) % 60; }
  /** Both arms go over from the pose there is to a clip's, which holds something. */
  arms(name: string, share: number): void { if (share <= 0) return; const c = this.clips.get(name)!, [q] = this.q as [THREE.Quaternion], to = smoothstep(0, 1, share); for (const k of this.hands) this.bones[k]!.quaternion.slerp(this.turnOf(c, k, 0, q), to); }
  /** Bends the back, radians. */
  bow(by: number): void { if (by !== 0) { this.bend('spine', by * 0.6); this.bend('chest', by * 0.4); } }
  /** The right arm goes up over the pose there is and waves. */
  signal(waves: number, seconds: number): void {
    const by = this.q[4]!;
    if (waves > 0) { this.turn('arm_R', by.setFromAxisAngle(BACK, -2.15 * waves)); this.turn('fore_R', by.setFromAxisAngle(BACK, (-0.55 + 0.4 * Math.sin(seconds * 9)) * waves)); }
  }
  /** At a share of a clip whose frame is the seat's; its first moments grow out of the pose there was. */
  act(name: string, share: number): void {
    const c = this.clips.get(name)!, full = smoothstep(0, 0.1, share), [q] = this.q as [THREE.Quaternion];
    this.bones.forEach((b, k) => { this.turnOf(c, k, share, q); if (full < 1) b.quaternion.slerp(q, full); else b.quaternion.copy(q); }); this.hipsOf(c, share, this.bones[this.hips]!.position);
  }
  /** Afloat with the water `AFLOAT` over the soles' place: treading it at `going` 0, swimming forward at 1. */
  private swim(stroke: number, going: number): void {
    this.astride(); let next = 1; while (next < STROKE.length - 1 && STROKE[next]![0] < stroke) next++;
    const a = STROKE[next - 1]!, b = STROKE[next]!, share = smoothstep(a[0], b[0], stroke), key = (i: number) => lerp(a[i]!, b[i]!, share), pitch = lerp(PITCH[0], PITCH[1], going), { tall } = this, hips = this.bones[this.hips]!;
    // They rise on the pull and sink a little in the glide.
    const [body, turn] = this.q.slice(4) as [THREE.Quaternion, THREE.Quaternion], to = this.v[8]!, end = this.q[3]!; body.setFromAxisAngle(RIGHT, pitch); hips.quaternion.premultiply(body);
    hips.position.set(0, AFLOAT - lerp(DEEP[0], DEEP[1], going) * tall + 0.03 * Math.sin(Math.PI * 2 * (stroke - 0.2)), -0.35 * going);
    this.turn('chest', turn.setFromAxisAngle(RIGHT, -0.22 * going)); this.turn('neck', turn.setFromAxisAngle(RIGHT, -0.62 * going));
    for (const side of SIDES) {
      const out = side === 'L' ? 1 : -1, round = Math.PI * 2 * stroke, pedal = round + (side === 'L' ? 0 : Math.PI);
      this.turn(`arm_${side}`, turn.setFromAxisAngle(BACK, 0.8 * out));
      // Upright the hands scull on the water before them and the feet pedal under them.
      to.set(lerp(0.40 + 0.10 * Math.cos(round), key(2), going) * out, lerp(0.34, key(1), going), lerp(0.30 + 0.06 * Math.sin(round), key(3), going)).multiplyScalar(tall).applyQuaternion(body).add(hips.position);
      this.reach('arm', 'fore', 'hand', side, to, end.copy(body).multiply(HANDS[side]));
      to.set(lerp(0.16, key(5), going) * out, lerp(-0.72 + 0.08 * Math.cos(pedal), -key(4), going), lerp(0.06 + 0.16 * Math.sin(pedal), -0.04, going)).multiplyScalar(tall).applyQuaternion(body).add(hips.position);
      this.reach('thigh', 'shin', 'foot', side, to, end.copy(body).multiply(turn.setFromAxisAngle(RIGHT, 0.9 * going)).multiply(FEET[side]));
    }
  }
  /** Stands on the scooter whose bars are at a place, turned so, in this figure's frame, the knees some metres lower and the weight forward 1 or back -1. */
  ride(bars: THREE.Vector3, facing: THREE.Quaternion, bent: number, weight: number): void {
    this.astride(true); const { tall } = this, hips = this.bones[this.hips]!, ahead = Math.max(weight, 0), back = Math.max(-weight, 0), end = this.q[3]!, to = this.v[8]!;
    // Forward over the bars on straight legs, or back and low behind them with the arms out.
    hips.position.set(RIDE_HIPS[0], DECK + (RIDE_HIPS[1] - DECK) * tall - bent - 0.03 * ahead - 0.11 * back, RIDE_HIPS[2] + 0.07 * ahead - 0.17 * back);
    this.bend('spine', BOW[0] * ahead + BOW[1] * back); this.bend('chest', 0.4 * BOW[0] * ahead);
    for (const side of SIDES) {
      const out = side === 'L' ? 1 : -1, foot = RIDE_FEET[side]; to.set(RIDE_HANDS[0] * out, RIDE_HANDS[1], RIDE_HANDS[2]).applyQuaternion(facing).add(bars); this.reach('arm', 'fore', 'hand', side, to, end.copy(facing).multiply(HANDS[side]));
      this.reach('thigh', 'shin', 'foot', side, to.set(foot[0], DECK + this.ankle, foot[1]), end.copy(FEET[side]));
    }
  }
  /** Sits astride the jet ski whose bars are at a place, turned so, in this figure's frame, with its left and right grip in the bars' own; `up` lifts them off the saddle, `lean` is the hull's roll and `pace` bends them forward, 0 to 1. */
  astern(bars: THREE.Vector3, facing: THREE.Quaternion, grips: readonly [THREE.Vector3, THREE.Vector3], up: number, lean: number, pace: number): void {
    this.astride(true); const low = Math.max(pace, up), end = this.q[3]!, turn = this.q[5]!, to = this.v[8]!;
    this.bones[this.hips]!.position.set(SADDLE_HIPS[0], SADDLE_HIPS[1] + 0.15 * up, SADDLE_HIPS[2] + 0.06 * up - 0.07 * low);
    // Down over the bars and into the turn with the hull; the eyes stay on the water ahead and go round the bend first.
    this.bend('spine', lerp(0.34, 0.58, low)); this.bend('chest', lerp(0.16, 0.24, low)); this.turn('spine', turn.setFromAxisAngle(BACK, -0.15 * lean));
    this.turn('neck', turn.setFromAxisAngle(UP, -0.5 * lean).multiply(end.setFromAxisAngle(RIGHT, -lerp(0.38, 0.66, low))));
    for (const side of SIDES) {
      const out = side === 'L' ? 1 : -1, grip = grips[side === 'L' ? 0 : 1]; this.turn(`arm_${side}`, turn.setFromAxisAngle(BACK, ELBOWS * out));
      to.set(SADDLE_WRIST[0], SADDLE_WRIST[1], SADDLE_WRIST[2]).add(grip).applyQuaternion(facing).add(bars); this.reach('arm', 'fore', 'hand', side, to, end.copy(facing).multiply(HANDS[side]));
      // The thigh along the saddle, the knee against it, the shin down.
      this.turn(`thigh_${side}`, turn.setFromAxisAngle(UP, 0.42 * out).multiply(end.setFromAxisAngle(RIGHT, -1)));
      this.reach('thigh', 'shin', 'foot', side, to.set(SADDLE_FOOT[0] * out, SADDLE_FOOT[1], SADDLE_FOOT[2]), end.copy(FEET.L));
    }
  }
  /** Thrown off the scooter some seconds ago, about the hips' place on the ground. */
  tumble(seconds: number): void {
    let next = 1; while (next < TUMBLE.length - 1 && TUMBLE[next]![0] < seconds) next++;
    const a = TUMBLE[next - 1]!, b = TUMBLE[next]!, share = smoothstep(a[0], b[0], seconds), key = (i: number) => lerp(a[i]!, b[i]!, share), { tall } = this, hips = this.bones[this.hips]!, turn = this.q[5]!, end = this.q[3]!, to = this.v[8]!;
    this.astride(); hips.quaternion.premultiply(turn.setFromAxisAngle(RIGHT, key(2))); hips.position.set(0, key(1) * tall, 0); this.bend('neck', key(8));
    for (const side of SIDES) {
      // One arm and one leg are always a little ahead of the other.
      const out = side === 'L' ? 1 : -1; this.reach('arm', 'fore', 'hand', side, to.set(TUMBLE_ASIDE[0] * out, key(4), (key(3) + 0.06 * out) * tall), HANDS[side]);
      this.reach('thigh', 'shin', 'foot', side, to.set(TUMBLE_ASIDE[1] * out, key(6), key(5) * tall - 0.05 * out), end.setFromAxisAngle(RIGHT, key(7)).multiply(FEET[side]));
    }
  }
  private astride(grips = false): void { this.bones.forEach((b, k) => { const r = RIDE[b.name]; if (r && (grips || !b.name.startsWith('fing'))) b.quaternion.set(...r); else b.quaternion.copy(this.rest[k]!.turn); }); }
  /** Keeps the pose there is, for the next to grow out of. */
  hold(): void { this.bones.forEach((b, k) => this.held[k]!.copy(b.quaternion)); this.heldHips.copy(this.bones[this.hips]!.position); }
  /** Mixes the pose there is with the held one: at 0 that, at 1 this. */
  easeFromHeld(share: number): void { if (share >= 1) return; const [q] = this.q as [THREE.Quaternion]; this.bones.forEach((b, k) => { q.copy(b.quaternion); b.quaternion.copy(this.held[k]!).slerp(q, share); }); this.bones[this.hips]!.position.lerpVectors(this.heldHips, this.bones[this.hips]!.position, share); }

  /** Bends a bone forward from the one it is on. */
  private bend(name: string, by: number): void { this.bones[this.bone.get(name)!]!.quaternion.premultiply(this.q[5]!.setFromAxisAngle(RIGHT, by)); }
  /** A bone's turn in the figure's frame. */
  private facing(k: number, out: THREE.Quaternion): THREE.Quaternion { out.identity(); for (let i = k; i >= 0; i = this.over[i]!) out.premultiply(this.bones[i]!.quaternion); return out; }
  private placeOf(k: number, out: THREE.Vector3): THREE.Vector3 { out.set(0, 0, 0); for (let i = k; i >= 0; i = this.over[i]!) out.applyQuaternion(this.bones[i]!.quaternion).add(this.bones[i]!.position); return out; }
  /** Turns a bone by a turn in the figure's frame. */
  private turn(name: string, by: THREE.Quaternion): void { this.turnAt(this.bone.get(name)!, by); }
  private turnAt(k: number, by: THREE.Quaternion): void { const over = this.facing(this.over[k]!, this.q[1]!), { quaternion } = this.bones[k]!; quaternion.premultiply(over).premultiply(by).premultiply(over.invert()); }
  /** Bends a limb the way it is bent already until its end is at a place and turned as told. */
  private reach(upper: string, lower: string, last: string, side: 'L' | 'R', to: THREE.Vector3, facing: THREE.Quaternion): void {
    const a = this.bone.get(`${upper}_${side}`)!, b = this.bone.get(`${lower}_${side}`)!, c = this.bone.get(`${last}_${side}`)!, [root, joint, end, way, aside, bend, p, r] = this.v as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3], by = this.q[2]!;
    this.placeOf(a, root); this.placeOf(b, joint); this.placeOf(c, end); const first = root.distanceTo(joint), second = joint.distanceTo(end); way.subVectors(to, root); const far = Math.min(Math.max(way.length(), Math.abs(first - second) + 0.01), first + second - 0.002); way.normalize();
    p.subVectors(joint, root); aside.copy(p).addScaledVector(way, -p.dot(way)).normalize(); const along = (first * first + far * far - second * second) / (2 * far);
    bend.copy(way).multiplyScalar(along).addScaledVector(aside, Math.sqrt(Math.max(first * first - along * along, 0)));
    this.turnAt(a, by.setFromUnitVectors(p.normalize(), r.copy(bend).normalize())); this.placeOf(b, joint); this.placeOf(c, end);
    this.turnAt(b, by.setFromUnitVectors(end.sub(joint).normalize(), r.copy(root).addScaledVector(way, far).sub(joint).normalize()));
    this.bones[c]!.quaternion.copy(this.facing(b, this.q[1]!).invert()).multiply(facing);
  }
}

function clothed(tones: readonly Tone[], gone: THREE.UniformNode<'float', number>, wind: THREE.UniformNode<'float', number>): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial(), colours = uniformArray(tones.map(t => new THREE.Vector3(...new THREE.Color().setRGB(...t, THREE.SRGBColorSpace).toArray())), 'vec3'), p = positionLocal, n = normalLocal;
  // Folds run down the cloth to the hem. It billows outwards and flies out behind.
  const flying = uv().y.mul(wind.div(11).min(1)), fold = p.y.mul(17).add(p.x.mul(9)).add(time.mul(19)), wave = sin(fold).mul(0.65).add(sin(fold.mul(1.7).add(p.x.mul(21)).add(time.mul(11))).mul(0.35)), behind = float(1).sub(smooth(-0.55, 0.35, n.z));
  m.positionNode = p.add(n.mul(flying).mul(wave.mul(0.014).add(0.016))).add(vec3(0, 0.035, -0.11).mul(flying).mul(behind).mul(wave.mul(0.45).add(1)));
  const normal = normalize(varying(modelWorldMatrix.mul(vec4(n.add(vec3(0, 0.55, 0).mul(flying).mul(cos(fold))), 0)).xyz)) as V3, paint = varying(colours.element(uv().x.mul(16).min(PIECES.length - 1).toInt())) as unknown as V3;
  m.opacityNode = step(interleavedGradientNoise(screenCoordinate.xy), float(1).sub(gone)); m.alphaTest = 0.5;
  m.colorNode = hazed(lit(paint.mul(attribute<'vec3'>('color', 'vec3')) as V3, normal, sunlight(positionWorld as V3), float(1) as F));
  return m;
}
