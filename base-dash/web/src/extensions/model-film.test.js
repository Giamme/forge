// A model as a picture that moves: which moments of a movement it is made of, that programs which have never heard of
// Model play the file, and what the dialog and the AI's tool do with it. The painter, which needs WebGL, is a stand-in
// whose pictures say in their colours what they were taken of.
import { crc32, inflateSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { toolsOf } from '../../../extensions/model/ai/tools.js'
import { Film, coloursFor } from '../../../extensions/model/out/film.js'
import { command } from '../../../extensions/model/view/commands.js'
import { filmed, momentsOf, secondsOf } from '../../../extensions/model/view/film.js'
import { openFilming } from '../../../extensions/model/view/filming.js'
import { exportMenu } from '../../../extensions/model/view/menu.js'
import { Studio } from '../../../extensions/model/view/studio.js'
import { built, project, sceneOf, serve, worker } from './model-kit.js'

// A picture is dark, with a light line that stands the further to the right the further the lamp leans.
const { taken, Painter } = vi.hoisted(() => {
  const taken = []
  class Painter {
    colours = { back: '#112233', pool: '#ffffff' }
    soft = false
    patch() {}
    dispose() {}
    shoot(world, eye, { width, height, clear = false }) {
      const [x, y] = world.matrixOf('Head').slice(4, 6)
      const lean = Math.round((Math.atan2(-x, y) * 180) / Math.PI) + 0
      const { turn, far, target } = eye.state
      taken.push({ lean, turn, far, target, back: this.colours.back, clear, size: [width, height] })
      const data = new Uint8ClampedArray(width * height * 4)
      for (let i = 0; i < data.length; i += 4) data.set((i / 4) % width === lean / 10 ? [250, 240, 200, 255] : [20, 30, 60, clear ? 128 : 255], i)
      return { width, height, data }
    }
  }
  return { taken, Painter }
})
vi.mock('../../../extensions/model/view/painter.js', () => ({ Painter, SAMPLES: 96 }))

// until waits longer than vi.waitFor's own second: a film is half a second of real work, and more beside other tests.
const until = (does) => vi.waitFor(does, { timeout: 4000 })

// ---- other programs

// gifOf reads a .gif as the format says: its pictures as they stand on the screen one after the other, for how long each
// does, and which part of it each wrote.
function gifOf(bytes) {
  const word = (i) => bytes[i] | (bytes[i + 1] << 8)
  const text = (i, n) => String.fromCharCode(...bytes.subarray(i, i + n))
  expect(text(0, 6)).toBe('GIF89a')
  const [width, height] = [word(6), word(8)]
  const table = (i) => [...bytes.subarray(13 + i * 3, 16 + i * 3)]
  const screen = new Uint8Array(width * height * 4)
  const pictures = []
  let [i, long, skips, forever] = [13 + 768, 0, -1, false]
  while (bytes[i] !== 0x3b) {
    if (bytes[i] === 0x21 && bytes[i + 1] === 0xff) {
      forever = text(i + 3, 11) === 'NETSCAPE2.0' && word(i + 16) === 0
      i += 19
    } else if (bytes[i] === 0x21) {
      expect([bytes[i + 1], bytes[i + 2], (bytes[i + 3] >> 2) & 7]).toEqual([0xf9, 4, 1])
      long = word(i + 4)
      skips = bytes[i + 3] & 1 ? bytes[i + 6] : -1
      i += 8
    } else {
      expect(bytes[i]).toBe(0x2c)
      const box = [word(i + 1), word(i + 3), word(i + 5), word(i + 7)]
      expect([bytes[i + 9], bytes[i + 10]]).toEqual([0, 8])
      const data = []
      for (i += 11; bytes[i]; i += bytes[i] + 1) data.push(...bytes.subarray(i + 1, i + 1 + bytes[i]))
      i++
      const numbers = unsqueezed(data)
      expect(numbers.length).toBe(box[2] * box[3])
      numbers.forEach((n, k) => n !== skips && screen.set([...table(n), 255], ((box[1] + Math.floor(k / box[2])) * width + box[0] + (k % box[2])) * 4))
      pictures.push({ screen: screen.slice(), long, box })
    }
  }
  expect(i).toBe(bytes.length - 1)
  return { width, height, forever, pictures }
}

// unsqueezed undoes the packing of a .gif, which starts at codes of 9 bits and ends at 12.
function unsqueezed(data) {
  const out = []
  let [bits, held, at, size, before] = [0, 0, 0, 9, null]
  let known = []
  const begin = () => ((known = Array.from({ length: 258 }, (_, n) => [n])), (size = 9), (before = null))
  begin()
  for (;;) {
    while (bits < size) {
      if (at === data.length) throw new Error('the codes stop before their end')
      held |= data[at++] << bits
      bits += 8
    }
    const code = held & ((1 << size) - 1)
    held >>>= size
    bits -= size
    if (code === 257) return out
    if (code === 256) {
      begin()
      continue
    }
    const run = known[code] ?? [...before, before[0]]
    if (code > known.length) throw new Error(`there is no code ${code} yet`)
    for (const n of run) out.push(n)
    if (before && known.length < 4096) known.push([...before, run[0]])
    if (known.length === 1 << size && size < 12) size++
    before = run
  }
}

// pngOf reads a .png that moves: its parts with their sums, and its pictures.
function pngOf(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset)
  expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
  const parts = []
  for (let i = 8; i < bytes.length; ) {
    const [long, name] = [view.getUint32(i), String.fromCharCode(...bytes.subarray(i + 4, i + 8))]
    const data = bytes.subarray(i + 8, i + 8 + long)
    expect(view.getUint32(i + 8 + long), `the sum of ${name}`).toBe(crc32(bytes.subarray(i + 4, i + 8 + long)))
    parts.push({ name, data })
    i += 12 + long
  }
  const of = (name) => parts.find((one) => one.name === name).data
  const [colours, solid] = [of('PLTE'), of('tRNS')]
  const [width, height] = [new DataView(of('IHDR').slice().buffer).getUint32(0), new DataView(of('IHDR').slice().buffer).getUint32(4)]
  const screen = new Uint8Array(width * height * 4)
  const pictures = []
  const order = []
  let head = null
  for (const { name, data } of parts) {
    const own = new DataView(data.slice().buffer)
    if (name === 'fcTL') {
      order.push(own.getUint32(0))
      head = { box: [own.getUint32(12), own.getUint32(16), own.getUint32(4), own.getUint32(8)], long: (100 * own.getUint16(20)) / own.getUint16(22) }
    } else if (name === 'IDAT' || name === 'fdAT') {
      if (name === 'fdAT') order.push(own.getUint32(0))
      const rows = inflateSync(name === 'fdAT' ? data.subarray(4) : data)
      const [x, y, wide, high] = head.box
      expect(rows.length).toBe((wide + 1) * high)
      for (let row = 0; row < high; row++) {
        expect(rows[row * (wide + 1)]).toBe(0)
        for (let k = 0; k < wide; k++) {
          const n = rows[row * (wide + 1) + 1 + k]
          screen.set([...colours.subarray(n * 3, n * 3 + 3), solid[n]], ((y + row) * width + x + k) * 4)
        }
      }
      pictures.push({ ...head, screen: screen.slice() })
    }
  }
  expect(order).toEqual(order.map((_, i) => i))
  return { width, height, names: parts.map((one) => one.name), pictures, count: new DataView(of('acTL').slice().buffer).getUint32(0) }
}

const paint = (width, height, colour) => {
  const out = new Uint8ClampedArray(width * height * 4)
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) out.set(colour(x, y), i)
  return out
}
// off is how far a picture is from another on the whole, of 255, where both are laid on a ground.
function off(a, b, ground = 0) {
  let sum = 0
  for (let i = 0; i < a.length; i += 4) {
    for (let k = 0; k < 3; k++) sum += Math.abs((a[i + k] * a[i + 3]) / 255 + ground * (1 - a[i + 3] / 255) - (b[i + k] * b[i + 3]) / 255 - ground * (1 - b[i + 3] / 255))
  }
  return (sum / a.length) * (4 / 3)
}

async function made(pictures, { width, height, clear, long = 4 }) {
  const film = new Film({ width, height, clear }, pictures)
  for (const one of pictures) film.add(one, long)
  return film.end()
}

describe('the file', () => {
  const [width, height] = [24, 16]
  const [sand, sea, red] = [[222, 200, 150, 255], [30, 90, 160, 255], [200, 30, 40, 255]]
  // A red square goes along a beach.
  const at = (step) => paint(width, height, (x, y) => (y > 5 && y < 9 && x >= step && x < step + 3 ? red : y > 10 ? sea : sand))

  it('is a .gif that plays for ever, to the letter where the colours are few, and holds only what is another', async () => {
    const pictures = [at(2), at(3), at(3), at(9)]
    const got = gifOf(await made(pictures, { width, height }))
    expect(got).toMatchObject({ width, height, forever: true })
    // Two that are alike are one that stands twice as long.
    expect(got.pictures.map(({ long, box }) => [long, box])).toEqual([[4, [0, 0, 24, 16]], [8, [2, 6, 4, 3]], [4, [3, 6, 9, 3]]]) // prettier-ignore
    expect(got.pictures.map(({ screen }) => screen)).toEqual([at(2), at(3), at(9)].map((one) => new Uint8Array(one)))
  })

  it('is near to what it shows where the colours are many, and stays so while they change a little at a time', async () => {
    const sky = (step) => paint(96, 64, (x, y) => [90 + x + step, 140 + y / 2 + step, 250 - x / 2 - y / 3, 255])
    const pictures = Array.from({ length: 12 }, (_, i) => sky(i))
    const got = gifOf(await made(pictures, { width: 96, height: 64 }))
    const plays = got.pictures.flatMap(({ screen, long }) => Array(long / 4).fill(screen))
    expect(plays).toHaveLength(12)
    plays.forEach((screen, i) => expect(off(screen, pictures[i]), `picture ${i}`).toBeLessThan(3))
  })

  it('ends where a reader looks for the end, however long a picture is', async () => {
    // No two of these colours stand side by side twice, so that each takes a code of its own.
    const colour = (n) => [(n % 16) * 16, Math.floor(n / 16) * 16, 0, 255]
    const row = [0]
    for (let i = 0; i < 8460; i++) row.push((row[i] + 1 + (Math.floor(i / 251) % 16)) % 251)
    for (let wide = 8436; wide < 8452; wide++) {
      const picture = paint(wide, 1, (x) => colour(row[x]))
      const film = new Film({ width: wide, height: 1 }, [picture])
      film.add(picture, 4)
      expect(gifOf(await film.end()).pictures[0].screen).toEqual(new Uint8Array(picture))
    }
  })

  it('has no dot of a far colour by itself, where that helps nothing', async () => {
    const [rust, night] = [[100, 60, 20, 255], [20, 24, 22, 255]]
    const halves = (right) => paint(width, height, (x, y) => (x < 12 ? rust : right(x, y)))
    const film = new Film({ width, height }, [halves(() => night)]) // two colours, and the far one is the first
    // One is as the night is, and those after it are a little warmer.
    film.add(halves((x, y) => (x === 12 && !y ? night : [21, 25, 23, 255])), 4)
    const [{ screen }] = gifOf(await film.end()).pictures
    expect(screen).toEqual(new Uint8Array(halves(() => night)))
  })

  it('reads as well where its codes run out and begin anew', async () => {
    let seed = 7
    const next = () => (seed = (seed * 48271) % 2147483647)
    const colours = Array.from({ length: 200 }, () => [next() % 256, next() % 256, next() % 256, 255])
    const noise = paint(200, 150, () => colours[next() % 200])
    const { pictures } = gifOf(await made([noise], { width: 200, height: 150 }))
    expect(off(pictures[0].screen, noise)).toBeLessThan(0.51)
  })

  it('is a .png that moves with nothing behind the model, and what is not solid is as it was on any page', async () => {
    // A ball with a soft edge and a shadow goes to the right.
    const ball = (step) =>
      paint(48, 32, (x, y) => {
        const far = Math.hypot(x - 14 - step, y - 14)
        const solid = Math.max(0, Math.min(1, 9 - far))
        const shade = Math.max(0, 0.5 - Math.abs(y - 26) / 8) * (Math.abs(x - 16 - step) < 10 ? 1 : 0)
        return solid ? [240, 120 + 6 * y, 40, 255 * solid] : [0, 0, 0, 255 * shade]
      })
    const pictures = [0, 4, 8].map(ball)
    const got = pngOf(await made(pictures, { width: 48, height: 32, clear: true, long: 5 }))
    expect(got).toMatchObject({ width: 48, height: 32, count: 3 })
    expect(got.names).toEqual(['IHDR', 'acTL', 'PLTE', 'tRNS', 'fcTL', 'IDAT', 'fcTL', 'fdAT', 'fcTL', 'fdAT', 'IEND'])
    expect(got.pictures[0].box).toEqual([0, 0, 48, 32])
    got.pictures.forEach(({ screen, long }, i) => {
      expect(long).toBe(5)
      for (const ground of [0, 255]) expect(off(screen, pictures[i], ground), `picture ${i} on ${ground}`).toBeLessThan(2)
    })
  })

  it('has a colour for what is small, however much there is of the rest', () => {
    const wall = paint(200, 200, (x, y) => (x > 98 && x < 102 && y > 98 && y < 102 ? [20, 240, 230, 255] : [150 + ((x * 7 + y * 3) % 64), 140 + ((x + y * 5) % 64), 130 + ((x * 3 + y) % 64), 255]))
    const colours = coloursFor([wall], 255)
    expect(colours).toHaveLength(255 * 4)
    const near = Array.from({ length: 255 }, (_, i) => Math.hypot(colours[i * 4] - 20, colours[i * 4 + 1] - 240, colours[i * 4 + 2] - 230))
    expect(Math.min(...near)).toBeLessThan(6)
  })
})

describe('the moments of a movement', () => {
  const sum = (moments) => Math.round(secondsOf(moments) * 100) / 100
  it('are 25 a second, and the last goes on to the first', () => {
    const moments = momentsOf({ length: 2 })
    expect([moments.length, sum(moments), moments[0].time, moments.at(-1).time]).toEqual([50, 2, 0, 1.96])
    expect(new Set(moments.map((one) => one.long))).toEqual(new Set([4]))
  })

  it('are fewer a second of a long one, which still takes as long as it does', () => {
    const moments = momentsOf({ length: 7.3 })
    expect([moments.length, sum(moments)]).toEqual([120, 7.3])
  })

  it('go there and back of one that swings, and hold the end of one that plays once', () => {
    const swing = momentsOf({ length: 1, play: 'swing' })
    expect([swing.length, sum(swing), swing[25].time, swing[30].time]).toEqual([50, 2, 1, 0.8])
    const once = momentsOf({ length: 1, play: 'once' })
    expect([once.length, once.at(-1), once.at(-2).long]).toEqual([25, { time: 1, turn: 0, long: 120 }, 4])
  })

  it('are once round a model that has none', () => {
    const round = momentsOf(null)
    expect([round.length, sum(round), round[0].turn, round.at(-1).turn]).toEqual([75, 5, 0, 355.2])
  })
})

// ---- a lamp that leans over and back, and has a camera on its head

const LAMP = {
  forge_model: 1,
  title: 'Harbour lamp',
  objects: [
    { name: 'Foot', shape: 'cylinder', radius: 0.1, height: 0.02 },
    { name: 'Head', position: [0, 0.4, 0], children: [{ name: 'Shade', shape: 'sphere', radius: 0.05 }, { name: 'Eye', camera: true, position: [0, 0.1, 0.3] }] },
  ],
  clips: {
    lean: { length: 0.4, tracks: { Head: { rotation: [[0, [0, 0, 0], 'linear'], [0.4, [0, 0, 100]]] } } },
    rest: { length: 0.2, play: 'once', tracks: { Head: { rotation: [[0, [0, 0, 0]], [0.2, [0, 0, 10]]] } } },
  },
}
const LEANS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90]
const pictures = { texture: () => null, ready: async () => {} }
// leansOf reads from a file how far the lamp leans in each of its pictures.
const leansOf = (bytes) => gifOf(bytes).pictures.map(({ screen }) => LEANS.find((lean) => screen[(lean / 10) * 4] === 250))

beforeEach(() => (taken.length = 0))
afterEach(() => vi.unstubAllGlobals())

describe('the pictures of a movement', () => {
  const size = { width: 16, height: 12 }
  async function lamp() {
    const { objects, clips } = LAMP
    const scene = sceneOf(objects, { clips })
    return [{ painter: new Painter(), builder: await built(scene), pictures }, scene]
  }

  it('are in the file in the order of the movement, though some are taken before the others for their colours', async () => {
    const told = []
    const { kind, data } = await filmed(...(await lamp()), { ...size, clip: 'lean', drawn: (picture, done, count) => void told.push([picture.width, done, count]) })
    expect(taken.map((one) => one.lean)).toEqual([0, 10, 20, 30, 50, 60, 70, 80, 40, 90])
    expect(told).toEqual(LEANS.map((_, i) => [16, i + 1, 10]))
    expect([kind, leansOf(data), gifOf(data).pictures.map((one) => one.long)]).toEqual(['gif', LEANS, LEANS.map(() => 4)])
    // All of them from one place, which has room for the lamp however far it leans.
    expect(new Set(taken.map(({ turn, far, target }) => JSON.stringify([turn, far, target]))).size).toBe(1)
  })

  it('go once round it from where the eye is, always as far away', async () => {
    const [tools, scene] = await lamp()
    await filmed(tools, scene, { ...size, from: { turn: 20, lift: 10 } })
    const turns = taken.map((one) => one.turn).sort((a, b) => a - b)
    expect([turns.length, turns[0], turns[1], turns.at(-1)]).toEqual([75, 20, 24.8, 375.2])
    expect(new Set(taken.map((one) => one.far)).size).toBe(1)
  })

  it('are taken through a camera that moves, and in the colours of a room that leave the page’s as they were', async () => {
    const [tools, scene] = await lamp()
    const { kind } = await filmed(tools, scene, { ...size, clip: 'lean', from: 'Eye', clear: true, room: { back: '#ffffff' } })
    expect(kind).toBe('png')
    expect(new Set(taken.map((one) => one.target.join())).size).toBe(10)
    expect(taken.every((one) => one.back === '#ffffff' && one.clear)).toBe(true)
    expect(tools.painter.colours.back).toBe('#112233')
  })

  it('stop when somebody says so, and there is no file', async () => {
    expect(await filmed(...(await lamp()), { ...size, clip: 'lean', drawn: (_, done) => done < 3 })).toBeNull()
    expect(taken).toHaveLength(3)
  })
})

const MINE = 'models/lamp/scene.json'
const mine = () => project({ [MINE]: `${JSON.stringify(LAMP, null, 2)}\n` })

describe('an AI', () => {
  function desk() {
    const lab = mine()
    serve(lab)
    const tools = toolsOf(deskOf({ worker }), { picture: vi.fn(), starter: null, shown: null })
    return { ...lab, call: (input) => tools.export(input, { ...lab.bridge, by: 'Claude Code' }) }
  }

  it('writes one into the model’s folder, and hears what it is and how a README shows it', async () => {
    const { call, paths, bridge } = desk()
    const small = { model: 'lamp', as: 'gif', width: 64, height: 48 }
    expect(await call(small)).toMatch(/^models\/lamp\/lamp-lean\.gif is written: \d+(\.\d+)? (B|KB), the movement lean in 10 pictures of 64 by 48, 0\.4 s, which every page, chat and mail plays\. In a README it is !\[Harbour lamp\]\(models\/lamp\/lamp-lean\.gif\)\. There is also rest: clip says which\.$/)
    const { data } = await bridge.files.read({ folder: 'models', path: 'lamp/lamp-lean.gif' })
    expect(leansOf(new Uint8Array(data))).toEqual(LEANS)
    expect(await call({ ...small, clip: 'Rest', file: 'still' })).toMatch(/^models\/lamp\/still\.gif is written: .* the movement rest in 5 pictures of 64 by 48, 1\.36 s/)
    expect(await call({ ...small, round: true, clear: true })).toMatch(/^models\/lamp\/lamp-round\.png is written: .* once round the model in 75 pictures of 64 by 48, 5 s, which every browser plays, with nothing behind the model\./)
    expect(paths()).toEqual(['models/lamp/lamp-lean.gif', 'models/lamp/lamp-round.png', MINE, 'models/lamp/still.gif'])
  })

  it('is told what cannot be, before anything is drawn', async () => {
    const { call } = desk()
    await expect(call({ as: 'gif', clip: 'jump' })).rejects.toThrow(/lean, rest|lean and rest/)
    await expect(call({ as: 'gif', width: 1600 })).rejects.toThrow('A picture that moves is at most 1000 pixels wide and high.')
    await expect(call({ as: 'gif', file: 'docs/lamp' })).rejects.toThrow('Only a .glb goes anywhere in the project')
    expect(taken).toHaveLength(0)
  })
})

describe('the dialog', () => {
  // The browser's own part of it, which jsdom does not have.
  const urls = new Map()
  const drawn = []
  beforeEach(() => {
    urls.clear()
    drawn.length = 0
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')) }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ putImageData: (picture) => drawn.push(picture) })
    URL.createObjectURL = (blob) => (urls.set(`blob:${urls.size}`, blob), `blob:${urls.size - 1}`)
    URL.revokeObjectURL = (url) => urls.delete(url)
  })
  afterEach(() => {
    document.querySelectorAll('dialog').forEach((one) => one.close())
    vi.restoreAllMocks()
  })

  async function opened({ readOnly = false } = {}) {
    const lab = mine()
    serve(lab)
    Object.assign(lab.bridge, { worker })
    const saved = []
    lab.bridge.ui = { ...lab.bridge.ui, save: async (file) => void saved.push(file) }
    const said = []
    const studio = new Studio(lab.bridge, { readOnly })
    const rests = []
    studio.stage = { painter: new Painter(), shape: 4 / 3, through: null, goal: { target: [0, 0.2, 0], turn: 34, lift: 22, far: 2, fov: 32, flat: false }, rest: (on) => rests.push(on), focus() {}, begin() {}, end() {}, see() {}, update() {}, changed() {}, world: { nodes: new Map() } } // prettier-ignore
    studio.say = (...words) => said.push(words)
    await studio.start({ id: 'shop', name: 'Shop', root: '/home/ada/shop' })
    await studio.open('models/lamp')
    const dialog = openFilming(studio)
    const key = (name) => [...dialog.querySelectorAll('footer button')].find((one) => one.textContent === name)
    const done = () => until(() => expect(dialog.querySelector('img')).toBeTruthy())
    const choose = (label, value) => dialog.querySelector(`[label="${label}"]`).dispatchEvent(new CustomEvent('change', { detail: { value } }))
    return { ...lab, studio, dialog, key, done, choose, saved, said, rests, status: () => dialog.querySelector('[role=status]').textContent }
  }

  it('begins at once with the first movement as the view stands, and plays the file before it is saved', async () => {
    const { dialog, key, done, saved, rests, status } = await opened()
    expect([dialog.hasAttribute('open'), rests, key('Download').disabled, status()]).toEqual([true, [true], true, 'Beginning'])
    await done()
    expect(taken).toHaveLength(10)
    expect(taken[0]).toMatchObject({ size: [480, 360], turn: 34, far: 2, target: [0, 0.2, 0] })
    expect(drawn).toHaveLength(10) // each is shown as it is taken
    expect([dialog.querySelector('img').src, status()]).toEqual(['blob:0', expect.stringMatching(/^\d+ KB$/)])
    key('Download').click()
    await until(() => expect(dialog.isConnected).toBe(false))
    expect(saved.map((one) => one.name)).toEqual(['lamp-lean.gif'])
    expect(leansOf(saved[0].data)).toEqual(LEANS)
    expect([rests, urls.size]).toEqual([[true, false], 0])
  })

  it('begins anew with another choice, and goes into the project as a step that can be taken back', async () => {
    const { dialog, key, done, choose, studio, said, paths } = await opened()
    choose('Behind it', 'clear') // in the middle of the first
    choose('Size', 'small')
    choose('What it shows', 'clip:rest')
    await done()
    expect(taken.slice(-5).every((one) => one.clear && one.size.join() === '320,240')).toBe(true)
    expect(urls.size).toBe(1)
    key('Into the project').click()
    await until(() => expect(dialog.isConnected).toBe(false))
    expect(said).toEqual([['lamp-rest.png is in the project', expect.stringMatching(/^models\/lamp\/lamp-rest\.png, \d+/)]])
    expect(paths()).toEqual(['models/lamp/lamp-rest.png', MINE])
    await studio.back()
    expect(paths()).toEqual([MINE])
    // It is as it was chosen last, the next time.
    const again = await opened()
    await again.done()
    expect(taken.at(-1)).toMatchObject({ clear: true, size: [320, 240] })
    again.choose('Behind it', 'view')
    again.choose('Size', 'medium')
    await again.done()
  })

  it('stops with its file half made when it is closed, and says why when none comes of it', async () => {
    const { dialog, studio } = await opened()
    await until(() => expect(taken.length).toBeGreaterThan(1))
    dialog.close()
    const count = taken.length
    await new Promise((later) => setTimeout(later, 60))
    expect(taken.length - count).toBeLessThan(2) // the one that was begun
    expect(urls.size).toBe(0)
    studio.stage.painter.shoot = () => { throw new Error('The card is full') }
    const next = openFilming(studio)
    await until(() => expect(next.querySelector('fd-empty')?.getAttribute('description')).toBe('The card is full.'))
    delete studio.stage.painter.shoot
    next.querySelector('fd-empty button').click()
    await until(() => expect(next.querySelector('img')).toBeTruthy())
  })

  it('is in the menu where there is something to be seen, and a way to draw it', async () => {
    const { studio, dialog } = await opened()
    dialog.close()
    const off = () => exportMenu(studio).filter((one) => one?.title.startsWith('Picture') && one.disabled).map((one) => one.title)
    expect(off()).toEqual([])
    studio.stage.problem = 'webgl'
    expect(off()).toEqual(['Picture of the view', 'Picture, see-through behind', 'Picture that moves'])
    studio.stage.problem = null
    studio.pick(['Foot', 'Head'])
    await command('hide').run(studio)
    expect(off()).toEqual(['Picture that moves'])
  })

  it('only downloads where nothing may be written', async () => {
    const { key, done } = await opened({ readOnly: true })
    await done()
    expect([key('Into the project').disabled, key('Download').disabled]).toEqual([true, false])
  })
})
