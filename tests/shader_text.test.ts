// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shadersAsText } from '../src/render/shader_text.ts';

interface Real { readonly code: string }
/** A device that keeps what it was given. */
const device = () => {
  const made: Real[] = [], built: { vertex?: { module: Real }; fragment?: { module: Real }; compute?: { module: Real } }[] = [], build = (d: never) => { built.push(d); return d; };
  const d = { createShaderModule: ({ code }: Real) => { const m = { code }; made.push(m); return m; }, createRenderPipeline: build, createRenderPipelineAsync: build, createComputePipeline: build, createComputePipelineAsync: build } as unknown as GPUDevice;
  shadersAsText(d); return { d, made, built };
};

test('a shader is read by the graphics card only when a pipeline is built from it', () => {
  const { d, made, built } = device(), vertex = { module: d.createShaderModule({ code: 'v' }), entryPoint: 'main' }, fragment = { module: d.createShaderModule({ code: 'f' }), targets: [] }; assert.equal(made.length, 0);
  d.createRenderPipeline({ layout: 'auto', vertex, fragment }); assert.deepEqual(made.map(m => m.code), ['v', 'f']);
  assert.equal(built[0]!.vertex!.module, made[0]); assert.equal(built[0]!.fragment!.module, made[1]);
  // A shadow has no fragment; the same text is not read twice while it lives.
  void d.createRenderPipelineAsync({ layout: 'auto', vertex }); assert.equal(made.length, 2); assert.equal(built[1]!.vertex!.module, made[0]); assert.ok(!('fragment' in built[1]!));
});
test('the text stays what it was when its description is written over', () => {
  const { d, made } = device(), says = { code: 'one' }, module = d.createShaderModule(says); says.code = ''; d.createComputePipeline({ layout: 'auto', compute: { module } }); assert.deepEqual(made, [{ code: 'one' }]);
});
test('a real module goes through as it is', () => { const { d, built } = device(), module = { code: 'real' } as unknown as GPUShaderModule; void d.createComputePipelineAsync({ layout: 'auto', compute: { module } }); assert.equal(built[0]!.compute!.module, module); });
