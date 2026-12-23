// aside.js: the work on a drawing that takes a while (work.js), done beside the page so that it stays quick: what was
// asked for first comes first. Where there is no other thread, as in a tool's page, it is done here.
import { Drawing } from './drawing.js'
import * as work from './work.js'
import { walk } from './xml.js'

const LONGEST = 30_000 // ms one order may take before the others go on without it

export class Aside {
  // start gives a worker that runs worker.js.
  constructor(start = null) {
    this.start = start
    this.worker = null
    this.orders = new Map() // id -> {what, order, done, wrong}, the one at work first
    this.last = 0
    this.timer = 0
  }

  look = (text, name, { only } = {}) => this.run('look', { text, name, only })

  // tidy answers what tidy.js does, {drawing, saved, did}: an element that is still there keeps its key.
  async tidy(drawing, settings) {
    const { text, from, ...rest } = await this.run('tidy', { text: drawing.text, ...settings })
    const keys = [...drawing.elements.keys()]
    let place = 0
    return { ...rest, drawing: new Drawing(text, (next) => next.root && walk(next.root, (node) => void (node.key = keys[from[place++]]))) }
  }

  async run(what, order) {
    if (!this.start) return work[what](order)
    this.worker ??= this.begin()
    return new Promise((done, wrong) => {
      this.orders.set(++this.last, { what, order, done, wrong })
      this.worker.postMessage({ id: this.last, what, order })
      if (this.orders.size === 1) this.watch()
    })
  }

  begin() {
    const worker = this.start()
    worker.onmessage = ({ data: { id, done, wrong } }) => {
      const one = this.orders.get(id)
      this.orders.delete(id)
      this.watch()
      if (wrong === undefined) one.done(done)
      else one.wrong(new Error(wrong))
    }
    // One that does not come up leaves its orders to the page.
    worker.onerror = () => {
      const { orders } = this
      this.end()
      this.start = null
      this.orders = new Map()
      for (const { what, order, done, wrong } of orders.values()) this.run(what, order).then(done, wrong)
    }
    return worker
  }

  // watch ends an order that takes too long, and has another worker go on with the rest.
  watch() {
    clearTimeout(this.timer)
    if (!this.orders.size) return
    this.timer = setTimeout(() => {
      const [[id, { wrong }]] = this.orders
      this.orders.delete(id)
      this.end()
      if (this.orders.size) this.worker = this.begin()
      for (const [id, { what, order }] of this.orders) this.worker.postMessage({ id, what, order })
      this.watch()
      wrong(new Error('This drawing is too large to be looked over'))
    }, LONGEST)
  }

  end() {
    clearTimeout(this.timer)
    this.worker?.terminate()
    this.worker = null
  }
}
