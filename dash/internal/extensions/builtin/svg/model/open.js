// open.js: the model, from the disk onto the graphics card and off it again. What sees takes 2.3 GB of the card's memory
// while it looks at a picture, and what writes 2 GB, or 2.8 for a very long drawing. They take turns, so that a computer
// with 8 GB has room for them.
import { Card } from '../~kit/card.js'
import { FILES, MODEL, WEIGHTS, whyNot } from './about.js'
import { exact } from './graph.js'
import { Spelling } from './spell.js'
import { look, Writer } from './writer.js'
import { Told } from './wrong.js'

// How ONNX Runtime is to run each part. What the model sees is put together with what it is asked, here, on the page; all
// else stays on the card.
const STAYS = { executionProviders: ['webgpu'], preferredOutputLocation: 'gpu-buffer' }
const HOW = {
  // The weights of what sees are widened where they are used (graph.js), and are not to lie on the card wide from the start:
  // which ONNX Runtime would see to in two ways, as it works out beforehand what is always the same, and at its last level,
  // 'all'. Its buffers are to be as large as what they hold, and not as the next larger one that it has by default.
  see: {
    executionProviders: [{ name: 'webgpu', storageBufferCacheMode: 'simple' }],
    graphOptimizationLevel: 'layout',
    extra: { optimization: { constant_folding_max_output_size_in_bytes: '1000000' } },
  },
  know: STAYS,
  write: STAYS,
}

// bytesOf reads a file whole; read is told of each part that came. It reads by a reader: WebKit, which draws forge's own
// window on a Mac and on Linux, has no `for await` over what an answer brings.
async function bytesOf(address, read) {
  const answer = await fetch(address)
  if (!answer.ok) throw new Told(`The model’s file ${address.split('/').at(-1)} cannot be read. Delete the model under Manage, then get it again.`)
  const all = new Uint8Array(Number(answer.headers.get('content-length')))
  const parts = answer.body.getReader()
  let at = 0
  try {
    for (let part = await parts.read(); !part.done; part = await parts.read()) {
      all.set(part.value, at)
      at += part.value.length
      read(part.value.length)
    }
  } finally {
    parts.cancel().catch(() => {}) // of the rest, when read had enough
  }
  return all
}

// Parts are the model's parts that are on the card.
class Parts {
  constructor(ort, { size, file }) {
    Object.assign(this, { ort, size, file })
    this.card = null
    this.there = {}
    this.have = 0 // how much of the model is read for this drawing
    this.kept = 0 // and how much of it is read once for all of them
  }

  // bytes reads a file of the model; at hears how much of the whole model is read by then.
  bytes(path, at) {
    return bytesOf(this.file(path), (n) => at('reads', Math.min(1, (this.have += n) / this.size)))
  }

  // on answers these parts by name, once they are on the card and no others are. ONNX Runtime asks the browser for the card
  // itself, anew when it had none any more: on one that it is given it can leave nothing (1.31).
  async on(names, at) {
    if (names.every((name) => this.there[name])) return this.there
    await this.close()
    if (names.includes('see')) this.have = this.kept
    for (const name of names) {
      const file = await this.bytes(FILES[name], at)
      const graph = name === 'see' ? exact(file) : file
      const weights = await this.bytes(FILES[name] + WEIGHTS, at)
      const opens = this.ort.InferenceSession.create(graph, {
        ...HOW[name],
        logSeverityLevel: 3, // errors: it warns of every small part that it leaves to the processor
        externalData: [{ path: `${FILES[name]}${WEIGHTS}`.split('/').at(-1), data: weights }],
      })
      this.there[name] = await (this.card ? this.card.during(opens) : opens)
      this.card ??= new Card(this.ort.env.webgpu.device, 'SVG Studio')
      for (const { buffer } of [graph, weights]) buffer.transfer(0) // the card has them: up to 1.6 GB that are not needed here
    }
    return this.there
  }

  // sound throws where the card had no room for something: what it answers then may be anything.
  sound() {
    if (this.card.full) throw new Error('The graphics card has no memory left.')
  }

  // close gives the card back.
  async close() {
    const { card, there } = this
    Object.assign(this, { card: null, there: {} })
    const all = Promise.allSettled(Object.values(there).map((part) => part.release()))
    await (card ? card.during(all).catch(() => {}) : all) // from a card that is lost there may come no answer
    card?.close()
  }
}

// each yields what the model says, one after the other, for as long as it has the card.
async function* each(card, says) {
  try {
    for (let one = await card.during(says.next()); !one.done; one = await card.during(says.next())) yield one.value
  } finally {
    if (!card.gone) await says.return()
  }
}

const markOf = async (picture) => String(new Uint8Array(await crypto.subtle.digest('SHA-256', picture)))

// open answers the model: {write, spelling, gaveUp, close}. write yields the tokens of a drawing. at hears what the model is
// at until the first one: at(stage, share), where it reads itself, with a share from 0 to 1, or looks at the picture; when
// at throws, the model leaves off there. With signal it leaves off looking, which takes a slow card half a minute. gaveUp
// says, once something failed, whether that was since the card gave up.
export async function open(bridge, at = () => {}) {
  const why = whyNot(await bridge.models.device())
  if (why) throw new Told(why)
  const ort = await import('../vendor/ort.webgpu.bundle.min.mjs')
  const parts = new Parts(ort, await bridge.models.open(MODEL))
  const spelling = new Spelling(JSON.parse(new TextDecoder().decode(await parts.bytes(FILES.spell, at))))
  if (!ort.env.wasm.wasmBinary) Object.assign(ort.env.wasm, { wasmBinary: await parts.bytes(FILES.engine, at), numThreads: 1 })
  parts.kept = parts.have
  // What it saw of the last picture, for who wants that one drawn once more.
  let seen = { mark: null, pieces: null }

  async function* write(picture, { freedom = 0, at = () => {}, signal } = {}) {
    const mark = await markOf(picture)
    if (seen.mark !== mark) {
      const { see } = await parts.on(['see'], at)
      at('looks')
      const leave = () => parts.card.skip(1)
      signal?.addEventListener('abort', leave)
      const pieces = await parts.card.during(look(ort, see, picture)).finally(() => signal?.removeEventListener('abort', leave))
      if (signal?.aborted) await parts.close() // nobody knows what is left on it of what it was at
      at('looks')
      parts.sound()
      seen = { mark, pieces }
    }
    const writer = new Writer(ort, await parts.on(['know', 'write'], at))
    at('looks')
    for await (const token of each(parts.card, writer.write(seen.pieces, { freedom }))) {
      parts.sound()
      yield token
    }
  }
  return { write, spelling, gaveUp: async () => !!(await parts.card?.gaveUp()), close: () => parts.close() }
}
