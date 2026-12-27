// The SVG studio's small model, without its weights: what it is asked and how its answer is read, what a drawing is while
// it is still being written, who may draw when, and what the studio's page and an AI get of it.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Desk } from '../../../internal/extensions/builtin/svg/ai/desk.js'
import { toolsOf } from '../../../internal/extensions/builtin/svg/ai/tools.js'
import { takeSay } from '../../../internal/extensions/builtin/svg/ai/words.js'
import { Aside } from '../../../internal/extensions/builtin/svg/doc/aside.js'
import { ASKED, END, FILES, MODEL, PIECE, PIECES, ROOM, SIDE, WEIGHTS, whyNot } from '../../../internal/extensions/builtin/svg/model/about.js'
import { Door } from '../../../internal/extensions/builtin/svg/model/door.js'
import { OWN } from '../../../internal/extensions/builtin/svg/model/notes.js'
import { open } from '../../../internal/extensions/builtin/svg/model/open.js'
import { Room } from '../../../internal/extensions/builtin/svg/model/room.js'
import { placeOf, planesOf } from '../../../internal/extensions/builtin/svg/model/see.js'
import { Spelling } from '../../../internal/extensions/builtin/svg/model/spell.js'
import { finished, half, loops, shown } from '../../../internal/extensions/builtin/svg/model/text.js'
import { look, pick, Writer } from '../../../internal/extensions/builtin/svg/model/writer.js'
import { inWords, Told } from '../../../internal/extensions/builtin/svg/model/wrong.js'
import { ByModel } from '../../../internal/extensions/builtin/svg/view/by-model.js'
import { Model } from '../../../internal/extensions/builtin/svg/view/model.js'
import { render } from '../../../internal/extensions/kit/html.js'
import { Sweep } from '../../../internal/extensions/kit/memory.js'
import { fakeBridge } from './fake-bridge.js'
import { FakeGpu, list, settled } from './fake-gpu.js'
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
    expect(version, 'model/engine.js names functions by their number: find them anew, as it says there').toBe('1.31.1')
  })

  it('sees a picture whole, in the middle of a square', () => {
    expect(placeOf({ width: 400, height: 200 })).toEqual({ x: 0, y: SIDE / 4, width: SIDE, height: SIDE / 2 })
    expect(placeOf({ width: 3, height: 4 })).toEqual({ x: SIDE / 8, y: 0, width: (SIDE * 3) / 4, height: SIDE })
    expect(placeOf({ width: 5000, height: 1 })).toMatchObject({ width: SIDE, height: 1 })
    // All reds, then all greens, then all blues, from -1 to 1.
    expect([...planesOf(Uint8ClampedArray.of(255, 0, 51, 255, 0, 255, 102, 255))].map((n) => Math.round(n * 10) / 10)).toEqual([1, -1, -1, 1, -0.6, -0.2])
  })

  it('spells its tokens as text, also a letter that two of them share', () => {
    // é is the bytes C3 A9, which its vocabulary writes as Ã and ©; a space is Ġ.
    const spelling = new Spelling({ model: { vocab: { '<text>Caf': 5, Ã: 6, '©Ġnoir': 7 } }, added_tokens: [{ id: 8, content: '<end>', special: true }, { id: 9, content: '</text>', special: false }] })
    const read = spelling.reader()
    expect([5, 6, 7, 8, 9].map(read)).toEqual(['<text>Caf', '', 'é noir', '', '</text>'])
  })
})

// ONNX Runtime, as far as the studio uses it. `create` makes a session, as each test wants it.
const runtime = vi.hoisted(() => {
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
  return { env: { wasm: {}, webgpu: {} }, Tensor, create: null }
})
vi.mock('../../../internal/extensions/builtin/svg/vendor/ort.webgpu.bundle.min.mjs', () => ({ ...runtime, InferenceSession: { create: (...what) => runtime.create(...what) } }))
// What sees is made exact as its file is read (svg-graph.test.js): a file of that name stands in for it here.
vi.mock('../../../internal/extensions/builtin/svg/model/graph.js', () => ({ exact: (file) => new TextEncoder().encode(`exact ${new TextDecoder().decode(file)}`) }))
const { Tensor } = runtime

// partsOf is a model that says these tokens, one after the other. It keeps what its parts gave (out), and what the one that
// writes was given (reads).
const [WIDE, SEEN] = [2, 7]
function partsOf(says) {
  const [out, reads] = [[], []]
  const given = (...of) => (out.push(new Tensor(...of)), out.at(-1))
  const past = ['past_key_values.0.key', 'past_key_values.0.value']
  return {
    out,
    reads,
    see: { run: async () => ({ image_features: given('float32', new Float32Array(PIECES * WIDE).fill(SEEN), [PIECES, WIDE]) }) },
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

describe('the model, on its way from the disk to the card', () => {
  const files = [...Object.values(FILES), ...['see', 'know', 'write'].map((part) => FILES[part] + WEIGHTS)]
  // Each file is its own name, but for the vocabulary.
  const bytesOf = (path) => new TextEncoder().encode(path === FILES.spell ? '{"model":{"vocab":{"<svg":0}}}' : path)
  const textOf = (bytes) => new TextDecoder().decode(bytes)
  const size = files.reduce((all, path) => all + bytesOf(path).length, 0)
  const bridge = { models: { device: async () => ({ gpu: true, name: 'A card', software: false, half: true }), open: async () => ({ size, files, file: (path) => `https://example.invalid/${path}` }) } }
  // An answer as WebKit gives it, which draws forge's own window on a Mac: its body comes in parts, by a reader alone.
  const answer = (address) => {
    const all = bytesOf(address.replace('https://example.invalid/', ''))
    const parts = [all.slice(0, 5), all.slice(5)]
    const read = async () => (parts.length ? { done: false, value: parts.shift() } : { done: true })
    return { ok: true, headers: new Headers({ 'content-length': String(all.length) }), body: { getReader: () => ({ read, cancel: async () => {} }) } }
  }
  let cards // that ONNX Runtime asked for: each a stand-in for the browser's, with the parts of the model that are `on` it
  let notes // what came onto a card, and what the one that sees looked at
  let model
  const pictureOf = (shade) => new Float32Array(12).fill(shade)
  const tokensOf = async (written) => {
    const tokens = []
    for await (const token of written) tokens.push(token)
    return tokens
  }
  beforeEach(() => {
    ;[cards, notes, model] = [[], [], partsOf([5, 6])]
    const { see } = model
    model.see = { run: async (feeds) => (notes.push(`looks at ${feeds.pixel_values.data[0]}`), see.run()) }
    Object.assign(runtime.env, { wasm: {}, webgpu: {} })
    runtime.create = async (graph, { externalData: [weights], ...how }) => {
      const [, isExact, path] = /^(exact )?(.*)$/.exec(textOf(graph))
      const part = Object.keys(FILES).find((one) => FILES[one] === path)
      expect(!!isExact).toBe(part === 'see')
      expect([weights.path, textOf(weights.data)]).toEqual([`${FILES[part].split('/').at(-1)}${WEIGHTS}`, FILES[part] + WEIGHTS])
      if (!cards.at(-1)?.on.size) cards.push((runtime.env.webgpu.device = Object.assign(new FakeGpu(), { on: new Set() })))
      const card = cards.at(-1)
      const { on } = card
      on.add(part)
      notes.push(`has ${[...on].join(' and ')}`)
      const session = { ...model[part], how, bytes: [graph, weights.data], release: async () => (card.gone ? new Promise(() => {}) : on.delete(part)) }
      return (model.sessions = { ...model.sessions, [part]: session })[part]
    }
    vi.stubGlobal('Float16Array', Float32Array)
    vi.stubGlobal('GPUOutOfMemoryError', class extends Error {})
    vi.stubGlobal('fetch', vi.fn(async (address) => answer(address)))
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('is read whole with what every browser has, says how far it is, and has its parts take turns on the card', async () => {
    const told = []
    const at = (stage, share) => told.push(stage === 'reads' ? share : stage)
    vi.spyOn(Sweep.prototype, 'over').mockImplementation(async () => (await settled(), void notes.push('is empty')))
    const { spelling, write, close } = await open(bridge, at)
    expect(spelling.words).toEqual(['<svg'])
    expect(textOf(runtime.env.wasm.wasmBinary)).toBe(FILES.engine)
    expect(await tokensOf(write(pictureOf(1), { at }))).toEqual([5, 6])
    expect(notes).toEqual(['has see', 'looks at 1', 'is empty', 'has know', 'has know and write'])
    expect(told.filter((one, i) => typeof one === 'string' && one !== told[i - 1])).toEqual(['looks', 'looks'])
    const shares = told.filter((one) => typeof one === 'number')
    expect(shares).toEqual([...shares].sort((a, b) => a - b))
    expect(shares.at(-1)).toBe(1)
    // The first has its card to itself, and nothing of it is left there. Nor are gigabytes of files left on the page.
    expect(cards.map(({ on, gone }) => [on.size, !!gone])).toEqual([[0, true], [2, false]])
    for (const { bytes } of Object.values(model.sessions)) expect(bytes.map(({ length }) => length)).toEqual([0, 0])
    // Nor does the first lie on the card twice as large as in its file, which is what the runtime makes of it by itself.
    expect(model.sessions.see.how).toMatchObject({ graphOptimizationLevel: 'layout', extra: { optimization: { constant_folding_max_output_size_in_bytes: '1000000' } } })
    await close()
    expect([cards[1].on.size, cards[1].gone, model.out.filter(({ gone }) => !gone)]).toEqual([0, true, []])
  })

  it('draws the same picture once more without looking at it again, and looks at another', async () => {
    const { write } = await open(bridge)
    await tokensOf(write(pictureOf(1)))
    notes.length = 0
    expect(await tokensOf(write(pictureOf(1), { freedom: 0.4 }))).toEqual([5, 6])
    expect(await tokensOf(write(pictureOf(1), { said: [5] }))).toEqual([6])
    expect(notes).toEqual([])
    const shares = []
    await tokensOf(write(pictureOf(2), { at: (_, share) => share && shares.push(share) }))
    expect(notes).toEqual(['has see', 'looks at 2', 'has know', 'has know and write'])
    expect([shares[0] < 0.6, shares.at(-1)]).toEqual([true, 1])
  })

  // On a small card a look takes half a minute, and the library asks for all of it at once.
  it('leaves off looking once nobody wants the drawing, and keeps nothing of what it saw', async () => {
    const { see } = model
    model.see = {
      run: async (feeds) => {
        const card = cards.at(-1)
        for (let i = 0; i < 100; i++) list(card, Array(16).fill(card.program('look', 20)))
        await card.queue.onSubmittedWorkDone()
        return see.run(feeds)
      },
    }
    const { write } = await open(bridge)
    const stop = new AbortController()
    const at = () => stop.signal.throwIfAborted()
    const drawing = tokensOf(write(pictureOf(1), { at, signal: stop.signal })).catch((error) => error)
    await vi.waitFor(() => expect(cards[0]?.portions.length).toBeGreaterThan(0))
    await cards[0].work(5)
    stop.abort(new Error('Nobody wants it.'))
    await cards[0].work(Infinity)
    expect((await drawing).message).toBe('Nobody wants it.')
    expect(cards[0].portions.flat().length).toBeLessThan(20)
    expect([cards.length, cards[0].gone]).toEqual([1, true])
    model.see = see
    notes.length = 0
    expect(await tokensOf(write(pictureOf(1)))).toEqual([5, 6])
    expect(notes).toEqual(['has see', 'looks at 1', 'has know', 'has know and write'])
  })

  it('does not go on with what a card said that had no room for it', async () => {
    const { see } = model
    const { write, gaveUp } = await open(bridge)
    model.see = { run: async (feeds) => (cards.at(-1).dispatchEvent(Object.assign(new Event('uncapturederror'), { error: new GPUOutOfMemoryError() })), see.run(feeds)) }
    await expect(tokensOf(write(pictureOf(1)))).rejects.toThrow('The graphics card has no memory left.')
    expect(await gaveUp()).toBe(true)
  })

  // WebKit, which draws forge's own window on a Mac, says nothing to who waits for a card that is gone.
  it.each([
    ['looks', () => (model.see = { run: () => new Promise(() => cards.at(-1).goes('The computer slept.')) })],
    ['is handed the part that writes', () => {
      const { create } = runtime
      runtime.create = async (graph, how) => {
        const part = await create(graph, how)
        return textOf(graph) === FILES.write ? new Promise(() => cards.at(-1).goes('The computer slept.')) : part
      }
    }],
    ['writes', () => {
      const { run } = model.write
      model.write.run = (feeds, names) => (model.reads.length < 2 ? run(feeds, names) : new Promise(() => cards.at(-1).goes('The computer slept.')))
    }],
  ])('does not wait for ever for a card that goes while it %s', async (_, set) => {
    set()
    const { write, gaveUp, close } = await open(bridge)
    await expect(tokensOf(write(pictureOf(1)))).rejects.toThrow('The computer slept.')
    expect(await gaveUp()).toBe(true)
    await close()
  })

  it('says why it did not come there: the window has no card for it, or a file is broken', async () => {
    const none = { models: { ...bridge.models, device: async () => ({ gpu: false, reason: 'This window has no WebGPU.' }) } }
    await expect(open(none)).rejects.toThrow('This window has no WebGPU.')
    fetch.mockResolvedValue({ ok: false })
    await expect(open(bridge)).rejects.toThrow('The model’s file tokenizer.json cannot be read. Delete the model under Manage, then get it again.')
  })
})

describe('the words for what went wrong', () => {
  beforeEach(() => vi.stubGlobal('reportError', vi.fn()))
  afterEach(() => vi.unstubAllGlobals())

  it('say whose fault it is and what helps, with the cause below them, and the app hears of that', () => {
    const cause = new TypeError('undefined is not a function')
    expect(inWords(cause).message.split('\n')).toEqual([expect.stringMatching(/^The small model broke off\. That is a fault in forge, not in your picture\./), 'undefined is not a function'])
    expect(reportError).toHaveBeenCalledExactlyOnceWith(cause)
    expect(inWords(new Error('GPU connection lost'), true).message).toMatch(/^The graphics card gave up on the small model, .* Close other programs that use the card.*\nGPU connection lost$/)
  })

  it('leave an error as it is that is in words already, or the app’s own', () => {
    for (const error of [new Told('The model drew nothing.'), Object.assign(new Error('The model is not here yet.'), { kind: 'unavailable' })]) expect(inWords(error)).toBe(error)
    expect(reportError).not.toHaveBeenCalled()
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
  const written = async (writer, until = () => false, how = {}) => {
    const tokens = []
    for await (const token of writer.write(new Float32Array(PIECES * WIDE).fill(SEEN), how)) {
      tokens.push(token)
      if (until(token)) break
    }
    return tokens
  }

  it('reads what it is asked in pieces, then its own tokens one by one, and lets go of what it has read', async () => {
    const model = partsOf([5, 6, 7])
    expect(await written(new Writer({ Tensor }, model))).toEqual([5, 6, 7])
    const asked = model.reads.slice(0, -3)
    expect(asked.flatMap((one) => one.tokens)).toEqual(ASKED.map((id) => (id === PIECE ? SEEN : id)))
    // How likely each word is costs a number for every word it knows: that is asked for only at the end.
    expect(asked.map((one) => one.asked)).toEqual([...asked.slice(1).map(() => false), true])
    expect(asked.at(-1).tokens).toHaveLength(1)
    expect(Math.max(...asked.map((one) => one.tokens.length))).toBeLessThanOrEqual(256)
    expect(model.reads.slice(-3).map(({ tokens: [token], before }) => [token, before - ASKED.length])).toEqual([[5, 0], [6, 1], [7, 2]])
    for (const { tokens, before, mask } of model.reads) expect(mask).toBe(before + tokens.length)
    expect(model.out.filter((one) => !one.gone)).toEqual([])
  })

  it('goes on from what it has said before, which it reads in pieces too', async () => {
    const said = Array.from({ length: 600 }, (_, i) => 2 + (i % 5))
    const model = partsOf([...said, 8, 9])
    expect(await written(new Writer({ Tensor }, model), undefined, { said })).toEqual([8, 9])
    const before = model.reads.slice(0, -2)
    expect(before.flatMap((one) => one.tokens)).toEqual([...ASKED.map((id) => (id === PIECE ? SEEN : id)), ...said])
    expect(before.map((one) => one.asked)).toEqual([...before.slice(1).map(() => false), true])
    expect(Math.max(...before.map((one) => one.tokens.length))).toBeLessThanOrEqual(256)
    for (const { tokens, before: had, mask } of model.reads) expect(mask).toBe(had + tokens.length)
    expect(model.out.filter((one) => !one.gone)).toEqual([])
  })

  it('stops where nobody wants more, and when its mind is full', async () => {
    const model = partsOf([5, 6, 7])
    expect(await written(new Writer({ Tensor }, model), (token) => token === 6)).toEqual([5, 6])
    expect(model.out.filter((one) => !one.gone)).toEqual([])
    const ever = partsOf([])
    ever.write.run = async (_, names) => Object.fromEntries(names.map((name) => [name, name === 'logits' ? new Tensor('float32', Float32Array.of(0, 0, 9), [1, 1, 3]) : new Tensor('float32', new Float32Array(0), [1])]))
    expect(await written(new Writer({ Tensor }, ever))).toHaveLength(ROOM - ASKED.length)
  })

  it('says so when the picture came to it in another number of pieces', async () => {
    const model = partsOf([5])
    await expect(new Writer({ Tensor }, model).write(new Float32Array(9 * WIDE)).next()).rejects.toThrow(`The model sees the picture in 9 pieces, not in ${PIECES}`)
    expect(model.out.filter((one) => !one.gone)).toEqual([])
  })

  it('looks at the whole picture, and lets go of what it saw once that is here', async () => {
    const model = partsOf([])
    const run = vi.fn(model.see.run)
    expect(await look({ Tensor }, { run }, new Float32Array(3 * SIDE * SIDE))).toHaveLength(PIECES * WIDE)
    expect(run.mock.calls[0][0].pixel_values.dims).toEqual([1, 3, SIDE, SIDE])
    expect(model.out.map(({ gone }) => gone)).toEqual([true])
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

  // These slips it really made, in a long drawing of a picture of forge's own (docs/media/map.png).
  it('goes on past a slip of the model: what closes nothing, a tag that broke off, a thing said twice', () => {
    const lit = '<linearGradient id="a" x2="0" y2="1"><stop stop-color="#1b2421"/></linearGradient>'
    const chip = '<g font-size="3"><rect width="20" height="20" rx="2" y="188"/>'
    const said = `<svg viewBox="0 0 2048 2048"><defs>${lit}</g></defs>${chip}<text x="4" y="196" data-ocr="C</text><text x="4" y="201" fill="#aaa" data-ocr="16" fill="#aaa">16 & up</text></g><path d="M0 188 8 184`
    const read = `<svg viewBox="0 0 2048 2048"><defs>${lit}</defs>${chip}<text x="4" y="201" fill="#aaa" data-ocr="16">16 &amp; up</text></g></svg>`
    expect(shown(said)).toBe(read)
    expect(half(said, PICTURE)).toMatch(/viewBox="0 512 2048 1024"/)
    expect(finished(said, PICTURE)).toMatch(/^<svg viewBox="0 0 400 200">.*16 &amp; up<\/text>.*<\/svg>$/s)
    // One that closes more than one thing closes them all.
    expect(shown('<svg><g id="a"><g id="b"><path d="M0 0h1"/></g></svg>')).toBe('<svg><g id="a"><g id="b"><path d="M0 0h1"/></g></g></svg>')
  })

  it('is nothing yet while only what it is made with is there', () => {
    const begun = '<svg viewBox="0 0 2048 2048"><defs><linearGradient id="a"><stop stop-color="#1b2421"/></linearGradient><g id="b"><path d="M0 0h1v1z"/></g></defs><g id="floor">'
    expect(shown(begun)).toBe(`${begun}</g></svg>`)
    expect([half(begun, PICTURE), finished(begun, PICTURE)]).toEqual([null, null])
    expect(finished(`${begun}<path d="M0 0h9v9z"/>`, PICTURE)).toContain('<g id="floor">')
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
  const asked = [] // with which freedom, and from which word on
  async function* write(_, { freedom, said, at }) {
    asked.push([freedom, said.length])
    at('looks')
    for (let i = said.length; i < words.length; i++) {
      await hold(i)
      yield i
    }
  }
  const gaveUp = vi.fn(async () => false)
  return { open: vi.fn(async (_, at) => (at('reads', 0.5), { write, spelling: { reader: () => (i) => words[i] }, gaveUp, close })), gaveUp, close, asked, words }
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
  const again = vi.fn(async () => false)
  const roomOf = (model, { bridge } = app(), tell) => new Room(bridge, { open: model.open, look: () => null, tell, again })

  it('reads the model once, draws one picture after the other, and says what it is at', async () => {
    const model = says(CUP)
    const { bridge, jobs } = app()
    const told = []
    const room = roomOf(model, { bridge }, (now) => told.push(now && `${now.stage} ${now.name}`))
    const [one, two] = await Promise.all([room.draw(PICTURE, { id: 'a', name: 'cup' }), room.draw(PICTURE, { id: 'b', name: 'mug', freedom: 0.5 })])
    expect(one).toMatchObject({ text: finished(CUP, PICTURE), tokens: model.words.length, why: null })
    expect(two.text).toBe(one.text)
    expect(model.open).toHaveBeenCalledTimes(1)
    expect(model.asked).toEqual([[0, 0], [0.5, 0]])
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

  it('goes on with a drawing that was not done, and tells after each word how far it is', async () => {
    const model = says(CUP)
    const said = [0, 1, 2]
    const far = []
    const made = await roomOf(model).draw(PICTURE, { said, far: (so) => far.push([so.said.length, so.text]) })
    expect(made).toMatchObject({ text: finished(CUP, PICTURE), tokens: model.words.length, why: null })
    expect(model.asked).toEqual([[0, 3]])
    expect([far[0], far.at(-1)]).toEqual([[4, model.words.slice(0, 4).join('')], [model.words.length, CUP]])
    expect(said).toEqual([0, 1, 2])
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

  it('says why it failed, and has the page loaded again where the browser has no other card for it', async () => {
    vi.stubGlobal('reportError', vi.fn())
    const model = says(CUP, { hold: async (i) => i === 5 && Promise.reject(new Error('mapAsync: lost')) })
    const room = roomOf(model)
    await expect(room.draw(PICTURE)).rejects.toThrow(/^The small model broke off\..*\nmapAsync: lost$/s)
    expect(again).not.toHaveBeenCalled()
    model.gaveUp.mockResolvedValue(true)
    await expect(room.draw(PICTURE)).rejects.toThrow(/^The graphics card gave up on the small model/)
    expect([model.close.mock.calls.length, again.mock.calls.length]).toEqual([2, 1])
    // It may have gone while the model rested.
    room.bridge.models.device = async () => ({ gpu: false, reason: 'The browser found no graphics card it can use for WebGPU.' })
    expect(await room.missing()).toBe('The small model cannot run here. The browser found no graphics card it can use for WebGPU.')
    expect(again).toHaveBeenCalledTimes(2)
  })

  it('goes on unseen where the status bar has another job already', async () => {
    const lab = app()
    lab.jobs.start.mockRejectedValue(new Error('busy'))
    expect((await roomOf(says(CUP), lab).draw(PICTURE)).why).toBeNull()
    expect(lab.jobs.progress).not.toHaveBeenCalled()
  })
})

// ---- what the studio's page has of it

// The app has pages of the studio in several windows: those that a person sees, and the one that runs unseen. What one of
// them says to all windows the others hear, as a copy; the files that the extension keeps for itself are there for each.
function windows({ files = {}, file: state = file } = {}) {
  const lab = app(files, { model: state })
  const own = fakeBridge({}, { now: Date.now })
  const both = Object.fromEntries(Object.entries(lab.bridge.files).map(([name, does]) => [name, (asked) => (asked.folder === OWN ? own.bridge.files[name](asked) : does(asked))]))
  const pages = new Set()
  const page = () => {
    const heard = []
    const me = { say: (event, data) => heard.forEach(([one, listener]) => one === event && listener(data)), close: () => pages.delete(me) }
    pages.add(me)
    const send = async ({ topic, data, here: near }) => {
      if (near) throw new Error('Another window does not hear that')
      const copy = JSON.stringify(data)
      if (pages.has(me)) for (const other of pages) if (other !== me) setTimeout(() => other.say('bus.message', { topic, data: JSON.parse(copy) }))
    }
    return Object.assign(me, { ...lab.bridge, files: both, bus: { send }, project: { get: lab.bridge.project.get }, on: (event, listener) => (heard.push([event, listener]), () => {}) })
  }
  // unseen opens the page that runs unseen, in a window of its own, with that graphics card.
  const unseen = (model, card = device) => {
    const bridge = page()
    bridge.models = { ...bridge.models, device: async () => card }
    bridge.ui = { toast: vi.fn(async () => {}) }
    const read = async (path) => {
      if (!own.has(path)) throw new Error('The picture is gone.')
      return { ...PICTURE, bitmap: { close: vi.fn() } }
    }
    const room = new Room(bridge, { open: model.open, look: () => null, tell: (now) => door.tell({ now }), again: async () => false })
    const door = new Door(bridge, room, { read, often: 0, again: 20 })
    return { bridge, room, door }
  }
  return { ...lab, own, page, unseen }
}

describe('the small model on the studio’s page', () => {
  let studio
  let lab
  let unseen
  const visit = async () => {
    const page = studioOn({ ...lab.page(), ui: { toast: vi.fn(async () => {}), openUrl: vi.fn(async () => {}) } })
    page.model = new Model(page)
    await page.start({ id: 'shop', name: 'Shop', root: '/home/ada/shop' })
    return page
  }
  const start = async (model, how) => {
    lab = windows(how)
    unseen = lab.unseen(model)
    studio = await visit()
    await studio.model.load()
  }
  const PHOTO = { name: 'cup.png', path: 'art/cup.png', blob: new Blob(['the picture'], { type: 'image/png' }), size: 9, ...PICTURE }
  const pageOf = (picture = PHOTO) => ({ studio, picture, name: 'cup', where: { folder: 'art' }, finish: vi.fn() })
  // stripOf is the line over a drawing that says how it stands.
  const stripOf = (drawer) => {
    const place = document.createElement('div')
    render(drawer.strip(), place)
    return place
  }
  // breaksAt is a model that says so many words of the cup, and then no more.
  const breaksAt = (n) => says(CUP, { hold: (i) => (i === n ? new Promise(() => {}) : undefined) })
  const noted = () => lab.own.paths().filter((path) => path.endsWith('.json')).map((path) => JSON.parse(lab.own.text(path)))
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
    expect(model.stands.state).toBe('It cannot run here')
    expect(model.ready).toBe(false)
  })

  it('is asked for in the window that has it, as soon as that is there', async () => {
    lab = windows()
    studio = await visit()
    const { model } = studio
    const loads = model.load()
    await vi.waitFor(() => expect(model.stands.state).toBe('Starting'))
    expect(model.ready).toBe(false)
    unseen = lab.unseen(says(CUP), { gpu: false, reason: 'This browser has no WebGPU.' })
    await loads
    // This window could, the one that was opened first cannot.
    await vi.waitFor(() => expect(model.why).toMatch(/^This browser has no WebGPU\. That is so in the window of the app that was opened first/))
    unseen.bridge.close()
    lab.unseen(says(CUP))
    await vi.waitFor(() => expect(model.ready).toBe(true))
    expect(model.card).toBe('A card')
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
    // The picture went there as a file, which is gone for good, and so is what was noted of the drawing.
    expect(lab.own.log[0]).toMatch(/^put asked\/\w+\.png$/)
    await vi.waitFor(() => expect([lab.own.paths(), lab.own.trash.size]).toEqual([[], 0]))
  })

  it('stops at a press, says what went wrong, and lets another page of the window see what it is at', async () => {
    let drawer
    await start(says(CUP, { hold: async (i) => i === 13 && (await drawer.stop()) }))
    drawer = new ByModel(pageOf())
    await drawer.draw()
    expect(studio.takes.list[0].why).toBe('stopped')
    await start(says('I cannot'))
    const other = new ByModel(pageOf())
    await other.draw()
    expect(other.wrong).toContain('The model drew nothing of this picture')
    expect(studio.takes.list).toEqual([])
    // An AI's has no name that a page gave it.
    unseen.room.now = { id: null, name: 'boat', stage: 'draws', text: '', tokens: 3 }
    await studio.model.load()
    await vi.waitFor(() => expect(other.other?.name).toBe('boat'))
    expect(studio.model.stands).toMatchObject({ state: 'Draws boat', lamp: 'amber' })
  })

  it('says what helps when a picture takes long', async () => {
    await start(says(CUP))
    const drawer = new ByModel(pageOf())
    drawer.id = 'cup'
    const strip = (tokens) => {
      studio.model.now = { id: 'cup', stage: 'draws', text: '', tokens, speed: 31 }
      return stripOf(drawer).querySelector('.strip > span').textContent
    }
    expect(strip(2999)).toBe('2,999 tokens, 31 a second')
    expect(strip(3000)).toBe('3,000 tokens, 31 a secondIt draws all that is in the picture, which takes minutes. Stop keeps what is there. The tracer is quicker.')
  })

  it('draws for a second window after the first, and what is stopped before its turn ends at once', async () => {
    let go
    const model = says(CUP, { hold: (i) => (i === 3 && !go ? new Promise((then) => (go = then)) : undefined) })
    await start(model)
    const second = await visit()
    await second.model.load()
    const [mine, theirs] = [new ByModel(pageOf()), new ByModel({ ...pageOf({ ...PHOTO, name: 'mug.png', path: 'art/mug.png' }), studio: second, name: 'mug' })]
    const first = mine.draw()
    await vi.waitFor(() => expect(go).toBeTruthy())
    const waits = theirs.draw()
    await vi.waitFor(() => expect(theirs.other?.name).toBe('cup'))
    await theirs.stop()
    await waits
    expect([theirs.id, theirs.result, mine.now?.name]).toEqual([null, null, 'cup'])
    const again = theirs.draw()
    go()
    await Promise.all([first, again])
    expect([mine.result.title, theirs.result.title]).toEqual(['cup', 'mug'])
    expect(model.asked).toHaveLength(2)
  })

  it('goes on in another window when the one that drew is closed', async () => {
    await start(says(CUP, { hold: () => new Promise(() => {}) }))
    const drawer = new ByModel(pageOf())
    const work = drawer.draw()
    await vi.waitFor(() => expect(drawer.now?.stage).toBe('looks'))
    unseen.bridge.close()
    lab.unseen(says(CUP))
    await work
    expect(studio.takes.list).toMatchObject([{ title: 'cup', text: finished(CUP, PICTURE) }])
  })

  it('goes on from where it was when that window had begun to draw', async () => {
    await start(breaksAt(14))
    const work = new ByModel(pageOf()).draw()
    await vi.waitFor(() => expect(noted()).toMatchObject([{ said: { length: 14 } }]))
    unseen.bridge.close()
    const model = says(CUP)
    const { ui } = lab.unseen(model).bridge
    await work
    expect(model.asked).toEqual([[0, 14]])
    expect(studio.takes.list).toMatchObject([{ title: 'cup', tokens: model.words.length, text: finished(CUP, PICTURE) }])
    await vi.waitFor(() => expect(lab.own.paths()).toEqual([]))
    expect(ui.toast).not.toHaveBeenCalled()
  })

  it('goes on by itself where the window went away a moment ago and nobody asks for it any more, and says where that is', async () => {
    await start(says(CUP, { hold: () => new Promise(() => {}) }))
    new ByModel(pageOf()).draw()
    // It is noted before the model says its first word.
    await vi.waitFor(() => expect(noted()).toMatchObject([{ take: { title: 'cup' }, tries: 0 }]))
    for (const [n, tries] of [[0, 1], [14, 2]]) {
      for (const { bridge } of [studio, unseen]) bridge.close()
      const model = n ? says(CUP) : breaksAt(14)
      unseen = lab.unseen(model)
      if (!n) await vi.waitFor(() => expect(noted()).toMatchObject([{ said: { length: 14 }, tries }]))
      else await vi.waitFor(() => expect(unseen.bridge.ui.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'cup is drawn', lamp: 'green' })))
      expect(model.asked).toEqual([[0, n]])
    }
    studio = await visit()
    expect(studio.takes.list.map(({ title, why, text }) => [title, why, text])).toEqual([['cup', undefined, finished(CUP, PICTURE)]])
    expect(lab.own.paths()).toEqual([])
  })

  it('no longer does so where one page after the other ended under it, and begins to count again at a press', async () => {
    await start(breaksAt(14))
    new ByModel(pageOf()).draw()
    for (const n of [16, 18, 0]) {
      await vi.waitFor(() => expect(noted()).toMatchObject([{ said: { length: { 16: 14, 18: 16, 0: 18 }[n] } }]))
      for (const { bridge } of [studio, unseen]) bridge.close()
      unseen = lab.unseen(n ? breaksAt(n) : says(CUP))
    }
    const words = 'The page that draws ended at it more than once: this computer may have too little memory for the small model.'
    await vi.waitFor(() => expect(unseen.bridge.ui.toast).toHaveBeenCalledWith({ title: 'cup is not done', description: words, lamp: 'red' }))
    studio = await visit()
    await studio.model.load()
    expect(studio.takes.list).toMatchObject([{ title: 'cup', tokens: 18, why: 'failed' }])
    const drawer = new ByModel(pageOf())
    drawer.begin(studio.takes.list[0])
    await drawer.goOn()
    expect([drawer.wrong, studio.takes.list.map(({ why, text }) => [why, text])]).toEqual([null, [[undefined, finished(CUP, PICTURE)]]])
  })

  it('has what there was among the results when nobody asks for it any more later, and goes on with that at a press', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await start(breaksAt(14))
    new ByModel(pageOf()).draw()
    await vi.waitFor(() => expect(noted()).toMatchObject([{ said: { length: 14 } }]))
    for (const { bridge } of [studio, unseen]) bridge.close()
    vi.setSystemTime(Date.now() + 3 * 60_000)
    const model = says(CUP)
    unseen = lab.unseen(model)
    await vi.waitFor(() => expect(unseen.bridge.ui.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'cup is not done' })))
    // It is said once.
    unseen.bridge.close()
    unseen = lab.unseen(model)
    studio = await visit()
    await studio.model.load()
    expect(studio.takes.list).toMatchObject([{ title: 'cup', from: 'art/cup.png', tokens: 14, why: 'gone', text: finished(model.words.slice(0, 14).join(''), PICTURE) }])
    expect(takeSay(studio.takes.list[0])).toContain('drawn by the small model from art/cup.png, not done')
    const drawer = new ByModel(pageOf())
    drawer.begin(studio.takes.list[0])
    expect(stripOf(drawer).textContent).toBe('Its window went away while it drew: this is as far as it was.Go on')
    await drawer.goOn()
    expect(model.asked).toEqual([[0, 14]])
    expect(studio.takes.list).toEqual([expect.objectContaining({ id: drawer.result.take, tokens: model.words.length, text: finished(CUP, PICTURE) })])
    expect([drawer.result.why, drawer.rest]).toEqual([undefined, null])
    expect(takeSay(studio.takes.list[0])).not.toContain('not done')
    await vi.waitFor(() => expect(lab.own.paths()).toEqual([]))
    expect(unseen.bridge.ui.toast).not.toHaveBeenCalled()
    vi.useRealTimers()
  })

  it('goes on with one that was stopped, instead of what there was, or beside it where that is in the project', async () => {
    let drawer
    let stops = true
    const model = says(CUP, { hold: async (i) => i === 13 && stops && (await drawer.stop()) })
    await start(model)
    drawer = new ByModel(pageOf())
    await drawer.draw()
    expect(stripOf(drawer).textContent).toBe('You stopped it here: this is as far as it was.Go on')
    await studio.takes.set(drawer.result.take, { kept: 'art/cup.svg' })
    stops = false
    drawer.freedom = 0.3
    await drawer.goOn()
    expect(model.asked).toEqual([[0, 0], [0.3, 14]])
    expect(studio.takes.list.map(({ kept, why, rest }) => [kept, why, rest])).toEqual([[undefined, undefined, undefined], ['art/cup.svg', 'stopped', undefined]])
  })

  it('shows how far it was when it broke off, and goes on from there for a day', async () => {
    vi.stubGlobal('reportError', vi.fn())
    let breaks = true
    const model = says(CUP, { hold: async (i) => i === 14 && breaks && Promise.reject(new Error('mapAsync: lost')) })
    await start(model)
    const drawer = new ByModel(pageOf())
    await drawer.draw()
    expect(drawer.result).toMatchObject({ why: 'failed', tokens: 14 })
    expect(stripOf(drawer).textContent).toMatch(/^The small model broke off\..*mapAsync: lostGo on$/)
    const { when } = drawer.result
    drawer.result.when -= 25 * 60 * 60_000
    expect(stripOf(drawer).textContent).toMatch(/lost$/)
    Object.assign(drawer.result, { when })
    breaks = false
    await drawer.goOn()
    expect([drawer.wrong, drawer.result.why, drawer.result.tokens]).toEqual([null, undefined, model.words.length])
    // What it has no note of it cannot go on with.
    Object.assign(drawer.result, { rest: 'x' })
    await drawer.goOn()
    expect(drawer.wrong).toBe('What there was of this drawing is gone. Draw it again.')
  })

  it('forgets a drawing that nobody was at for a day, once it is among the results', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    lab = windows()
    const { own } = lab
    const note = { project: 'shop', take: { title: 'boat' }, freedom: 0, said: [0], text: CUP, seconds: 9, size: PICTURE }
    for (const id of ['old', 'done', 'on', 'left']) own.put(`asked/${id}.png`, 'x')
    own.put('asked/done.json', JSON.stringify({ ...note, picture: 'asked/done.png', made: true }))
    own.put('asked/left.json', JSON.stringify({ ...note, picture: 'asked/left.png' }))
    vi.setSystemTime(Date.now() + 25 * 60 * 60_000)
    own.put('asked/new.png', 'x')
    own.put('asked/on.json', JSON.stringify({ ...note, picture: 'asked/on.png', made: true }))
    lab.unseen(says(CUP))
    await vi.waitFor(() => expect(own.paths().sort()).toEqual(['asked/left.json', 'asked/left.png', 'asked/new.png', 'asked/on.json', 'asked/on.png']))
    studio = await visit()
    expect(studio.takes.list).toMatchObject([{ title: 'boat', why: 'gone' }])
    vi.useRealTimers()
  })

  it('keeps a drawing for its project while the window shows another', async () => {
    await start(says(CUP))
    const { bridge, door } = unseen
    bridge.project.get = async () => ({ id: 'other' })
    const draws = studio.model.draw({ id: 'x', picture: PHOTO.blob, take: { title: 'cup' }, freedom: 0 })
    await vi.waitFor(() => expect(door.waits).toHaveLength(1))
    expect((await lab.bridge.store.get({ key: 'takes', scope: 'project' })).found).toBe(false)
    bridge.project.get = async () => ({ id: 'shop' })
    bridge.say('project.changed')
    expect(await draws).toMatchObject({ title: 'cup', engine: 'model' })
  })

  it('keeps it for its project also when the window closes before that is shown', async () => {
    await start(says(CUP))
    const { bridge, door } = unseen
    bridge.project.get = async () => ({ id: 'other' })
    studio.model.draw({ id: 'x', picture: PHOTO.blob, take: { title: 'cup' }, freedom: 0 })
    await vi.waitFor(() => expect(door.waits).toHaveLength(1))
    for (const page of [studio.bridge, bridge]) page.close()
    const model = says(CUP)
    const { ui } = lab.unseen(model).bridge
    await vi.waitFor(() => expect(lab.own.paths()).toEqual([]))
    studio = await visit()
    expect(studio.takes.list.map(({ title, text, why }) => [title, text, why])).toEqual([['cup', finished(CUP, PICTURE), undefined]])
    expect([model.asked, ui.toast.mock.calls]).toEqual([[], []])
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
    expect(model.asked).toEqual([[0.5, 0]])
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
