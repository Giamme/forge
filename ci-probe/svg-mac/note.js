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
    forge.store.set({ key: 'probe', value: all.slice(-140) }).catch(() => {})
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
    globalThis.waits = undefined
    globalThis.card = () => `${count.lists} lists, the longest done after ${Math.round(globalThis.waits?.longest ?? 0)} ms, ${count.buffers} buffers made, holds ${(count.held / 1e6).toFixed(0)} MB, most ${(count.most / 1e6).toFixed(0)} MB, largest ${(count.largest / 1e6).toFixed(0)} MB`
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

// What the model looks at: how much of the picture came through the browser's canvas.
const colours = (data) => {
  let [n, ...sums] = [0, 0, 0, 0]
  for (let i = 0; i < data.length; i += 4) {
    if (Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) > 20) n++
    for (const c of [0, 1, 2]) sums[c] += data[i + c]
  }
  return `${((400 * n) / data.length).toFixed(1)} % has a colour, on the whole ${sums.map((sum) => ((4 * sum) / data.length).toFixed(1)).join(' ')}`
}
globalThis.lookedAt = (data, bitmap) => {
  note('it looks at', `${bitmap.width} × ${bitmap.height}:`, colours(data))
  for (const [name, canvas] of [['unseen', new OffscreenCanvas(256, 256)], ['of the page', Object.assign(document.createElement('canvas'), { width: 256, height: 256 })]])
    for (const willReadFrequently of [true, false]) {
      const to = canvas.getContext('2d', { willReadFrequently })
      to.fillStyle = '#fff'
      to.fillRect(0, 0, 256, 256)
      to.drawImage(bitmap, 0, 0, 256, 256)
      note(`the same on a canvas ${name}, ${willReadFrequently ? 'to be read' : 'to be shown'}:`, colours(to.getImageData(0, 0, 256, 256).data))
      break
    }
}

// drawnBy is a picture made of numbers alone, and what the model's eye gives for it on a computer's processor (synth.json).
const SIDE = 2048
function synth() {
  const planes = new Float32Array(3 * SIDE * SIDE)
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      let rgb = [255, 255, 255]
      if ((x - 600) ** 2 + (y - 700) ** 2 < 400 ** 2) rgb = [28, 92, 168]
      if (x >= 1100 && x < 1900 && y >= 500 && y < 900) rgb = [195, 76, 60]
      if (x >= 300 && x < 1700 && y >= 1300 && y < 1420) rgb = [20, 20, 20]
      if (y >= 1500 && (x + y) % 256 < 16) rgb = [112, 173, 87]
      for (let c = 0; c < 3; c++) planes[c * SIDE * SIDE + y * SIDE + x] = rgb[c] / 127.5 - 1
    }
  return planes
}
let checked = false
globalThis.checkEye = async (ort, see) => {
  if (checked) return
  checked = true
  const right = await fetch(new URL('./synth.json', import.meta.url)).then((answer) => answer.json())
  const out = await see.run({ pixel_values: new ort.Tensor('float32', synth(), [1, 3, SIDE, SIDE]) }, Object.keys(right))
  for (const [name, { shape, step, values }] of Object.entries(right)) {
    const all = await out[name].getData()
    let [ab, aa, bb, far, bad] = [0, 0, 0, 0, 0]
    values.forEach((a, i) => {
      const b = Number(all[i * step])
      if (!Number.isFinite(b)) return void bad++
      ;(ab += a * b), (aa += a * a), (bb += b * b), (far = Math.max(far, Math.abs(a - b)))
    })
    if (String(out[name].dims) !== String(shape)) note('eye', name, `other shape ${out[name].dims} ${shape}`)
    note('eye', name, `like ${(ab / Math.sqrt(aa * bb)).toFixed(4)}, size ${Math.sqrt(bb / aa).toFixed(3)}, farthest ${far.toFixed(3)}${bad ? `, ${bad} are no numbers` : ''}`)
    out[name].dispose()
  }
}
