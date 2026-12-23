// crier.js: Forge says something by itself: that a run has ended, that one waits for somebody, what an AI has to tell. Only
// what the person switched on is said, one thing after the other, and never over something they are listening to.
import { MODEL } from '../engine/about.js'
import { Sounds } from '../engine/sounds.js'
import { Speaker } from '../view/speaker.js'
import { EVENTS } from './news.js'
import { readAloud } from './settings.js'

const PAUSE = 0.8 // seconds between two things
const LISTENS = 300 // ms that Speak's page has to say that something is heard there
const AGAIN = 2000 // ms after which it is asked again
const STALE = 10 * 60_000 // ms after which nobody wants to hear it any more

const wait = (ms) => new Promise((done) => setTimeout(done, ms))

export class Crier {
  constructor(bridge, engine, { audio } = {}) {
    this.bridge = bridge
    this.lines = [] // what is to be said: {id, voice, text, pause, tell}
    this.last = 0
    this.waits = null // asks: Speak's page is being asked, or later: something is heard there
    this.sounds = new Sounds(engine, { tell: () => this.speaker.came() })
    this.speaker = new Speaker(this.sounds, { tell: () => this.turned(), fail: (error) => this.end(/clicked/.test(error.message) ? 'still' : 'wrong'), audio })
    this.asks = new Map() // a question's number -> what takes the page's answer
    bridge.on('bus.message', ({ topic, data }) => topic === 'listens' && this.asks.get(data?.ask)?.(true))
  }

  // event is something that happened to a run.
  async event(name, data) {
    const now = await readAloud(this.bridge.store)
    if (!now.ended && !now.needs) return undefined
    const said = data.run ? await this.bridge.runs.get({ run: data.run }).catch(() => null) : null // it is gone already
    const { kind, text } = EVENTS[name](data, said?.run && typeof said.run === 'object' ? said.run : said)
    return this.cry(kind, text)
  }

  // cry says a text, where the person wants to hear things of its kind. It answers as soon as that is heard: said, or later
  // where they are listening to something, or why it is not: off (not wanted), away (no voices here), still (the browser
  // lets nothing be heard yet) or wrong.
  async cry(kind, text, { voice } = {}) {
    const now = await readAloud(this.bridge.store)
    if (!now[kind]) return 'off'
    const { models } = await this.bridge.models.list()
    if (models.find(({ id }) => id === MODEL)?.state !== 'ready') return 'away'
    return new Promise((tell) => {
      this.lines.push({ id: `cry${++this.last}`, voice: voice ?? now.voice, text, pause: PAUSE, tell })
      this.sounds.want(this.lines)
      this.go()
    })
  }

  // go begins, once nothing is heard on Speak's page.
  async go() {
    const later = () => this.lines.forEach(({ tell }) => tell('later'))
    if (this.waits === 'later') later()
    if (this.waits || this.speaker.state !== 'still') return
    this.waits = 'asks'
    const since = Date.now()
    while (await this.listens()) {
      this.waits = 'later'
      later()
      if (Date.now() - since > STALE) this.lines = []
      if (!this.lines.length) break
      await wait(AGAIN)
    }
    this.waits = null
    if (this.lines.length) this.speaker.play(() => this.lines)
  }

  listens() {
    const ask = ++this.last
    return new Promise((resolve) => {
      const done = (answer) => {
        this.asks.delete(ask)
        resolve(answer)
      }
      this.asks.set(ask, done)
      this.bridge.bus.send({ topic: 'listens?', data: { ask } }).catch(() => done(false)) // no page of Speak is open
      wait(LISTENS).then(() => done(false))
    })
  }

  // turned is told whenever another thing is heard, or nothing any more.
  turned() {
    const { speaker, sounds } = this
    if (speaker.now?.heard) speaker.now.line.tell('said')
    if (speaker.state !== 'still') sounds.want(speaker.ahead())
    // Whoever stopped it says why right after.
    else queueMicrotask(() => this.end('said'))
  }

  // end lets go of what is to be said: all of it was, or nothing can be.
  end(how) {
    const { lines } = this
    this.lines = []
    if (this.speaker.state !== 'still') this.speaker.stop()
    for (const { tell } of lines) tell(how)
  }
}
