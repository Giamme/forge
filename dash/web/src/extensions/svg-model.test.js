// The SVG studio's small model, without its weights: what it is asked and how its answer is read, what a drawing is while
// it is still being written, who may draw when, and what the studio's page and an AI get of it.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Desk } from '../../../internal/extensions/builtin/svg/ai/desk.js'
import { toolsOf } from '../../../internal/extensions/builtin/svg/ai/tools.js'
import { Aside } from '../../../internal/extensions/builtin/svg/doc/aside.js'
import { ASKED, END, FILES, MODEL, PIECE, PIECES, ROOM, SIDE, WEIGHTS, whyNot } from '../../../internal/extensions/builtin/svg/model/about.js'
import { Door } from '../../../internal/extensions/builtin/svg/model/door.js'
import { Room } from '../../../internal/extensions/builtin/svg/model/room.js'
import { placeOf, planesOf } from '../../../internal/extensions/builtin/svg/model/see.js'
import { Spelling } from '../../../internal/extensions/builtin/svg/model/spell.js'
import { finished, half, loops, shown } from '../../../internal/extensions/builtin/svg/model/text.js'
import { pick, Writer } from '../../../internal/extensions/builtin/svg/model/writer.js'
import { ByModel } from '../../../internal/extensions/builtin/svg/view/by-model.js'
import { Model } from '../../../internal/extensions/builtin/svg/view/model.js'
import { fakeBridge } from './fake-bridge.js'
import { studioOn } from './svg-studio.js'

const here = import.meta.url
const own = (path) => fileURLToPath(new URL(`../../../internal/extensions/builtin/svg/${path}`, here))

describe('the model', () => {
  const card = { gpu: true, name: 'A card', software: false, half: true }

  it('runs only where the window has a graphics card that counts in half numbers', () => {
    vi.stubGlobal('Float16Array', Float32Array)
    expect(whyNot(card)).toBeNull()
    expect(whyNot({ gpu: false, reason: 'This browser has no WebGPU.' })).toBe('This browser has no WebGPU.')
    expect(whyNot({ ...card, software: true })).toContain('without a graphics card')
    expect(whyNot({ ...card, half: false })).toContain('which A card does not do')
    vi.stubGlobal('Float16Array', undefined)
    expect(whyNot(card)).toContain('too old')
    vi.unstubAllGlobals()
  })

  it('is in the manifest with every file that it is made of, and with the runtime that ships here', () => {
    const { models } = JSON.parse(readFileSync(own('forge-extension.json'), 'utf8'))
    const { files } = models.find((one) => one.id === MODEL)
    const paths = files.map((file) => file.path)
    for (const path of Object.values(FILES)) expect(paths).toContain(path)
    for (const part of ['see', 'know', 'write']) expect(paths).toContain(FILES[part] + WEIGHTS)
    // The app takes a file only with this hash: a row of zeros, say, is that of none.
    for (const { path, sha256 } of files) expect(new Set(sha256).size, path).toBeGreaterThan(8)
    // The wasm is of the version whose script is in vendor/.
    const script = readFileSync(own('vendor/ort.webgpu.bundle.min.mjs'))
    expect(createHash('sha256').update(script).digest('hex')).toBe('c90275ffcd0e74e8929f527840ce9339399bfd45f11a74887e4b81a893907b70')
    const [, version] = /ONNX Runtime Web v([\d.]+)/.exec(script.toString('utf8'))
    expect(files.find((file) => file.path === FILES.engine).url).toContain(`onnxruntime-web@${version}/`)
  })

  it('sees a picture whole, in the middle of a square', () => {
    expect(placeOf({ width: 400, height: 200 })).toEqual({ x: 0, y: SIDE / 4, width: SIDE, height: SIDE / 2 })
    expect(placeOf({ width: 3, height: 4 })).toEqual({ x: SIDE / 8, y: 0, width: (SIDE * 3) / 4, height: SIDE })
    expect(placeOf({ width: 5000, height: 1 })).toMatchObject({ width: SIDE, height: 1 })
    // All reds, then all greens, then all blues, from -1 to 1.
    expect([...planesOf(Uint8ClampedArray.of(255, 0, 51, 255, 0, 255, 102, 255), Float32Array)].map((n) => Math.round(n * 10) / 10)).toEqual([1, -1, -1, 1, -0.6, -0.2])
  })

  it('spells its tokens as text, also a letter that two of them share', () => {
    // é is the bytes C3 A9, which its vocabulary writes as Ã and ©; a space is Ġ.
    const spelling = new Spelling({ model: { vocab: { '<text>Caf': 5, Ã: 6, '©Ġnoir': 7 } }, added_tokens: [{ id: 8, content: '<end>', special: true }, { id: 9, content: '</text>', special: false }] })
    const read = spelling.reader()
    expect([5, 6, 7, 8, 9].map(read)).toEqual(['<text>Caf', '', 'é noir', '', '</text>'])
  })
})

describe('the next token', () => {
  it('is the likeliest, or with some freedom one that is not far behind it', () => {
    const scores = Float32Array.of(1, 4, 3.9, -9)
    expect(pick(scores)).toBe(1)
    expect(pick(scores, 0.5, () => 0.01)).toBe(1)
    expect(pick(scores, 0.5, () => 0.99)).toBe(2)
    // One that is far behind never comes, whatever chance says.
    expect(pick(Float32Array.of(5, 1), 0.5, () => 1 - 1e-9)).toBe(0)
    expect(() => pick(Float32Array.of(NaN, 1))).toThrow('does not work the model out right')
  })
})

describe('the model at work', () => {
  const [WIDE, SEEN] = [2, 7]
  let out // what the parts of the model gave
  let reads // what the part that writes was given

  class Tensor {
    constructor(type, data, dims) {
      Object.assign(this, { type, data, dims, gone: false })
    }
    async getData() {
      if (this.gone) throw new Error('it was let go of')
      return this.data
    }
    dispose() {
      this.gone = true
    }
  }
  const given = (...of) => (out.push(new Tensor(...of)), out.at(-1))

  // It says these tokens, one after the other.
  function parts(says) {
    const past = ['past_key_values.0.key', 'past_key_values.0.value']
    return {
      see: { inputMetadata: [{ name: 'pixel_values', type: 'float32' }], run: vi.fn(async () => ({ image_features: given('float32', new Float32Array(PIECES * WIDE).fill(SEEN), [PIECES, WIDE]) })) },
      know: { run: async ({ input_ids: { data } }) => ({ inputs_embeds: given('float32', Float32Array.from([...data].flatMap((id) => [Number(id), 0])), [1, data.length, WIDE]) }) },
      write: {
        inputNames: ['inputs_embeds', 'attention_mask', ...past],
        inputMetadata: [{ name: 'inputs_embeds', type: 'float32', shape: ['batch', 'more', WIDE] }, ...past.map((name) => ({ name, type: 'float32', shape: ['batch', 3, 'before', 4] }))],
        run: async (feeds, names) => {
          const { data, dims, gone } = feeds.inputs_embeds
          const before = feeds[past[0]].dims[2]
          if (gone || feeds[past[0]].gone) throw new Error('it was let go of')
          reads.push({ tokens: [...data].filter((_, i) => i % WIDE === 0), before, mask: feeds.attention_mask.dims[1], asked: names.includes('logits') })
          const whole = before + dims[1]
          const next = says[whole - ASKED.length] ?? END
          return Object.fromEntries(names.map((name) => [name, name === 'logits' ? given('float32', Float32Array.from({ length: 12 }, (_, i) => (i === next ? 5 : 0)), [1, 1, 12]) : given('float32', new Float32Array(0), [1, 3, whole, 4])]))
        },
      },
    }
  }
  beforeEach(() => {
    out = []
    reads = []
  })

  it('reads what it is asked in pieces, then its own tokens one by one, and lets go of what it has read', async () => {
    const writer = new Writer({ Tensor }, parts([5, 6, 7]))
    const tokens = []
    for await (const token of writer.write(new Float32Array(0))) tokens.push(token)
    expect(tokens).toEqual([5, 6, 7])
    const asked = reads.slice(0, -3)
    expect(asked.flatMap((one) => one.tokens)).toEqual(ASKED.map((id) => (id === PIECE ? SEEN : id)))
    // How likely each word is costs a number for every word it knows: that is asked for only at the end.
    expect(asked.map((one) => one.asked)).toEqual([...asked.slice(1).map(() => false), true])
    expect(asked.at(-1).tokens).toHaveLength(1)
    expect(Math.max(...asked.map((one) => one.tokens.length))).toBeLessThanOrEqual(256)
    expect(reads.slice(-3).map(({ tokens: [token], before }) => [token, before - ASKED.length])).toEqual([[5, 0], [6, 1], [7, 2]])
    for (const { tokens: read, before, mask } of reads) expect(mask).toBe(before + read.length)
    expect(out.filter((one) => !one.gone)).toEqual([])
  })

  it('stops where nobody wants more, and when its mind is full', async () => {
    const writer = new Writer({ Tensor }, parts([5, 6, 7]))
    for await (const token of writer.write(new Float32Array(0))) if (token === 6) break
    expect(out.filter((one) => !one.gone)).toEqual([])
    const ever = new Writer({ Tensor }, parts({ length: ROOM }))
    ever.parts.write.run = vi.fn(async (_, names) => Object.fromEntries(names.map((name) => [name, name === 'logits' ? new Tensor('float32', Float32Array.of(0, 0, 9), [1, 1, 3]) : new Tensor('float32', new Float32Array(0), [1])])))
    let n = 0
    for await (const token of ever.write(new Float32Array(0))) n += token / 2
    expect(n).toBe(ROOM - ASKED.length)
  })

  it('says so when the picture came to it in another number of pieces', async () => {
    const all = parts([5])
    all.see.run = async () => ({ image_features: given('float32', new Float32Array(9 * WIDE), [9, WIDE]) })
    const tokens = new Writer({ Tensor }, all).write(new Float32Array(0))
    await expect(tokens.next()).rejects.toThrow(`The model sees the picture in 9 pieces, not in ${PIECES}`)
    expect(out.filter((one) => !one.gone)).toEqual([])
  })
})

const CUP = '<svg viewBox="0 0 2048 2048" xmlns="http://www.w3.org/2000/svg"><g id="cup"><path fill="#c33" d="M512 700h1024v600h-1024z"/><path fill="#c33" d="M512 700h1024v600h-1024z"/><path fill="#fff" d="M600 800h200v90h-200z"/></g></svg>'
const PICTURE = { width: 400, height: 200 }

describe('a drawing that is being written', () => {
  it('shows up to its last whole element, with all closed that is open, and the line it is at', () => {
    expect(shown('Here it')).toBeNull()
    expect(shown('<svg viewBox="0 0 9 9"')).toBeNull()
    const text = CUP.slice(0, CUP.indexOf('h200v90'))
    expect(shown(text)).toBe(`${CUP.slice(0, CUP.indexOf('<path fill="#fff"'))}</g></svg>`)
    // Its last number may not be whole yet.
    expect(shown(text, 'blue')).toMatch(/<path d="M600 " fill="none" stroke="blue" stroke-width="1.5" vector-effect="non-scaling-stroke"\/><\/g><\/svg>$/)
    expect(shown(`${CUP}<svg>`)).toBe(CUP)
    expect(shown('<svg><!-- a <b> --><text x="1">a > b</text>')).toBe('<svg><!-- a <b> --><text x="1">a > b</text></svg>')
  })

  it('lies over the picture, of which the model saw a square', () => {
    expect(half('<sv', PICTURE)).toBeNull()
    expect(half(CUP.slice(0, 200), PICTURE)).toMatch(/viewBox="0 512 2048 1024"/)
  })

  it('is kept in the picture’s size, with an element a line and the names of its layers', () => {
    expect(finished(CUP, PICTURE)).toBe('<svg viewBox="0 0 400 200" xmlns="http://www.w3.org/2000/svg">\n  <g id="cup">\n    <path fill="#c33" d="M100 36.7h200v117.2H100z"/>\n    <path fill="#fff" d="M117.2 56.3h39.1v17.5h-39.1z"/>\n  </g>\n</svg>')
    expect(finished('<svg viewBox="0 0 2048 2048"><g id="cup">', PICTURE)).toBeNull()
    expect(finished('I cannot', PICTURE)).toBeNull()
  })

  it('is what the model really says, of a picture of a house', () => {
    // Its words for a picture of 640 by 480, as its own files gave them (2026-12-23, on a processor), a window left out.
    const said = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <g id="background">
    <path fill="#e6f1fc" d="M0 128H1024V896H0Z"/>
  </g>
  <g id="sun">
    <circle cx="840" cy="282" r="88" fill="#fac333"/>
  </g>
  <g id="roof">
    <path fill="#c14b38" d="M239 474 482 273 722 474Z"/>
  </g>
  <g id="windows">
    <path fill="#79b3d8" stroke="#f0e4c6" d="M328 529H402V601H328Z" stroke-width="1"/>
  </g>
</svg>`
    expect(finished(said, { width: 640, height: 480 })).toBe(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
  <g id="background">
    <path fill="#e6f1fc" d="M0 0h640v480H0z"/>
  </g>
  <g id="sun">
    <circle cx="525" cy="96.3" r="55" fill="#fac333"/>
  </g>
  <g id="roof">
    <path fill="#c14b38" d="M149.4 216.3 301.3 90.6l150 125.7z"/>
  </g>
  <g id="windows">
    <path fill="#79b3d8" stroke="#f0e4c6" d="M205 250.6h46.3v45H205z" stroke-width=".6"/>
  </g>
</svg>`)
  })

  it('goes round in circles when it says the same again and again', () => {
    const line = (i) => `<path fill="#c33" d="M${i} ${i * 2}h${(i * 37) % 90}v${(i * 71) % 60}z"/>`
    const many = Array.from({ length: 200 }, (_, i) => line(i)).join('')
    expect(loops(many)).toBe(false)
    expect(loops(`${many}${line(3).repeat(3)}<path`)).toBe(true)
    expect(loops(`${many}<path d="M0 0${'l1 0l0 1'.repeat(200)}`)).toBe(true)
    // A row of the same small steps, as a dashed line has it, is no circle yet.
    expect(loops(`${many}<path d="M0 0${'l1 0l0 1'.repeat(40)}`)).toBe(false)
  })
})

// ---- where it works

// A model that writes this text, a word at a time; `hold` has it wait before each.
const says = (text, { hold = async () => {} } = {}) => {
  const words = text.match(/<?[^<]{1,12}/g)
  const close = vi.fn(async () => {})
  const asked = []
  async function* write(_, how) {
    asked.push(how)
    for (let i = 0; i < words.length; i++) {
      await hold(i)
      yield i
    }
  }
  return { open: vi.fn(async (_, on) => (on(0.5), { writer: { write, Numbers: Float32Array }, spelling: { reader: () => (i) => words[i] }, close })), close, asked, words }
}
const device = { gpu: true, name: 'A card', software: false, half: true }
const file = { id: MODEL, title: 'Unlimited-SVG', license: 'MIT', home: 'https://example.invalid', hosts: ['example.invalid'], size: 2_500_000_000, have: 0, rate: 0, state: 'ready' }

function app(files = {}, { model = file } = {}) {
  const lab = fakeBridge(files)
  const jobs = { start: vi.fn(async () => ({ id: 'j1' })), progress: vi.fn(async () => {}), end: vi.fn(async () => {}) }
  const models = { device: async () => device, list: async () => ({ models: [model] }), get: vi.fn(async () => {}), pause: vi.fn(async () => {}) }
  return { ...lab, jobs, models, bridge: { ...lab.bridge, jobs, models } }
}

describe('the room where the model works', () => {
  beforeEach(() => vi.stubGlobal('Float16Array', Float32Array))
  afterEach(() => vi.unstubAllGlobals())
  const roomOf = (model, { bridge } = app(), tell) => new Room(bridge, { open: model.open, look: () => null, tell })

  it('reads the model once, draws one picture after the other, and says what it is at', async () => {
    const model = says(CUP)
    const { bridge, jobs } = app()
    const told = []
    const room = roomOf(model, { bridge }, (now) => told.push(now && `${now.stage} ${now.name}`))
    const [one, two] = await Promise.all([room.draw(PICTURE, { id: 'a', name: 'cup' }), room.draw(PICTURE, { id: 'b', name: 'mug', freedom: 0.5 })])
    expect(one).toMatchObject({ text: finished(CUP, PICTURE), tokens: model.words.length, why: null })
    expect(two.text).toBe(one.text)
    expect(model.open).toHaveBeenCalledTimes(1)
    expect(model.asked).toEqual([{ freedom: 0 }, { freedom: 0.5 }])
    expect(told.filter((said, i) => said !== told[i - 1])).toEqual(['reads cup', 'looks cup', 'draws cup', null, 'looks mug', 'draws mug', null])
    // In the status bar too, one at a time.
    expect(jobs.start.mock.calls.map(([{ title }]) => title)).toEqual(['Drawing cup', 'Drawing mug'])
    expect(jobs.end).toHaveBeenCalledTimes(2)
  })

  it('stops when it is told to, and then what is there is the drawing', async () => {
    const stop = new AbortController()
    const { bridge, emit } = app()
    const model = says(CUP, { hold: async (i) => i === 12 && stop.abort() })
    const room = roomOf(model, { bridge })
    const made = await room.draw(PICTURE, { signal: stop.signal })
    expect(made).toMatchObject({ why: 'stopped', tokens: 13 })
    expect(made.text).toMatch(/<g id="cup">\n {4}<path fill="#c33"[^>]*>\n {2}<\/g>/)
    // Before it drew anything there is no drawing, and that is no fault.
    expect(await room.draw(PICTURE, { signal: stop.signal })).toMatchObject({ text: null, tokens: 0, why: 'stopped' })
    // The key in the status bar stops it as well.
    const other = roomOf(says(CUP, { hold: async (i) => i === 12 && (await emit('jobs.stop', { id: 'j1' })) }), { bridge })
    expect(await other.draw(PICTURE)).toMatchObject({ why: 'stopped', tokens: 13 })
  })

  it('ends when its time is over or it goes round in circles', async () => {
    const slow = roomOf(says(CUP, { hold: async (i) => i === 12 && (await new Promise((then) => setTimeout(then, 60))) }))
    expect(await slow.draw(PICTURE, { until: performance.now() + 40 })).toMatchObject({ why: 'late', tokens: 13 })
    const model = says(CUP)
    expect(await roomOf(model).draw(PICTURE, { until: performance.now() - 1 })).toMatchObject({ why: 'late', text: null })
    expect(model.open).not.toHaveBeenCalled()
    const lost = roomOf(says(CUP.replace('</g></svg>', '<path fill="#fff" d="M600 800h200v90h-200z"/>'.repeat(90))))
    const made = await lost.draw(PICTURE)
    expect(made.why).toBe('loops')
    expect(made.text.match(/<path/g)).toHaveLength(2)
  })

  it('begins anew after a fault, and gives the card back once nobody wanted anything for a while', async () => {
    vi.useFakeTimers()
    const model = says('I cannot draw this')
    const room = roomOf(model)
    await expect(room.draw(PICTURE)).rejects.toThrow('The model drew nothing of this picture')
    expect(model.close).toHaveBeenCalledTimes(1)
    Object.assign(model, says(CUP))
    room.open = model.open
    await room.draw(PICTURE)
    await vi.advanceTimersByTimeAsync(4 * 60_000)
    expect(model.close).not.toHaveBeenCalled()
    await room.draw(PICTURE)
    await vi.advanceTimersByTimeAsync(4 * 60_000)
    expect(model.close).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2 * 60_000)
    expect(model.close).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('goes on unseen where the status bar has another job already', async () => {
    const lab = app()
    lab.jobs.start.mockRejectedValue(new Error('busy'))
    expect((await roomOf(says(CUP), lab).draw(PICTURE)).why).toBeNull()
    expect(lab.jobs.progress).not.toHaveBeenCalled()
  })
})

// ---- what the studio's page has of it

// A window of the app has two pages of the studio: the one that a person sees, and the one that runs unseen. What one says
// for this window alone, the other hears.
function windowOf(model, { files = {}, file: state = file } = {}) {
  const lab = app(files, { model: state })
  const pages = []
  const page = () => {
    const heard = new Map()
    const me = { heard }
    pages.push(me)
    const send = async ({ topic, data, here: near }) => {
      if (!near) throw new Error('A picture is for this window alone')
      for (const other of pages) if (other !== me) await other.heard.get('bus.message')?.({ topic, data })
    }
    return { ...lab.bridge, bus: { send }, on: (event, listener) => (heard.set(event, listener), () => heard.delete(event)), say: (event, data) => heard.get(event)?.(data) }
  }
  const unseen = page()
  const room = new Room(unseen, { open: model.open, look: () => null, tell: (now) => door.say('model.now', now) })
  const door = new Door(unseen, room, async () => ({ ...PICTURE, bitmap: { close: vi.fn() } }))
  return { ...lab, unseen, room, door, page }
}

describe('the small model on the studio’s page', () => {
  let studio
  let lab
  const start = async (model, how) => {
    lab = windowOf(model, how)
    const bridge = lab.page()
    studio = studioOn({ ...bridge, ui: { toast: vi.fn(async () => {}), openUrl: vi.fn(async () => {}) } })
    studio.model = new Model(studio)
    bridge.on('bus.message', ({ topic, data }) => studio.model.heard(topic, data))
    await studio.start({ id: 'shop', name: 'Shop', root: '/home/ada/shop' })
    await studio.model.load()
  }
  const PHOTO = { name: 'cup.png', path: 'art/cup.png', blob: 'the picture', size: 9, ...PICTURE }
  const pageOf = (picture = PHOTO) => ({ studio, picture, name: 'cup', where: { folder: 'art' }, finish: vi.fn() })
  beforeEach(() => vi.stubGlobal('Float16Array', Float32Array))
  afterEach(() => vi.unstubAllGlobals())

  it('says how it stands, from the first byte to the drawing', async () => {
    await start(says(CUP))
    const { model } = studio
    expect(model.stands).toMatchObject({ state: 'Ready', lamp: 'green' })
    const now = (state, more) => (model.took([{ ...file, state, ...more }]), model.stands)
    expect(now('missing')).toMatchObject({ state: '2.5 GB to get', lamp: 'off' })
    expect(now('getting', { have: 625_000_000 })).toMatchObject({ state: 'On its way, 25 %', busy: 0.25, lamp: 'amber' })
    expect(now('paused', { have: 625_000_000 })).toMatchObject({ state: 'Paused at 25 %', lamp: 'off' })
    expect(now('failed', { problem: 'It is another file.' })).toMatchObject({ lamp: 'red' })
    model.why = 'This window draws without a graphics card, and the model needs one.'
    expect(model.stands.state).toBe('Not in this window')
    expect(model.ready).toBe(false)
  })

  it('draws the picture, shows it as it grows, and keeps what it drew among the results', async () => {
    let grown = null
    const model = says(CUP, { hold: async (i) => i === 14 && (await new Promise((then) => setTimeout(then, 400))) })
    await start(model)
    const page = pageOf()
    const drawer = new ByModel(page)
    drawer.freedom = 0.4
    studio.draw = () => (grown ??= drawer.live)
    expect(drawer.can).toBe(true)
    const work = drawer.draw()
    expect(drawer.can).toBe(false)
    await work
    expect(grown).toMatch(/viewBox="0 512 2048 1024"/)
    expect(studio.takes.list).toHaveLength(1)
    expect(studio.takes.list[0]).toMatchObject({ title: 'cup', engine: 'model', from: 'art/cup.png', folder: 'art', settings: { freedom: 0.4 }, tokens: model.words.length, text: finished(CUP, PICTURE) })
    expect(drawer.result).toMatchObject({ take: studio.takes.list[0].id })
    expect(page.finish).toHaveBeenCalled()
    expect(drawer.can).toBe(true)
  })

  it('stops at a press, says what went wrong, and lets another page of the window see what it is at', async () => {
    await start(says(CUP, { hold: async (i) => i === 13 && studio.model.stop() }))
    const drawer = new ByModel(pageOf())
    await drawer.draw()
    expect(studio.takes.list[0].why).toBe('stopped')
    await start(says('I cannot'))
    const other = new ByModel(pageOf())
    await other.draw()
    expect(other.wrong).toContain('The model drew nothing of this picture')
    expect(studio.takes.list).toEqual([])
    lab.room.now = { id: 'theirs', name: 'boat', stage: 'draws', text: '', tokens: 3 }
    await studio.model.load()
    await vi.waitFor(() => expect(other.other?.name).toBe('boat'))
    expect(studio.model.stands).toMatchObject({ state: 'Draws boat', lamp: 'amber' })
  })

  it('keeps a drawing for its project while the window shows another', async () => {
    await start(says(CUP))
    lab.unseen.project.get = vi.fn(async () => ({ id: 'other' }))
    const draws = studio.model.draw({ id: 'x', picture: 'the picture', take: { title: 'cup' }, freedom: 0 })
    await vi.waitFor(() => expect(lab.door.waits).toHaveLength(1))
    expect((await lab.bridge.store.get({ key: 'takes', scope: 'project' })).found).toBe(false)
    lab.unseen.project.get = vi.fn(async () => ({ id: 'shop' }))
    await lab.unseen.say('project.changed')
    expect(await draws).toMatchObject({ title: 'cup', engine: 'model' })
  })
})

// ---- what an AI has of it

vi.mock('../../../internal/extensions/builtin/svg/view/pixels.js', async (whole) => ({ ...(await whole()), read: async (entry) => ({ name: 'cup.png', path: entry.path, size: 9, width: 400, height: 200, blob: 'the picture' }), forget: () => {} }))

describe('an AI has the small model draw', () => {
  const setup = (model, state = file) => {
    const lab = app({ 'art/cup.png': new Uint8Array(9), 'art/logo.svg': CUP }, { model: state })
    const room = new Room(lab.bridge, { open: model.open, look: () => null })
    const tools = toolsOf(new Desk(new Aside(null)), { picture: async () => 'a picture', tracing: null, room })
    return { ...lab, room, call: (name, input) => tools[name]({ look: false, ...input }, { ...lab.bridge, by: 'Codex' }) }
  }
  beforeEach(() => vi.stubGlobal('Float16Array', Float32Array))
  afterEach(() => vi.unstubAllGlobals())

  it('a picture of the project: a file, or a result that waits', async () => {
    const model = says(CUP)
    const { call, text, bridge } = setup(model)
    const told = await call('trace', { picture: 'art/cup.png', by: 'model', freedom: 50, name: 'mug', folder: 'art' })
    expect(told).toContain(`Drawn by the small model from art/cup.png, 400 × 200: 2 shapes in 2 colours, ${model.words.length} tokens in 0 s.\nIts layers: #cup.\nNow in the project: art/mug.svg`)
    expect(text('art/mug.svg')).toBe(`${finished(CUP, PICTURE)}\n`)
    expect(model.asked).toEqual([{ freedom: 0.5 }])
    await call('trace', { picture: 'cup.png', by: 'model', as: 'results' })
    const { value } = await bridge.store.get({ key: 'takes', scope: 'project' })
    expect(value[0]).toMatchObject({ title: 'cup', engine: 'model', by: 'Codex', from: 'art/cup.png', settings: { freedom: 0 }, tokens: model.words.length })
    expect(await call('results')).toContain('"cup": drawn by the small model from art/cup.png')
  })

  it('while others work in the project', async () => {
    let go
    const { call } = setup(says(CUP, { hold: (i) => (i === 3 ? new Promise((then) => (go = then)) : undefined) }))
    const draws = call('trace', { picture: 'cup.png', by: 'model', folder: 'art' })
    await vi.waitFor(() => expect(go).toBeTruthy())
    expect(await call('read', { drawing: 'logo' })).toContain('art/logo.svg')
    go()
    expect(await draws).toContain('Now in the project: art/cup.svg')
  })

  it('and hears why it cannot, before it waits for anything', async () => {
    const model = says(CUP)
    await expect(setup(model, { ...file, state: 'missing' }).call('trace', { picture: 'cup.png', by: 'model' })).rejects.toThrow('The small model is not on this computer: the user gets it in SVG Studio, under Drawn by. by tracer draws the picture at once.')
    await expect(setup(model, { ...file, state: 'getting' }).call('trace', { picture: 'cup.png', by: 'model' })).rejects.toThrow('still on its way')
    await expect(setup(model).call('trace', { picture: 'cup.png', by: 'model', match: true, folder: 'art' })).rejects.toThrow('There is no set in art to match')
    expect(model.open).not.toHaveBeenCalled()
  })
})
