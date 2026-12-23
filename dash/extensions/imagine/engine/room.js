// room.js: where pictures are drawn, for the page and for the AI's tools alike: on the page that runs unseen, since only
// one page of the app should have the model in the graphics card's memory. What is wanted waits in a line, one drawing
// after the other, and each picture is kept as soon as it is there. After a rest the card has its memory back.
import { refOf } from '../library/library.js'
import { titleOf } from '../library/names.js'
import { addressOf, canvasOf, fileOf, smallOf } from '../pictures/canvas.js'
import { soon } from '../view/soon.js'

const REST = 5 * 60_000 // ms
const OFTEN = 250 // ms between two times that it tells how far it is
const DAY = 86_400_000

const over = (why) => Object.assign(new Error('Nobody waits for it any more'), { why })

// share is how much of an order is done, from 0 to 1.
export function share({ stage, count, n, step = 0, steps = 1, read = 0 }) {
  const one = { reads: 0.08 * read, words: 0.08, draws: 0.1 + (0.85 * step) / steps, ends: 0.95 }
  return (n - 1 + (one[stage] ?? 0)) / count
}

export class Room {
  // engines can draw, each {id, name, missing(), draw(what, how), close()}, the one that is asked first in front. tell is
  // told {orders} whenever that changed, and show gets a picture as it is becoming: {id, n, step, src}.
  constructor(bridge, { engines, library, tell = () => {}, show = () => {}, rest = REST }) {
    Object.assign(this, { bridge, engines, library, show, rest })
    this.orders = [] // what is wanted, the one that is drawn first: see `order`
    this.line = Promise.resolve()
    this.soon = soon(() => tell(), OFTEN)
    this.tell = tell
  }

  // choose answers the engine that is asked for, or the first that can draw now. It throws the reason when none can.
  async choose(id) {
    const some = id ? this.engines.filter((one) => one.id === id) : this.engines
    const why = []
    for (const engine of some) {
      const missing = await engine.missing()
      if (!missing) return engine
      why.push(missing)
    }
    throw new Error(why.join(' ') || `There is no ${id} here.`)
  }

  // order has something drawn once it is its turn: {words, sent, look, width, height, count, seed, engine (its id, or null for
  // the first that can), by, project}. It answers the order at once, with `done`: a promise of {drawing (its id, or null),
  // refs, why}. why says what ended it early: stopped, or late (at `until`, a time as performance.now() has it).
  order(wanted, { signal, until = Infinity } = {}) {
    const stop = new AbortController()
    const order = { ...wanted, id: this.library.freshId(), at: new Date().toISOString(), stage: 'waits', n: 1, refs: [], stop }
    signal?.addEventListener('abort', () => stop.abort(over('stopped')), { once: true })
    const late = until < Infinity && setTimeout(() => stop.abort(over('late')), Math.max(0, until - performance.now()))
    this.orders.push(order)
    order.done = this.line.then(() => this.work(order)).finally(() => {
      clearTimeout(late)
      this.orders = this.orders.filter((one) => one !== order)
      this.tell()
    })
    this.line = order.done.catch(() => {})
    this.tell()
    return order
  }

  stop(id) {
    this.orders.find((one) => one.id === id)?.stop.abort(over('stopped'))
  }

  set(order, fields) {
    const other = fields.stage !== undefined && fields.stage !== order.stage
    Object.assign(order, fields)
    if (other) this.tell()
    else this.soon()
  }

  async work(order) {
    const { signal } = order.stop
    if (signal.aborted) return this.ended(order)
    clearTimeout(this.resting)
    const job = await this.job(order)
    let engine = null
    try {
      engine = await this.choose(order.engine)
      Object.assign(order, { engine: engine.id, began: Date.now() })
      for (; order.n <= order.count && !signal.aborted; order.n++) await this.one(order, engine, job)
      return this.ended(order)
    } catch (error) {
      if (signal.aborted) return this.ended(order)
      // What failed on the card may have left it in any state: next time it begins anew.
      await engine?.close()
      if (!order.refs.length) throw error
      return { ...this.ended(order), wrong: error.message }
    } finally {
      job.end()
      this.resting = setTimeout(() => this.engines.forEach((one) => one.close()), this.rest)
    }
  }

  ended({ id, refs, stop: { signal } }) {
    return { drawing: refs.length ? id : null, refs, why: signal.aborted ? (signal.reason.why ?? 'stopped') : null }
  }

  // one draws one picture of an order and keeps it.
  async one(order, engine, job) {
    const { id, sent, words, look, width, height, n, by, project, at } = order
    const { signal } = order.stop
    const seed = order.seed + n - 1
    const began = performance.now()
    const marks = {}
    const made = await engine.draw(
      { words: sent, width, height, seed },
      {
        signal,
        tell: ({ picture, share: read, ...how }) => {
          if (read === 0) for (const mark in marks) delete marks[mark] // it reads the model again, and draws the picture anew
          marks[`${how.stage}${how.step ?? ''}`] ??= performance.now()
          this.set(order, { ...how, ...(read !== undefined && { read }) })
          job.progress(share(order), said(order))
          if (picture) this.becomes(order, how.step, picture)
        },
      },
    )
    signal.throwIfAborted()
    const own = await canvasOf(made)
    const files = await this.library.put({ id, words, at }, n, { full: await fileOf(own, 'png'), small: await smallOf(own) })
    const picture = { n, seed, ...files, width: own.width, height: own.height }
    const took = Math.round((performance.now() - began) / 100) / 10
    const drawing = { id, words, look: look ?? null, sent, width: own.width, height: own.height, engine: engine.id, model: made.model, by: by ?? null, project: project ?? null, at, took }
    await this.library.add(drawing, picture)
    await this.paced(engine, order, marks, made).catch(() => {}) // only the times that it says beforehand
    order.refs.push(refOf(drawing, picture))
    this.tell()
  }

  async becomes({ id, n }, step, picture) {
    const own = await canvasOf(picture)
    this.show({ id, n, step, src: await addressOf(await fileOf(own, 'webp').catch(() => fileOf(own, 'png'))) })
  }

  // paced keeps how long the engine took, so that the page can say how long a drawing will take: seconds to read the model,
  // whether it reads it for all new words (turns), and seconds for a million pixels.
  async paced(engine, { width, height }, marks, { turns }) {
    const now = performance.now()
    const begins = marks.draws0 ?? marks.draws ?? now
    const drew = (now - begins) / 1000 / ((width * height) / 1e6)
    const reads = marks.reads && (begins - marks.reads) / 1000
    await this.library.change((all) => {
      const before = all.pace[engine.id]
      all.pace[engine.id] = { ...before, ...(reads && { reads }), ...(turns !== undefined && { turns }), draws: before && Date.now() - before.at < DAY ? (before.draws + drew) / 2 : drew, at: Date.now() }
    })
  }

  // job is the drawing in the app's status bar, with a key that stops it. The bar holds one at a time: where another is
  // there already, this one goes on unseen.
  async job(order) {
    const { jobs } = this.bridge
    const id = await jobs.start({ title: `Drawing ${titleOf(order.words, 50)}` }).then((one) => one.id, () => null)
    if (id === null) return { progress: () => {}, end: () => {} }
    const hear = this.bridge.on('jobs.stop', (one) => one.id === id && this.stop(order.id))
    let now = null
    const say = soon(() => now && jobs.progress({ id, ...now }).catch(() => {}), OFTEN)
    return {
      progress: (done, text) => ((now = { done, text }), say()),
      end: () => {
        now = null
        hear()
        jobs.end({ id }).catch(() => {}) // the page is going away
      },
    }
  }
}

// said is what an order is at, in words.
export function said({ stage, count, n }) {
  if (stage === 'waits') return 'Waits for its turn'
  if (stage === 'reads') return 'Reading the model'
  return count > 1 ? `${n} of ${count}` : 'Drawing'
}
