// tracing.js: the tracer in a thread of its own, for a page that asks again and again while a hand is on a setting: only
// the newest order counts, and one that is long at work is given up for it.
const LONG = 400 // ms

export class Tracing {
  // start gives a worker that runs trace/worker.js; tell hears how far the newest order is: (stage, share).
  constructor(start, tell = () => {}) {
    this.start = start
    this.tell = tell
    this.worker = null
    this.given = null // the pixels that it has
    this.order = null // the newest: {id, done, wrong}
    this.since = 0 // since when it is at work, on whichever order
    this.last = 0
  }

  // trace answers what trace.js makes of a picture's pixels, or null when a newer order took its place.
  trace(pixels, settings) {
    this.order?.done(null)
    if (this.since && performance.now() - this.since > LONG) this.end()
    this.worker ??= this.begin()
    this.since ||= performance.now()
    const id = ++this.last
    this.worker.postMessage({ id, settings, ...(this.given === pixels ? {} : { pixels: { width: pixels.width, height: pixels.height, data: pixels.data } }) })
    this.given = pixels
    return new Promise((done, wrong) => {
      this.order = { id, done, wrong }
    })
  }

  stop() {
    this.order?.done(null)
    if (this.since) this.end()
  }

  begin() {
    const worker = this.start()
    worker.onmessage = ({ data: { id, stage, share, done, wrong } }) => {
      const { order } = this
      const mine = order?.id === id
      if (stage) return void (mine && this.tell(stage, share))
      if (!done && wrong === undefined) return // a newer one is in its place
      this.since = mine ? 0 : performance.now()
      if (!mine) return
      this.order = null
      if (done) order.done(done)
      else order.wrong(new Error(wrong))
    }
    worker.onerror = () => {
      const { order } = this
      this.end()
      order?.wrong(new Error('The tracer does not start in this window'))
    }
    return worker
  }

  end() {
    this.worker?.terminate()
    Object.assign(this, { worker: null, given: null, order: null, since: 0 })
  }
}
