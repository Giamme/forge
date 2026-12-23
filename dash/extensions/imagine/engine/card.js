// card.js: the graphics card while the model is on it. The device is Imagine's own and not the library's: so the two halves
// of the model can take turns on it, and Imagine learns when the card gives up.
const PATIENCE = 2000 // ms

// What the model's programs use where a card has it, as the library would ask for it.
const FEATURES = ['shader-f16', 'subgroups', 'subgroup-size-control', 'chromium-experimental-subgroup-matrix', 'atomic-vec2u-min-max', 'timestamp-query', 'texture-formats-tier1', 'texture-formats-tier2']
const LIMITS = ['maxBufferSize', 'maxStorageBufferBindingSize', 'maxStorageBuffersPerShaderStage', 'maxComputeWorkgroupStorageSize', 'maxComputeInvocationsPerWorkgroup', 'maxComputeWorkgroupSizeX']

const from = performance.now()
export function note(card, what) {
  const all = globalThis[Symbol.for('@huggingface/webgpu/device-memory/v1')]?.get(card?.device)
  const mb = (n) => Math.round(n / 1e6)
  console.error(`PROBE ${((performance.now() - from) / 1000).toFixed(1)} ${what}${all ? ` | live ${mb(all.liveBytes)} MB, peak ${mb(all.peakBytes)} MB` : ''}`)
  if (all) all.peakBytes = all.liveBytes
}

export class Card {
  static async open(gpu = navigator.gpu) {
    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter) throw new Error('The browser found no graphics card it can use.')
    const requiredFeatures = FEATURES.filter((one) => adapter.features.has(one))
    const requiredLimits = Object.fromEntries(LIMITS.map((one) => [one, adapter.limits[one]]))
    return new Card(await adapter.requestDevice({ label: 'Imagine', requiredFeatures, requiredLimits }))
  }

  constructor(device) {
    this.device = device
    this.full = false // something that was asked of it found no memory: what is drawn with it is not to be trusted
    this.gone = null // why the browser took it away
    this.ended = device.lost.then(({ reason, message }) => {
      note(this, `LOST reason=${reason} message=${message}`)
      if (reason !== 'destroyed') this.gone = message || 'It is lost.'
    })
    device.addEventListener('uncapturederror', ({ error }) => {
      note(this, `UNCAPTURED ${error.constructor.name} ${error.message}`)
      if (error instanceof GPUOutOfMemoryError) this.full = true
    })
  }

  // gaveUp says whether that was why something failed. The browser tells of it a moment after the failure.
  async gaveUp() {
    if (!this.full) await Promise.race([this.ended, new Promise((done) => setTimeout(done, PATIENCE))])
    return this.full || this.gone !== null
  }

  // close gives the card back all that was put on it.
  close() {
    this.device.destroy()
  }
}
