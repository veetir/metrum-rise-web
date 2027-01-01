// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Safari keeps every shader it has read as a tree of a million small pieces, in the process that holds the graphics card, for as long as the page holds the module.
 * For the game's 260 that is 200 MB, and a phone ends that process. So three.js gets only the text here: the module is made when a pipeline is built from it, and let go of after.
 */
type Made = { -readonly [K in 'module']?: GPUShaderModule };
class ShaderText {
  private made: WeakRef<GPUShaderModule> | undefined; private readonly make: () => GPUShaderModule;
  constructor(make: () => GPUShaderModule) { this.make = make; }
  /** Two pipelines in a row out of the same text share one while it lives. */
  get module(): GPUShaderModule { let m = this.made?.deref(); if (!m) { m = this.make(); this.made = new WeakRef(m); } return m; }
  getCompilationInfo(): Promise<GPUCompilationInfo> { return this.module.getCompilationInfo(); }
}
const read = <T extends Made | undefined>(stage: T): T => (stage?.module instanceof ShaderText ? { ...stage, module: stage.module.module } : stage);

/** For every device made from now on. */
export function shadersAsText(devices: GPUDevice = GPUDevice.prototype): void {
  const { createShaderModule: module, createRenderPipeline: render, createRenderPipelineAsync: renderLater, createComputePipeline: compute, createComputePipelineAsync: computeLater } = devices;
  const drawn = (d: GPURenderPipelineDescriptor): GPURenderPipelineDescriptor => ({ ...d, vertex: read(d.vertex), ...(d.fragment && { fragment: read(d.fragment) }) }), worked = (d: GPUComputePipelineDescriptor): GPUComputePipelineDescriptor => ({ ...d, compute: read(d.compute) });
  // The descriptors are three's own and are written over after the call.
  devices.createShaderModule = function (d) { const own = { ...d }; return new ShaderText(() => module.call(this, own)) as unknown as GPUShaderModule; };
  devices.createRenderPipeline = function (d) { return render.call(this, drawn(d)); };
  devices.createRenderPipelineAsync = function (d) { return renderLater.call(this, drawn(d)); };
  devices.createComputePipeline = function (d) { return compute.call(this, worked(d)); };
  devices.createComputePipelineAsync = function (d) { return computeLater.call(this, worked(d)); };
}
