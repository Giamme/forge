// aside.js: what takes long when a file is read is done beside the page, in a thread of its own (worker.js), so that the
// page stays at hand. work.js has what can be done there.
import { WORK } from './work.js'

export class Aside {
  // start gives a worker that runs worker.js. Without one, or where none comes up, the work is done here.
  constructor(start = null) {
    this.start = start
    this.worker = null
    this.orders = new Map() // id -> { kind, what, done, wrong }
    this.last = 0
  }

  // ask has one of WORK done, and answers what came of it.
  ask(kind, what) {
    return new Promise((done, wrong) => {
      const id = ++this.last
      this.orders.set(id, { kind, what, done, wrong })
      if (!this.start) return this.here(id)
      this.worker ??= this.begin()
      this.worker.postMessage({ id, kind, what })
    })
  }

  begin() {
    const worker = this.start()
    worker.onmessage = ({ data: { id, made, wrong } }) => {
      const order = this.orders.get(id)
      this.orders.delete(id)
      if (wrong === undefined) order?.done(made)
      else order?.wrong(new Error(wrong))
    }
    worker.onerror = () => {
      this.end()
      this.start = null
      for (const id of this.orders.keys()) this.here(id)
    }
    return worker
  }

  async here(id) {
    const { kind, what, done, wrong } = this.orders.get(id)
    this.orders.delete(id)
    try {
      done((await WORK[kind](what)).made)
    } catch (error) {
      wrong(error)
    }
  }

  // end lets the thread go.
  end() {
    this.worker?.terminate()
    this.worker = null
  }
}
