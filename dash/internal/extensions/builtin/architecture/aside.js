// aside.js: the reading of a large project, done by threads of its own (worker.js). All pages of an extension share one
// thread, and in some browsers the app does too: what takes seconds there would hold up the map under the hand, and
// what somebody draws elsewhere. A small project is read here, before a thread would be up; and so is any where none
// comes up.
import { batchesOf } from './read/git.js'
import { lookAll } from './read/scan.js'

const HANDS = 2 // threads at most
const EACH = 2 // orders one has at a time: while git answers the one, it reads the other
const LITTLE = 1_000_000 // bytes of files that are not worth a thread
const IDLE = 20_000 // ms without an order, after which the threads go

const ALONE = Symbol('no thread comes up here')

export class Aside {
  // start gives a worker that runs worker.js; null where there is none.
  constructor(start = null, { hands = Math.min(HANDS, Math.max(1, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1)) } = {}) {
    this.start = start
    this.most = hands
    this.hands = [] // {worker, orders: Map(id -> order)}
    this.line = [] // orders nobody is at yet
    this.last = 0
    this.idle = 0
  }

  // looks says what is in some files, as lookAll of scan.js does.
  looks = async ({ git, files, say, signal }) => {
    const here = (some) => lookAll({ git, files: some, say, signal })
    if (!this.start || files.reduce((sum, { size }) => sum + size, 0) < LITTLE) return here(files)
    await Promise.all(
      batchesOf(files).map(async (batch) => {
        const all = await this.run('look', batch, { bridge: git.forge, signal })
        if (all === ALONE) return here(batch)
        for (const [blob, said] of all) say(blob, said)
        return undefined
      }),
    )
    return undefined
  }

  // told is what two states of a desk's project differ in, in a few words; null where no thread comes up. The thread
  // has a desk of its own, which knows the states told last.
  async told(desk, pair, { signal } = {}) {
    if (!this.start) return null
    const said = await this.run('told', { of: (desk.id ??= crypto.randomUUID()), book: desk.book.data, pair }, { bridge: desk.bridge, signal, first: true })
    return said === ALONE ? null : said
  }

  // run has an order done. bridge is what it asks the app through; first: by the first of the threads alone.
  run(what, order, { bridge, signal, first = false }) {
    if (!this.start) return ALONE
    return new Promise((done, wrong) => {
      if (signal?.aborted) return wrong(signal.reason)
      const one = { id: ++this.last, what, order, bridge, done, wrong, first }
      signal?.addEventListener('abort', () => this.drop(one, signal.reason), { once: true })
      this.line.push(one)
      return this.next()
    })
  }
  // drop has nobody go on with an order that is not wanted any more.
  drop(one, reason) {
    const at = this.line.indexOf(one)
    if (at >= 0) this.line.splice(at, 1)
    this.hands.find(({ orders }) => orders.has(one.id))?.worker.postMessage({ id: one.id, stop: true })
    one.wrong(reason)
  }

  // next gives the orders in line to those who have room for one.
  next() {
    clearTimeout(this.idle)
    for (const one of [...this.line]) {
      const hand = this.free(one)
      if (!this.start) return
      if (!hand) continue
      this.line.splice(this.line.indexOf(one), 1)
      hand.orders.set(one.id, one)
      hand.worker.postMessage({ id: one.id, what: one.what, order: one.order })
    }
    if (this.hands.length && this.hands.every(({ orders }) => !orders.size)) this.idle = setTimeout(() => this.end(), IDLE)
  }
  free({ first }) {
    const all = first ? this.hands.slice(0, 1) : this.hands
    const [least] = all.toSorted((a, b) => a.orders.size - b.orders.size)
    if (least && !least.orders.size) return least
    if (all.length < (first ? 1 : this.most)) return this.begin()
    return least.orders.size < EACH ? least : null
  }

  begin() {
    try {
      const worker = this.start()
      const hand = { worker, orders: new Map() }
      worker.onmessage = ({ data }) => this.hear(hand, data)
      worker.onerror = (event) => {
        event?.preventDefault?.()
        this.alone()
      }
      this.hands.push(hand)
      return hand
    } catch {
      this.alone()
      return null
    }
  }
  hear(hand, { id, ask, path, args, done, wrong }) {
    const one = hand.orders.get(id)
    if (ask) return this.answer(hand.worker, one.bridge, { ask, path, args })
    hand.orders.delete(id)
    if (wrong) one.wrong(Object.assign(new Error(wrong.message), { kind: wrong.kind }))
    else one.done(done)
    return this.next()
  }
  // answer asks the app what a thread wants to know of it: path is where the call stands in the bridge.
  async answer(worker, bridge, { ask, path, args }) {
    const steps = path.split('.')
    const name = steps.pop()
    try {
      const on = steps.reduce((at, step) => at[step], bridge)
      worker.postMessage({ ask, done: await on[name](...args) })
    } catch (error) {
      worker.postMessage({ ask, wrong: { message: String(error?.message ?? error), kind: error?.kind } })
    }
  }

  // alone leaves all orders to those who gave them.
  alone() {
    const all = [...this.hands.flatMap(({ orders }) => [...orders.values()]), ...this.line]
    this.start = null
    this.line = []
    this.end()
    for (const one of all) one.done(ALONE)
  }
  end() {
    clearTimeout(this.idle)
    for (const { worker } of this.hands) worker.terminate()
    this.hands = []
  }
}
