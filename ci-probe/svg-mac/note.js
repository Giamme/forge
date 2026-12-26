// In this trial only: what the page of SVG Studio that runs unseen notes while the small model works.
import { Card } from '../~kit/card.js'
import { forge } from '../~kit/forge-kit.js'

const began = Date.now()
const all = []
let later = null
let n = 0
// A page that is loaded again counts from the start.
const me = began % 1e7
export function note(...words) {
  all.push([me, n++, Date.now() - began, ...words.map((one) => (typeof one === 'string' ? one : JSON.stringify(one)))])
  later ??= setTimeout(() => {
    later = null
    forge.store.set({ key: 'probe', value: all.slice(-140) }).catch(() => {})
  }, 700)
}
globalThis.note = note
// What the model writes, as it comes, in pieces.
let had = 0
globalThis.wrote = (text) => {
  if (text.length < had) had = 0
  if (text.length < had + 600 && !text.endsWith('</svg>')) return
  note('WROTE', had, [text.slice(had)])
  had = text.length
}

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
const small = () => Object.assign(document.createElement('canvas'), { width: 64, height: 64 })
async function others() {
  const red = small()
  const on = red.getContext('2d')
  on.fillStyle = '#f00'
  on.fillRect(0, 0, 64, 64)
  const shown = (what) => {
    const to = small().getContext('2d')
    to.drawImage(what, 0, 0, 64, 64)
    return colours(to.getImageData(0, 0, 64, 64).data)
  }
  note('a red canvas on another:', shown(red))
  const image = new Image()
  image.src = red.toDataURL()
  await image.decode()
  note('a red picture of the page:', shown(image))
  note('a red bitmap:', shown(await createImageBitmap(red)))
  note('a red bitmap of a file:', shown(await createImageBitmap(await new Promise((done) => red.toBlob(done)))))
}
globalThis.lookedAt = (data, bitmap) => {
  others().catch((error) => note('no others:', String(error)))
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
// Each eye (eyes.py) looks at that picture: how like the right numbers are its own after each layer, how long does it take
// and how much of the card.
const WEIGHTS = 'vision_encoder_fp16.onnx_data'
const HOW = (globalThis.HOW = { extra: { optimization: { constant_folding_max_output_size_in_bytes: '1000000' } } })
let tried = false
globalThis.tryEyes = async (ort, read) => {
  if (tried) return
  tried = true
  const weights = await read()
  const right = await fetch(new URL('./synth.json', import.meta.url)).then((answer) => answer.json())
  const picture = synth()
  for (const name of ['C', 'D', 'B', 'A']) {
    try {
      const graph = new Uint8Array(await (await fetch(new URL(`./eye-${name}.bin`, import.meta.url))).arrayBuffer())
      let since = performance.now()
      const took = () => ((performance.now() - since) / 1000).toFixed(1)
      const see = await ort.InferenceSession.create(graph, { executionProviders: ['webgpu'], logSeverityLevel: 3, externalData: [{ path: WEIGHTS, data: weights }], ...(name !== 'A' && HOW) })
      const device = await ort.env.webgpu.device
      const card = new Card(device, `eye ${name}`)
      note('eye', name, 'is open after', took(), globalThis.card?.())
      since = performance.now()
      const run = async () => {
        const out = await see.run({ pixel_values: new ort.Tensor('float32', picture, [1, 3, SIDE, SIDE]) }, Object.keys(right))
        return Object.fromEntries(await Promise.all(Object.entries(out).map(async ([name, one]) => [name, { dims: one.dims, all: await one.getData() }])))
      }
      const out = await Promise.race([run(), card.lost.then(() => { throw new Error(`the card is lost: ${card.gone}`) })])
      note('eye', name, 'looked in', took(), globalThis.card?.())
      const lines = []
      for (const [layer, { step, values }] of Object.entries(right)) {
        const { all } = out[layer]
        let [ab, aa, bb, bad] = [0, 0, 0, 0]
        values.forEach((a, i) => {
          const b = Number(all[i * step])
          if (!Number.isFinite(b)) return void bad++
          ;(ab += a * b), (aa += a * a), (bb += b * b)
        })
        lines.push(`${layer.replace('tap ', '').replace('transformer layers.', 'L').replace('blocks.', 'B')} ${(ab / Math.sqrt(aa * bb)).toFixed(4)}×${Math.sqrt(bb / aa).toFixed(3)}${bad ? ` ${bad} BAD` : ''}`)
      }
      for (let i = 0; i < lines.length; i += 12) note('eye', name, lines.slice(i, i + 12).join(', '))
      since = performance.now()
      const again = await see.run({ pixel_values: new ort.Tensor('float32', picture, [1, 3, SIDE, SIDE]) }, ['image_features'])
      await again.image_features.getData()
      note('eye', name, 'looked once more in', took(), globalThis.card?.())
      await see.release()
      card.close()
    } catch (error) {
      note('eye', name, 'FAILED', String(error?.stack ?? error).slice(0, 600), globalThis.card?.())
    }
  }
}
