// room.js: where pictures are drawn, for the page and for the AI's tools alike: on the page that runs unseen, since only
// one page of the app should have the model in the graphics card's memory. What is wanted waits in a line, one drawing
// after the other, and each picture is kept as soon as it is there. After a rest the card has its memory back. What a
// person ordered outlives the page: it is noted until it is drawn, and the next page takes it up.
import { refOf } from '../library/library.js'
import { titleOf } from '../library/names.js'
import { Wanted } from '../library/wanted.js'
import { addressOf, canvasOf, fileOf, smallOf } from '../pictures/canvas.js'
import { soon } from '../view/soon.js'

const REST = 5 * 60_000 // ms
const OFTEN = 250 // ms between two times that it tells how far it is
const DAY = 86_400_000
const NOTED = 10_000 // ms between two notes while it draws, so that the next page can tell how long ago this one ended
const MOMENT = 2 * 60_000 // ms: a page that ended less long ago was loaded again, or its window closed while another is
// open. A page that nobody sees may note it only once a minute, since the browser holds its timers back.
const TRIES = 2 // times in a row that a page may end under one picture before nobody goes on with it unasked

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
    this.wanted = new Wanted(bridge.files)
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
  // refs, why}. why says what ended it early: stopped, or late (at `until`, a time as performance.now() has it). lasts says
  // that it outlives the page, since a person ordered it: an AI's call ends with the page.
  order(wanted, { signal, until = Infinity, lasts = false } = {}) {
    const stop = new AbortController()
    const order = { id: this.library.freshId(), at: new Date().toISOString(), n: 1, refs: [], tries: 0, ...wanted, stage: 'waits', lasts, stop }
    const late = until < Infinity && setTimeout(() => stop.abort(over('late')), Math.max(0, until - performance.now()))
    this.orders.push(order)
    const turn = this.line.then(() => this.work(order))
    // One that is stopped before it is drawn is over at once, whatever is drawn in front of it.
    const never = new Promise((done) => stop.signal.addEventListener('abort', () => order.stage === 'waits' && done(this.ended(order))))
    order.done = Promise.race([turn, never]).finally(() => {
      clearTimeout(late)
      this.drop(order)
    })
    this.line = Promise.allSettled([turn, order.done])
    if (signal?.aborted) stop.abort(over('stopped'))
    else signal?.addEventListener('abort', () => stop.abort(over('stopped')), { once: true })
    this.changed()
    return order
  }

  drop(order) {
    this.orders = this.orders.filter((one) => one !== order)
    this.changed()
  }

  changed() {
    this.note()
    this.tell()
  }

  stop(id) {
    const order = this.orders.find((one) => one.id === id)
    if (order?.stage === 'left') return this.drop(order)
    order?.stop.abort(over('stopped'))
    this.note() // the next page does not take it up, however long the engine needs to hear of it
  }

  set(order, fields) {
    const other = fields.stage !== undefined && fields.stage !== order.stage
    Object.assign(order, fields)
    return other ? this.changed() : this.soon()
  }

  // ---- what outlives the page

  note = () => this.wanted.note(this.orders.filter(({ lasts, stop }) => lasts && !stop?.signal.aborted))

  // takeUp goes on with what the page before this one was at, and answers those orders. Where that page ended a while ago, or
  // one after the other ended under the same picture, an order stays with the stage `left` until the person says so.
  async takeUp() {
    const { orders, when } = await this.wanted.read()
    const now = Date.now() - when < MOMENT
    const goes = []
    const news = []
    for (const { stage, ...wanted } of orders) {
      const made = this.library.drawings.find(({ id }) => id === wanted.id)?.pictures ?? []
      const order = { ...wanted, n: Math.max(wanted.n, ...made.map(({ n }) => n + 1)), refs: made.map((picture) => refOf(wanted, picture)) }
      if (order.n > order.count) continue // its last picture was kept
      const known = stage === 'left'
      if (!known && stage !== 'waits') order.tries++
      if (!known && now && order.tries <= TRIES) {
        goes.push(order)
        continue
      }
      this.orders.push({ ...order, stage: 'left', lasts: true })
      if (!known) news.push(order)
    }
    if (news.length) this.sayLeft(news)
    if (!goes.length) this.changed()
    return goes.map((order) => this.order(order, { lasts: true }))
  }

  sayLeft([{ words, tries }, ...more]) {
    const title = more.length ? `${more.length + 1} drawings are not done` : `“${titleOf(words, 40)}” is not done`
    const why = tries > TRIES ? 'The page that draws ended at it more than once: this computer may have too little memory for it.' : 'The window that drew went away.'
    this.bridge.ui.toast({ title, description: `${why} In Imagine, Go on draws the rest.`, lamp: 'amber' }).catch(() => {})
  }

  // goOn draws what is left of an order.
  goOn(id) {
    const left = this.orders.find((one) => one.id === id && one.stage === 'left')
    if (!left) return null
    this.orders = this.orders.filter((one) => one !== left)
    return this.order({ ...left, tries: 0 }, { lasts: true })
  }

  async work(order) {
    const { signal } = order.stop
    if (signal.aborted) return this.ended(order)
    clearTimeout(this.resting)
    const notes = setInterval(this.note, NOTED)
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
      clearInterval(notes)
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
          marks[how.stage] ??= performance.now()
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
    order.tries = 0
    this.changed()
  }

  async becomes({ id, n }, step, picture) {
    const own = await canvasOf(picture)
    this.show({ id, n, step, src: await addressOf(await fileOf(own, 'webp').catch(() => fileOf(own, 'png'))) })
  }

  // paced keeps how long the engine took, so that the page can say how long a drawing will take: seconds to read the model,
  // whether it reads it for all new words (turns), and seconds for a million pixels.
  async paced(engine, { width, height }, marks, { turns }) {
    const now = performance.now()
    const begins = marks.draws ?? now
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
