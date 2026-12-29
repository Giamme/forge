// engine.js: the voices as a page has them: a thread with the model in it (worker.js), which is started when somebody
// first speaks and ends when nobody has for a while, so that the memory it takes is given back.
import { MODEL } from './about.js'

const REST = 5 * 60_000 // ms

const cancelled = () => Object.assign(new Error('Nobody waits for it any more'), { kind: 'cancelled' })

export class Engine {
  // tell is told whenever `state` changed: away, opening (the model is being read, two seconds or so) or ready.
  constructor(bridge, { rest = REST, tell = () => {} } = {}) {
    this.bridge = bridge
    this.rest = rest
    this.tell = tell
    this.state = 'away'
    this.worker = null
    this.calls = new Map() // id -> {resolve, reject, piece}
    this.last = 0
  }

  // open has the thread there. It fails where the model is not on this computer yet.
  open() {
    clearTimeout(this.timer)
    this.opened ??= this.start().catch((error) => {
      this.close()
      throw error
    })
    return this.opened
  }

  async start() {
    this.turn('opening')
    const { files, file } = await this.bridge.models.open(MODEL)
    const worker = this.bridge.worker('./engine/worker.js', { name: 'voices' })
    this.worker = worker
    worker.onmessage = ({ data }) => this.hear(data)
    worker.onerror = (event) => this.fail(new Error(event.message || 'The voices stopped'))
    worker.postMessage({ open: Object.fromEntries(files.map((path) => [path, file(path)])) })
  }

  turn(state) {
    if (this.state === state) return
    this.state = state
    this.tell(state)
  }

  hear({ id, piece, done, wrong }) {
    if (id === undefined) return this.fail(new Error(wrong))
    this.turn('ready')
    const call = this.calls.get(id)
    if (!call) return undefined
    if (piece) return call.piece?.(piece)
    this.calls.delete(id)
    if (wrong) call.reject(new Error(wrong))
    else call.resolve(done)
    return this.settle()
  }

  fail(error) {
    const waiting = [...this.calls.values()]
    this.calls.clear()
    this.close()
    for (const { reject } of waiting) reject(error)
  }

  async ask(what, fields, { signal, piece } = {}) {
    await this.open()
    if (signal?.aborted) {
      this.settle()
      throw cancelled()
    }
    const id = ++this.last
    return new Promise((resolve, reject) => {
      this.calls.set(id, { resolve, reject, piece })
      signal?.addEventListener('abort', () => {
        if (!this.calls.delete(id)) return
        this.worker?.postMessage({ stop: id })
        reject(cancelled())
        this.settle()
      }, { once: true })
      this.worker.postMessage({ [what]: { id, ...fields } })
    })
  }

  // say speaks a text: piece is given {samples, marks} for each sentence, as in voice.js, once it is there.
  say(text, voice, { words = {}, signal, piece }) {
    return this.ask('say', { text, voice, words }, { signal, piece })
  }

  // reads answers how a text is read out: {text, guessed: [the words that are in no list]}.
  reads(text, voice, { words = {}, signal } = {}) {
    return this.ask('reads', { text, voice, words }, { signal })
  }

  // settle lets the thread go once nobody has asked for anything for a while.
  settle() {
    clearTimeout(this.timer)
    if (!this.calls.size) this.timer = setTimeout(() => this.close(), this.rest)
  }

  close() {
    clearTimeout(this.timer)
    this.worker?.terminate()
    this.worker = null
    this.opened = null
    this.turn('away')
  }
}
