// card.js: the graphics card while the model is on it. The device is Imagine's own and not the library's: so the two halves
// of the model can take turns on it, it gets its work in short portions, and Imagine learns when the card gives up.
import { Portions } from './portions.js'

const PATIENCE = 1000 // ms

// What the model's programs use where a card has it, as the library would ask for it.
const FEATURES = ['shader-f16', 'subgroups', 'subgroup-size-control', 'chromium-experimental-subgroup-matrix', 'atomic-vec2u-min-max', 'timestamp-query', 'texture-formats-tier1', 'texture-formats-tier2']
const LIMITS = ['maxBufferSize', 'maxStorageBufferBindingSize', 'maxStorageBuffersPerShaderStage', 'maxComputeWorkgroupStorageSize', 'maxComputeInvocationsPerWorkgroup', 'maxComputeWorkgroupSizeX']

export class Card {
  static async open(gpu = navigator.gpu) {
    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter) throw new Error('The browser found no graphics card it can use.')
    const requiredFeatures = FEATURES.filter((one) => adapter.features.has(one))
    const requiredLimits = Object.fromEntries(LIMITS.map((one) => [one, adapter.limits[one]]))
    return new Card(await adapter.requestDevice({ label: 'Imagine', requiredFeatures, requiredLimits }))
  }

  constructor(device, { patience = PATIENCE, clock } = {}) {
    Object.assign(this, { device, patience })
    this.full = false // something that was asked of it found no memory: what is drawn with it is not to be trusted
    this.gone = null // why the browser took it away
    this.tell = () => {} // hears how much is done of what takes the card long, from 0 to 1
    this.portions = new Portions(device, { clock, tell: (share) => this.tell(share) })
    this.ended = device.lost.then(({ reason, message }) => {
      if (reason !== 'destroyed') this.gone = message || 'It is lost.'
    })
    device.addEventListener('uncapturederror', ({ error }) => {
      console.error('The graphics card, for Imagine:', error.message)
      if (error instanceof GPUOutOfMemoryError) this.full = true
    })
  }

  // gaveUp says whether that was why something failed. The browser tells of it a moment after the failure.
  async gaveUp() {
    if (!this.full) await Promise.race([this.ended, new Promise((done) => setTimeout(done, this.patience))])
    return this.full || this.gone !== null
  }

  // idle is once it has done all that it was asked for.
  idle() {
    return this.device.queue.onSubmittedWorkDone()
  }

  // skip has it leave what it is at, as nobody wants the picture any more.
  skip() {
    this.portions.skip()
  }

  // close gives the card back all that was put on it.
  close() {
    this.device.destroy()
  }
}
