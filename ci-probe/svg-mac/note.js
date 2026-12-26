// In this trial only: what the page of SVG Studio that runs unseen notes while the small model works.
import { forge } from '../~kit/forge-kit.js'

const began = Date.now()
const all = []
let later = null
let n = 0
export function note(...words) {
  all.push([n++, Date.now() - began, ...words.map((one) => (typeof one === 'string' ? one : JSON.stringify(one)))])
  later ??= setTimeout(() => {
    later = null
    forge.store.set({ key: 'probe', value: all.slice(-60) }).catch(() => {})
  }, 700)
}
globalThis.note = note

for (const kind of ['error', 'unhandledrejection']) addEventListener(kind, (event) => note(kind, String(event.reason?.stack ?? event.reason ?? event.message).slice(0, 700)))
note('page', navigator.userAgent, 'gpu' in navigator, 'Float16Array' in globalThis, `cores ${navigator.hardwareConcurrency}`)

const kept = []
// A card made of software is taken for a real one here, or the model would not be tried on it.
const really = globalThis.GPUAdapterInfo && Object.getOwnPropertyDescriptor(GPUAdapterInfo.prototype, 'isFallbackAdapter')?.get
if (really) Object.defineProperty(GPUAdapterInfo.prototype, 'isFallbackAdapter', { get: () => false })
if (globalThis.GPUAdapter) {
  const ask = GPUAdapter.prototype.requestDevice
  GPUAdapter.prototype.requestDevice = async function (how) {
    const { limits, info } = this
    note('adapter', info?.vendor, info?.architecture, info?.device, info?.description, `fallback ${really?.call(info)}`, [...this.features].join(' '))
    note('limits', Object.fromEntries(['maxBufferSize', 'maxStorageBufferBindingSize', 'maxStorageBuffersPerShaderStage', 'maxComputeWorkgroupStorageSize', 'maxComputeInvocationsPerWorkgroup', 'maxComputeWorkgroupSizeX', 'maxBindGroups'].map((name) => [name, limits[name]])))
    note('asked of it', how?.requiredFeatures ?? [], Object.keys(how?.requiredLimits ?? {}).length)
    const device = await ask.call(this, how)
    const { queue } = device
    const count = { held: 0, most: 0, largest: 0, lists: 0, buffers: 0 }
    kept.push(device, queue)
    globalThis.card = () => `${count.lists} lists, ${count.buffers} buffers made, holds ${(count.held / 1e6).toFixed(0)} MB, most ${(count.most / 1e6).toFixed(0)} MB, largest ${(count.largest / 1e6).toFixed(0)} MB`
    device.lost.then(({ reason, message }) => note('LOST', reason, message, globalThis.card()))
    device.addEventListener('uncapturederror', ({ error }) => note('CARD', error?.constructor?.name, String(error?.message).slice(0, 700)))
    const make = device.createBuffer.bind(device)
    device.createBuffer = (what) => {
      const buffer = make(what)
      count.buffers++
      count.held += what.size
      count.most = Math.max(count.most, count.held)
      count.largest = Math.max(count.largest, what.size)
      const destroy = buffer.destroy.bind(buffer)
      let there = true
      buffer.destroy = () => {
        if (there) count.held -= what.size
        there = false
        destroy()
      }
      return buffer
    }
    const submit = queue.submit.bind(queue)
    queue.submit = (lists) => (count.lists++, submit(lists))
    return device
  }
}
