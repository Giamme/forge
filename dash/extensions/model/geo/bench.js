// bench.js: has bodies joined beside the page (worker.js), one after the other. While a hand moves a part, a newer
// order for the same object takes the place of one that has not begun: what is on its way is always the last that counts.
import { materialsIn } from './build.js'
import { linear, PLAIN } from '../doc/looks.js'

const LONGEST = 45_000 // ms one join may take before the others go on without it

const dropped = () => Object.assign(new Error('a newer one took its place'), { name: 'AbortError' })

export class Bench {
  // start gives a worker that runs worker.js.
  constructor(start) {
    this.start = start
    this.worker = null
    this.orders = new Map() // id -> { name, order, done, wrong }, the one at work first
    this.last = 0
    this.timer = 0
  }

  // join makes a tree one mesh: see join.js. materials are the scene's.
  join(tree, materials = {}) {
    for (const [id, one] of [...this.orders].slice(1)) {
      if (one.name !== tree.name) continue
      this.orders.delete(id)
      one.wrong(dropped())
    }
    const colours = { '': linear(PLAIN.color) }
    for (const name of materialsIn(tree)) colours[name] = linear(materials[name]?.color ?? PLAIN.color)
    return new Promise((done, wrong) => {
      this.orders.set(++this.last, { name: tree.name, order: { tree, colours }, done, wrong })
      if (this.orders.size === 1) this.next()
    })
  }

  next() {
    clearTimeout(this.timer)
    if (!this.orders.size) return
    const [[id, { order }]] = this.orders
    this.worker ??= this.begin()
    this.worker.postMessage({ id, ...order })
    this.timer = setTimeout(() => this.end(id, new Error('this join takes too long: give its parts less detail, or make it of fewer')), LONGEST)
  }

  begin() {
    const worker = this.start()
    worker.onmessage = ({ data: { id, mesh, wrong } }) => {
      const one = this.orders.get(id)
      if (!one) return
      this.orders.delete(id)
      if (wrong === undefined) one.done(mesh)
      else one.wrong(new Error(wrong))
      this.next()
    }
    worker.onerror = (event) => {
      const [first] = this.orders.keys()
      this.end(first, new Error(event.message || 'joining bodies did not start'))
    }
    return worker
  }

  // end gives one order up, and its worker with it.
  end(id, why) {
    this.worker?.terminate()
    this.worker = null
    const one = this.orders.get(id)
    this.orders.delete(id)
    one?.wrong(why)
    this.next()
  }

  dispose() {
    clearTimeout(this.timer)
    this.worker?.terminate()
    this.worker = null
    for (const one of this.orders.values()) one.wrong(dropped())
    this.orders.clear()
  }
}
