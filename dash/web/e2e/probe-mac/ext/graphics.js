// What the graphics card does here: a compute pass over a million numbers whose result is checked.
export async function graphics() {
  if (!navigator.gpu) return { gpu: false }
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
  if (!adapter) return { gpu: true, adapter: null }
  const { vendor, architecture, device: chip, description, isFallbackAdapter, subgroupMinSize, subgroupMaxSize } = adapter.info ?? {}
  const { maxBufferSize, maxStorageBufferBindingSize, maxComputeInvocationsPerWorkgroup, maxComputeWorkgroupStorageSize, maxStorageBuffersPerShaderStage } = adapter.limits
  const facts = { gpu: true, adapter: { vendor, architecture, chip, description, isFallbackAdapter, subgroupMinSize, subgroupMaxSize },
    features: [...adapter.features], wgsl: [...(navigator.gpu.wgslLanguageFeatures ?? [])],
    limits: { maxBufferSize, maxStorageBufferBindingSize, maxComputeInvocationsPerWorkgroup, maxComputeWorkgroupStorageSize, maxStorageBuffersPerShaderStage } }
  const half = adapter.features.has('shader-f16')
  const device = await adapter.requestDevice({ requiredFeatures: half ? ['shader-f16'] : [], requiredLimits: { maxBufferSize, maxStorageBufferBindingSize } })
  const n = 1 << 20
  const wrong = []
  device.addEventListener('uncapturederror', (event) => wrong.push(event.error.message.slice(0, 200)))
  const numbers = device.createBuffer({ size: n * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST })
  const back = device.createBuffer({ size: n * 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
  device.queue.writeBuffer(numbers, 0, Float32Array.from({ length: n }, (_, i) => i % 1000))
  const type = half ? 'f16' : 'f32'
  const code = `${half ? 'enable f16;' : ''}
    @group(0) @binding(0) var<storage, read_write> v: array<f32>;
    @compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
      var x = ${type}(v[id.x]);
      for (var i = 0u; i < 32u; i++) { x = x * ${type}(0.5) + ${type}(1); }
      v[id.x] = f32(x);
    }`
  const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } })
  const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: numbers } }] })
  const since = performance.now()
  for (let round = 0; round < 20; round++) {
    const encoder = device.createCommandEncoder()
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, group)
    pass.dispatchWorkgroups(n / 64)
    pass.end()
    if (round === 19) encoder.copyBufferToBuffer(numbers, 0, back, 0, n * 4)
    device.queue.submit([encoder.finish()])
  }
  await back.mapAsync(GPUMapMode.READ)
  const all = new Float32Array(back.getMappedRange())
  facts.compute = { ms: Math.round((performance.now() - since) * 10) / 10, half, right: all.every((x) => Math.abs(x - 2) < 0.01), wrong }
  // How much it gives in one piece: what a model needs.
  facts.gives = {}
  for (const megabytes of [512, 1024, 2048, 4096]) {
    if (megabytes * 2 ** 20 > maxBufferSize) break
    device.pushErrorScope('out-of-memory')
    device.pushErrorScope('validation')
    const buffer = device.createBuffer({ size: megabytes * 2 ** 20, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
    const errors = [await device.popErrorScope(), await device.popErrorScope()].filter(Boolean)
    facts.gives[megabytes] = errors.length ? errors[0].message.slice(0, 120) : 'ok'
    buffer.destroy()
  }
  device.destroy()
  return facts
}
