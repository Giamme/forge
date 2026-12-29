// imagine-world.js: the app and the browser around Imagine, for its tests: a project's files and Imagine's own, the bus
// between its pages, a graphics card, a model that draws one colour for each seed, and canvases that keep a coarse picture
// of what is drawn on them.
import { createHash } from 'node:crypto'
import { vi } from 'vitest'
import { Desk } from '../../../internal/extensions/kit/desk.js'
import { Bench } from '../../../extensions/imagine/ai/bench.js'
import { toolsOf } from '../../../extensions/imagine/ai/tools.js'
import { MODEL } from '../../../extensions/imagine/engine/about.js'
import { Door } from '../../../extensions/imagine/engine/door.js'
import { Room } from '../../../extensions/imagine/engine/room.js'
import { Library, OWN } from '../../../extensions/imagine/library/library.js'
import { headOf } from '../../../extensions/imagine/pictures/head.js'
import './clocks.js'
import { fakeBridge } from './fake-bridge.js'

// ---- pictures

const GRID = 24 // cells that a canvas keeps, both ways: enough to tell two pictures apart
const WEIGHTS = { 'image/png': () => 0.4, 'image/webp': (quality) => 0.08 * quality, 'image/jpeg': (quality) => 0.12 * quality } // bytes for a pixel
const drawings = new Map() // the mark in a file that a canvas wrote -> its cells
const lent = new Map() // the addresses that a page made for files of its own

// writes are the kinds that the browser writes; one that is not in it comes out as a PNG, as browsers do it.
export const browser = { writes: Object.keys(WEIGHTS) }

const big = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const little = (n) => big(n).toReversed()
const letters = (text) => [...text].map((one) => one.charCodeAt(0))

// written is a file as short as its kind allows, with its size where programs look for it, and as heavy as is asked.
export function written(kind, { width, height, weight = 200, mark = '' }) {
  const said = letters(mark)
  const room = Math.max(said.length, 2 * Math.ceil((Math.round(weight) - 80) / 2)) // how much is in it, an even number of bytes
  const sides = {
    'image/png': [[137, ...letters('PNG'), 13, 10, 26, 10, ...big(13), ...letters('IHDR'), ...big(width), ...big(height), 8, 6, 0, 0, 0, 0, 0, 0, 0, ...big(room), ...letters('IDAT')], [0, 0, 0, 0, ...big(0), ...letters('IEND'), 0, 0, 0, 0]],
    'image/webp': [[...letters('RIFF'), ...little(22 + room), ...letters('WEBPVP8 '), ...little(10 + room), 0x30, 1, 0, 0x9d, 1, 0x2a, ...little(width).slice(0, 2), ...little(height).slice(0, 2)], []],
    'image/jpeg': [[0xff, 0xd8, 0xff, 0xe0, 0, 16, ...letters('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xc0, 0, 11, 8, ...big(height).slice(2), ...big(width).slice(2), 1, 1, 0x11, 0, 0xff, 0xda, 0, 2], [0xff, 0xd9]],
  }
  const [head, tail] = sides[kind]
  const file = new Uint8Array(head.length + room + tail.length).fill(7)
  file.set(head)
  file.set(said, head.length)
  file.set(tail, head.length + room)
  return file
}

class Canvas {
  constructor(width, height) {
    Object.assign(this, { width, height, cells: new Uint8ClampedArray(GRID * GRID * 4), said: [] })
  }

  getContext() {
    return (this.pen ??= new Pen(this))
  }

  async convertToBlob({ type = 'image/png', quality = 0.8 } = {}) {
    const kind = browser.writes.includes(type) ? type : 'image/png'
    const mark = `<<${createHash('sha1').update(this.cells).digest('hex')}>>`
    drawings.set(mark, this.cells.slice())
    return new Blob([written(kind, { width: this.width, height: this.height, weight: this.width * this.height * WEIGHTS[kind](quality), mark })], { type: kind })
  }

  close() {}
}

class Pen {
  constructor(own) {
    Object.assign(this, { own, fillStyle: '#000000', font: '' })
  }

  // paint colours the cells of a box; colour answers one by where it is in the box, from 0 to 1.
  paint(x, y, width, height, color) {
    const { own } = this
    for (let row = 0; row < GRID; row++) {
      for (let column = 0; column < GRID; column++) {
        const [across, down] = [(((column + 0.5) / GRID) * own.width - x) / width, (((row + 0.5) / GRID) * own.height - y) / height]
        if (across < 0 || across >= 1 || down < 0 || down >= 1) continue
        const [red, green, blue, there = 255] = color(across, down)
        if (there) own.cells.set([red, green, blue, there], (row * GRID + column) * 4)
      }
    }
  }

  fillRect(x, y, width, height) {
    const rgb = [1, 3, 5].map((at) => parseInt(this.fillStyle.slice(at, at + 2), 16))
    this.paint(x, y, width, height, () => rgb)
  }

  drawImage(source, x, y, width = source.width, height = source.height) {
    this.paint(x, y, width, height, (across, down) => cellOf(source, across, down))
  }

  putImageData(image, x, y) {
    this.paint(x, y, image.width, image.height, (across, down) => {
      const at = (Math.floor(down * image.height) * image.width + Math.floor(across * image.width)) * 4
      return image.data.subarray(at, at + 4)
    })
  }

  getImageData(_x, _y, width, height) {
    const image = new Image(new Uint8ClampedArray(width * height * 4), width, height)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) image.data.set(cellOf(this.own, x / width, y / height), (y * width + x) * 4)
    return image
  }

  measureText = (text) => ({ width: text.length * 7 })
  fillText = (text) => void this.own.said.push(text)
}

class Image {
  constructor(data, width, height) {
    Object.assign(this, typeof data === 'number' ? { data: new Uint8ClampedArray(data * width * 4), width: data, height: width } : { data, width, height })
  }
}

const cellOf = ({ cells }, across, down) => {
  const at = (Math.min(GRID - 1, Math.floor(down * GRID)) * GRID + Math.min(GRID - 1, Math.floor(across * GRID))) * 4
  return cells.subarray(at, at + 4)
}

// opened is a file or a canvas as a picture, all of it or a part, at another size if one is asked for.
async function opened(source, x = 0, y = 0, width = undefined, height = undefined, { resizeWidth, resizeHeight } = {}) {
  let whole = source
  if (!(source instanceof Canvas)) {
    const bytes = new Uint8Array(await source.arrayBuffer())
    const head = headOf(bytes)
    if (!head?.width) throw Object.assign(new Error('The source image could not be decoded.'), { name: 'InvalidStateError' })
    whole = new Canvas(head.width, head.height)
    const text = new TextDecoder('latin1').decode(bytes)
    const cells = drawings.get(/<<[0-9a-f]{40}>>/.exec(text)?.[0])
    if (cells) whole.cells.set(cells)
    else whole.getContext().paint(0, 0, head.width, head.height, () => [bytes.length % 200, head.width % 200, 90]) // a file of the project
  }
  const [wide, high] = [width ?? whole.width, height ?? whole.height]
  const own = new Canvas(resizeWidth ?? wide, resizeHeight ?? high)
  own.getContext().paint(0, 0, own.width, own.height, (across, down) => cellOf(whole, (x + across * wide) / whole.width, (y + down * high) / whole.height))
  return own
}

// drawing gives the page what jsdom lacks to work with pictures.
export function drawing() {
  browser.writes = Object.keys(WEIGHTS)
  vi.stubGlobal('OffscreenCanvas', Canvas)
  vi.stubGlobal('ImageData', Image)
  vi.stubGlobal('createImageBitmap', opened)
  Object.assign(URL, { createObjectURL: (file) => (lent.set(`blob:${lent.size + 1}`, file), `blob:${lent.size}`), revokeObjectURL: () => {} })
}

// ---- the app

// Painter is an engine as the room has them: it goes over a picture four times, and each seed has a colour.
export class Painter {
  constructor(id = 'bonsai') {
    Object.assign(this, { id, name: id, asked: [], closed: 0, lacks: null, wrong: null, hold: null, steps: 4 })
  }

  missing = async () => this.lacks

  async draw(what, { signal, tell }) {
    const { words, width, height, seed } = what
    this.asked.push(what)
    tell({ stage: 'words' })
    for (let step = 0; step < this.steps; step++) {
      tell({ stage: 'draws', step, steps: this.steps, ...(step && { picture: { data: colored(seed, 4, 4), width: 4, height: 4 } }) })
      await this.hold?.(words, step, signal)
      if (signal.aborted) throw signal.reason
    }
    if (this.wrong) throw new Error(this.wrong)
    return { data: colored(seed, width, height), width, height, model: 'Bonsai Image 4B' }
  }

  close = async () => void this.closed++
}

const colored = (seed, width, height) => {
  const data = new Uint8ClampedArray(width * height * 4)
  const color = Uint8Array.of((seed * 53) % 256, (seed * 97) % 256, (seed * 151) % 256, 255)
  new Uint32Array(data.buffer).fill(new Uint32Array(color.buffer)[0])
  return data
}

const bytesOf = async (data) => (data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data)

// imagineWorld is the app with a project in it, or with none. files: {path: text or bytes}. state is that of Imagine's own
// model, gpu whether the window has a graphics card, memory how many GB the computer has, program what answers for ComfyUI:
// {status, fetch}.
export function imagineWorld(files = {}, { state = 'ready', gpu = true, memory = 16, program = null, project = { id: 'shop', name: 'Shop', root: '/home/ada/shop' } } = {}) {
  const [shop, own] = [fakeBridge(files, { rooted: true }), fakeBridge()]
  const { bridge } = shop
  const world = { gpu, memory, ...shop, own, state, toasts: [], jobs: [], menus: [], looks: [], chats: [], runs: [], copied: [], confirms: true, prompts: null, saved: [], project }
  // Imagine's own folder is another place than the project.
  const both = {}
  for (const [name, does] of Object.entries(bridge.files)) {
    both[name] = async ({ folder, data, ...rest }) => {
      const what = { folder: folder === OWN ? 'own' : folder, ...rest, ...(data && { data: await bytesOf(data) }) }
      const answer = await (folder === OWN ? own.bridge.files[name](what) : does(what))
      if (folder === OWN && !['list', 'read'].includes(name)) shop.emit('files.changed', { folder: OWN, paths: [rest.path] })
      return answer
    }
  }
  bridge.files = { ...both, watch: async () => {} }
  bridge.project = { get: async () => world.project }
  // What is said on the bus is heard on every page, as a copy, a moment later.
  bridge.bus.send = async ({ topic, data }) => {
    const copy = JSON.stringify(data)
    setTimeout(() => shop.emit('bus.message', { topic, data: JSON.parse(copy), from: 'imagine' }))
  }
  Object.assign(bridge.ui, {
    toast: async (toast) => void world.toasts.push(toast),
    confirm: async (question) => (world.asked = question, { confirmed: world.confirms }),
    prompt: async (question) => (world.asked = question, { value: world.prompts }),
    copy: async ({ text }) => void world.copied.push(text),
    start_run: async (what) => void world.runs.push(what),
    save: async ({ name, data }) => (world.saved.push({ name, data: await bytesOf(data) }), { path: `~/Downloads/${name}` }),
  })
  Object.assign(bridge, {
    models: {
      device: async () => (world.gpu ? { gpu: true, software: false, memory: world.memory } : { gpu: false, reason: 'The browser found no graphics card.' }),
      list: async () => ({ models: [{ id: MODEL, title: 'Bonsai Image 4B', license: 'Apache-2.0', state: world.state, have: 0, size: 3_867_865_900 }] }),
      get: vi.fn(async () => {}),
      pause: vi.fn(async () => {}),
    },
    jobs: {
      start: async ({ title }) => ({ id: world.jobs.push({ title, done: 0, over: false }) }),
      progress: async ({ id, done, text }) => void Object.assign(world.jobs[id - 1], { done, text }),
      end: async ({ id }) => void (world.jobs[id - 1].over = true),
    },
    local: (id) => program ?? { status: async () => (world.looks.push(id), { state: 'missing' }) },
    chat: { open: async (what) => void world.chats.push(what) },
    menu: async (_at, entries) => void world.menus.push(entries.filter(Boolean)),
    picture: async (canvas) => ({ type: 'image', of: canvas }),
  })
  // Pictures are read from their address: ~own/… or a path of the project.
  world.fetch = vi.fn(async (address, { headers = {} } = {}) => {
    const path = String(address)
    const bytes = lent.has(path) ? await bytesOf(lent.get(path)) : path.startsWith(`${OWN}/`) ? own.has(path.slice(5)) && (await own.bridge.files.read({ folder: 'own', path: path.slice(5) })).data : shop.has(path) && (await bridge.files.read({ folder: '.', path })).data
    if (!bytes) return new Response(null, { status: 404 })
    const end = /bytes=0-(\d+)/.exec(headers.Range ?? '')?.[1]
    const part = bytes.slice(0, end === undefined ? undefined : Number(end) + 1)
    // Node's answers hand out Node's own Blob, which is another class than the page's.
    return Object.assign(new Response(part), { blob: async () => new Blob([part]) })
  })
  vi.stubGlobal('fetch', world.fetch)
  // unseen starts the page that runs unseen (background.js), with engines of the test. close is its window going away: what
  // the page was at stays as it is.
  world.unseen = (engines = [new Painter()], how = {}) => {
    const hears = []
    let there = true
    const own = Object.fromEntries(Object.entries(bridge.files).map(([name, does]) => [name, (what) => (there ? does(what) : new Promise(() => {}))]))
    const page = { ...bridge, files: own, on: (...one) => (hears.push(bridge.on(...one)), hears.at(-1)), bus: { send: async (one) => there && bridge.bus.send(one) } }
    const library = new Library(page)
    const room = new Room(page, { engines, library, tell: () => door.now(), show: (picture) => door.picture(picture), ...how })
    const door = new Door(page, { room, library })
    const desk = new Desk((call, where, before) => (before ?? new Bench(where, library)).open(call))
    const close = () => {
      there = false
      for (const off of hears) off()
    }
    door.open()
    return { library, room, door, tools: toolsOf(desk, { forge: page, room, library }), close }
  }
  // call is what a tool gets beside its input.
  world.call = (by = 'Claude', signal = new AbortController().signal) => ({ by, signal, files: bridge.files, store: bridge.store, project: bridge.project, ui: bridge.ui })
  return world
}

export const later = () => new Promise((done) => setTimeout(done, 5))
export const until = (does) => vi.waitFor(does, { timeout: 3000, interval: 5 })
