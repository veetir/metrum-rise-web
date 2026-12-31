// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera } from 'three/webgpu';
import { Fingers } from '../src/play/fingers.ts';
import type { Overlook as Over } from '../src/play/overlook.ts';

class Pointer extends Event { [k: string]: unknown; constructor(type: string, init: Record<string, unknown>) { super(type, { cancelable: true }); for (const k of ['pointerId', 'pointerType', 'clientX', 'clientY', 'button', 'buttons']) this[k] = init[k]; } }
Object.assign(globalThis, { addEventListener() {}, PointerEvent: Pointer, innerHeight: 400, innerWidth: 900 });
const { Overlook } = await import('../src/play/overlook.ts');
const flat = { ground: () => 0, top: () => 0, level: () => 0, half: 4096 } as unknown as ConstructorParameters<typeof Overlook>[1];
function hand(tool: boolean) {
  const canvas = Object.assign(new EventTarget(), { setPointerCapture() {} }), camera = new PerspectiveCamera(50, 2), over = new Overlook(camera, flat), heard: string[] = []; over.yaw = 0; over.pitch = -1; over.far = 100;
  new Fingers(canvas as unknown as HTMLElement, over, () => true, () => tool);
  for (const what of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) canvas.addEventListener(what, e => { if ((e as Pointer).pointerType === 'mouse') heard.push(what.slice(7)); });
  return { over, heard, touch: (what: string, id: number, x: number, y: number) => canvas.dispatchEvent(new Pointer('pointer' + what, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y })) };
}

test('a tap is a click, though the finger trembles', () => { const { heard, touch } = hand(false); touch('down', 1, 100, 100); touch('move', 1, 104, 103); touch('up', 1, 104, 103); assert.deepEqual(heard, ['move', 'down', 'up']); });

test('one finger takes the ground along with it', () => {
  const { over, heard, touch } = hand(false), x = over.pivot.x, z = over.pivot.z; touch('down', 1, 100, 100); touch('move', 1, 140, 100); touch('up', 1, 140, 100); assert.ok(over.pivot.x < x); assert.equal(over.pivot.z, z);
  touch('down', 1, 100, 100); touch('move', 1, 100, 150); touch('up', 1, 100, 150); assert.ok(over.pivot.z < z); assert.deepEqual(heard, []);
});

test('with a tool in hand one finger drags it from where it came down', () => { const { over, heard, touch } = hand(true), x = over.pivot.x; touch('down', 1, 100, 100); touch('move', 1, 140, 100); touch('up', 1, 150, 100); assert.deepEqual(heard, ['move', 'down', 'move', 'up']); assert.equal(over.pivot.x, x); });

test('a second finger lets go of the tool, and spreading comes nearer', () => {
  const { over, heard, touch } = hand(true); touch('down', 1, 100, 100); touch('move', 1, 140, 100); touch('down', 2, 240, 100); assert.equal(heard.at(-1), 'cancel'); touch('move', 2, 260, 100); touch('move', 2, 380, 100); assert.ok(Math.abs(over.far - 100 * 100 / 240) < 1e-6);
  touch('up', 2, 380, 100); const n = heard.length; touch('move', 1, 200, 100); touch('up', 1, 200, 100); assert.equal(heard.length, n);
});

test('what was touched last is still meant once the finger is lifted', () => { const canvas = Object.assign(new EventTarget(), { setPointerCapture() {} }); let left = 0; new Fingers(canvas as unknown as HTMLElement, {} as Over, () => true, () => true); canvas.addEventListener('pointerleave', () => { left++; }); for (const pointerType of ['touch', 'mouse']) canvas.dispatchEvent(new Pointer('pointerleave', { pointerType })); assert.equal(left, 1); });

test('the map turns the way two fingers do, about the place between them', () => {
  const { over, touch } = hand(false); over.put(); touch('down', 1, 350, 200); touch('down', 2, 550, 200); touch('move', 2, 550, 180);
  const at = over.pick(0, 0)!, yaw = over.yaw; touch('move', 1, 350, 220); touch('move', 2, 540, 160); touch('move', 1, 360, 240);
  assert.ok(over.yaw < yaw - 0.1, 'anticlockwise fingers, anticlockwise map'); over.put(); assert.ok(over.pick(0, 0)!.distanceTo(at) < 25, String(over.pick(0, 0)!.distanceTo(at)));
});
test('two fingers up or down always tilt the view and never move the map', () => {
  // As real fingers go: one ahead of the other, not quite straight, and with a tool in hand as well.
  for (const tool of [false, true]) for (const lag of [0, 1, 4]) for (const way of [-1, 1]) {
    const { over, touch } = hand(tool), { yaw, far, pitch } = over, x = over.pivot.x, z = over.pivot.z; touch('down', 1, 400, 200); touch('down', 2, 560, 210);
    for (let k = 1; k <= 16; k++) { touch('move', 1, 400 + k * 0.6, 200 + way * k * 6); touch('move', 2, 560 + k * 0.4, 210 + way * Math.max(k - lag, 0) * 6); }
    assert.ok(Math.abs(over.pitch - pitch) > 0.2 && Math.sign(over.pitch - pitch) === -way, `${tool} ${lag} ${way}: ${over.pitch - pitch}`); assert.deepEqual([over.yaw, over.far, over.pivot.x, over.pivot.z], [yaw, far, x, z], `${tool} ${lag} ${way}`);
  }
});
test('two fingers aside do not move the map either', () => { const { over, touch } = hand(false), x = over.pivot.x, z = over.pivot.z; touch('down', 1, 400, 200); touch('down', 2, 560, 200); for (let k = 1; k < 20; k++) { touch('move', 1, 400 + k * 5, 200); touch('move', 2, 560 + k * 5, 200); } assert.deepEqual([over.pivot.x, over.pivot.z], [x, z]); });

test('a finger moves the map where the tool has nothing to drag', () => {
  const canvas = Object.assign(new EventTarget(), { setPointerCapture() {} }), over = new Overlook(new PerspectiveCamera(50, 2), flat), heard: string[] = []; over.yaw = 0; over.pitch = -1; over.far = 100; new Fingers(canvas as unknown as HTMLElement, over, () => true, x => x > 500);
  for (const what of ['pointerdown', 'pointermove', 'pointerup']) canvas.addEventListener(what, () => heard.push(what)); const touch = (type: string, x: number) => canvas.dispatchEvent(new Pointer(`pointer${type}`, { pointerId: 1, pointerType: 'touch', clientX: x, clientY: 100 })), was = over.pivot.x;
  touch('down', 100); touch('move', 200); touch('up', 200); assert.notEqual(over.pivot.x, was); assert.deepEqual(heard, []); const x = over.pivot.x; touch('down', 600); touch('move', 700); touch('up', 700); assert.equal(over.pivot.x, x); assert.ok(heard.length > 2);
});
