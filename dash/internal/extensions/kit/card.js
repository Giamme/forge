// card.js: the graphics card for a model that a page runs itself: import { Card, regain } from './~kit/card.js'.
//
//   const card = await Card.open('Tracer')   // the name is for the browser's log
//   const session = await ort.InferenceSession.create(file, { executionProviders: [{ name: 'webgpu', device: card.device }] })
//   const answer = await card.during(session.run(feeds)) // or an error, also where the browser says nothing any more
//   …
//   if (await card.gaveUp()) await regain()  // why something failed, and what a background page does then
//   await card.close()                       // the card has all its memory back
//
// The device is the extension's own and not the library's. So parts of a model can take turns on the card, which has
// everything back at once, also what the library would keep for another time; and the extension learns when the card gives
// up. Whatever the library asks of it goes to the card in short portions (portions.js), and the memory that it gives back
// lies ready for when it wants some again: up to 256 MB, or as many bytes as Card.open(name, { spare }) says.
import { Sweep } from './memory.js'
import { Portions } from './portions.js'

const PATIENCE = 1000 // ms until the browser has told that a card is lost
const ANSWERED = 1000 // ms until who waits for this page has its answer
const LOST = 'It is lost.' // where the browser says no more about it

// What a model's programs use where a card has it, as ONNX Runtime and transformers.js would ask for it.
const FEATURES = ['shader-f16', 'subgroups', 'subgroup-size-control', 'chromium-experimental-subgroup-matrix', 'atomic-vec2u-min-max', 'timestamp-query', 'texture-formats-tier1', 'texture-formats-tier2']
const LIMITS = ['BufferSize', 'StorageBufferBindingSize', 'StorageBuffersPerShaderStage', 'BindGroups', 'ComputeWorkgroupStorageSize', 'ComputeInvocationsPerWorkgroup', 'ComputeWorkgroupSizeX', 'ComputeWorkgroupSizeY', 'ComputeWorkgroupSizeZ', 'ComputeWorkgroupsPerDimension'].map((one) => `max${one}`)

export class Card {
  static async open(name, { gpu = navigator.gpu, ...how } = {}) {
    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter) throw new Error('The browser found no graphics card it can use.')
    const requiredFeatures = FEATURES.filter((one) => adapter.features.has(one))
    const requiredLimits = Object.fromEntries(LIMITS.map((one) => [one, adapter.limits[one]]))
    return new Card(await adapter.requestDevice({ label: name, requiredFeatures, requiredLimits }), name, how)
  }

  constructor(device, name, { patience = PATIENCE, ...how } = {}) {
    Object.assign(this, { device, patience })
    had = true
    this.full = false // something that was asked of it found no memory: what it answers from then on is not to be trusted
    this.gone = null // why the browser took it away
    this.tell = () => {} // hears how much is done of what takes the card long, from 0 to 1
    this.portions = new Portions(device, { ...how, tell: (share) => this.tell(share) })
    const all = new Sweep() // of what the library has on it
    this.waits = new Set() // how each that waits for something on the card is told that nothing comes any more
    let closed = false
    this.lost = device.lost.then(({ message }) => {
      if (closed) return // the reason tells nothing: WebKit has "destroyed" for both
      this.gone = message || LOST
      for (const fail of this.waits) fail(new Error(this.gone))
    })
    // close gives the card back all that was put on it, and ends once it is there for something else. The library has let go
    // of it before.
    this.close = () => {
      closed = true
      device.destroy()
      this.portions.end()
      return all.over()
    }
    device.addEventListener('uncapturederror', ({ error }) => {
      console.error(`The graphics card, for ${name}:`, error.message)
      if (error instanceof GPUOutOfMemoryError) this.full = true
    })
  }

  // during answers what the promise of some work on the card answers, and throws once the browser took the card away. WebKit
  // says nothing any more then to whoever waits for the card, who would wait for ever.
  async during(work) {
    if (this.gone) throw new Error(this.gone)
    let fail
    const lost = new Promise((_, failed) => this.waits.add((fail = failed)))
    try {
      return await Promise.race([work, lost])
    } finally {
      this.waits.delete(fail)
    }
  }

  // gaveUp says whether that was why something failed. The browser tells of it a moment after the failure.
  async gaveUp() {
    if (!this.full) await Promise.race([this.lost, new Promise((done) => setTimeout(done, this.patience))])
    return this.full || this.gone !== null
  }

  // idle is once it has done all that it was asked for.
  idle() {
    return this.device.queue.onSubmittedWorkDone()
  }

  // skip has it leave what it is at, as nobody wants what comes of it any more: what is left of lists of 50 commands and
  // more, or of as many as `long` says.
  skip(long) {
    this.portions.skip(long)
  }
}

let had = false // whether this page ever had a card

// regain says whether the browser has a card for this page, and is for a background page. WebKit has none for a page that it
// took one from until the page is loaded again: so that is what happens then, once the page has answered who waits for it.
export async function regain({ gpu = navigator.gpu, load = () => location.reload() } = {}) {
  if (await gpu?.requestAdapter().catch(() => null)) return true
  if (had) setTimeout(load, ANSWERED)
  return false
}
