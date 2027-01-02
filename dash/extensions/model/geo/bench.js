// bench.js: has bodies joined and made beside the page (worker.js), one after the other. While a hand moves a part, a newer
// order for the same object takes the place of one that has not begun: what is on its way is always the last that counts.
import { materialsIn } from './build.js'
import { linear, PLAIN } from '../doc/looks.js'

// ms that one of them may take before the others go on without it: a body of a million faces with many changes takes a minute on
// a slow machine.
const LONGEST = 240_000

export const dropped = () => Object.assign(new Error('a newer one took its place'), { name: 'AbortError' })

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
    const colours = { '': linear(PLAIN.color) }
    for (const name of materialsIn(tree)) colours[name] = linear(materials[name]?.color ?? PLAIN.color)
    return this.ask(tree.name, { tree, colours }, 'this join takes too long: give its parts less detail, or make it of fewer')
  }

  // make makes a body with all that is done to it: see make.js. name is the object it is of.
  make(name, order) {
    return this.ask(`${name}\n`, { order }, 'what is done to it takes too long: have it work on fewer faces')
  }

  // measure says how good a light mesh is over its sculpt, as flow/measure.js has it: light is its body, packed, parts the bodies
  // of the sculpt as a change gets them (packedIn in build.js), and mirror the axes that its other side was made across.
  measure(name, { light, parts, mirror }) {
    return this.ask(`${name}\nmeasured`, { light, parts, mirror }, 'its sculpt takes too long to look at')
  }

  ask(name, order, late) {
    this.drop((one) => one.name === name)
    return new Promise((done, wrong) => {
      this.orders.set(++this.last, { name, order, late, done, wrong })
      if (this.orders.size === 1) this.next()
    })
  }

  // drop gives up those orders that are asked for, of all that have not begun.
  drop(isThat) {
    for (const [id, one] of [...this.orders].slice(1)) {
      if (!isThat(one)) continue
      this.orders.delete(id)
      one.wrong(dropped())
    }
  }

  next() {
    clearTimeout(this.timer)
    if (!this.orders.size) return
    const [[id, { order, late }]] = this.orders
    this.worker ??= this.begin()
    this.worker.postMessage({ id, ...order })
    this.timer = setTimeout(() => this.end(id, Object.assign(new Error(late), { late: true })), LONGEST)
  }

  begin() {
    const worker = this.start()
    worker.onmessage = ({ data: { id, mesh, made, wrong } }) => {
      const one = this.orders.get(id)
      if (!one) return
      this.orders.delete(id)
      if (wrong === undefined) one.done(made ?? mesh)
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
