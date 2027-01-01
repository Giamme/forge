// room.js: where the small model works, for the studio's page and for the AI's tools alike: on the page that runs unseen,
// because only a page is given the graphics card, not a thread of its own. The model is read when it is wanted, draws one
// picture after the other, and gives the card's memory back once nobody wanted anything for a while.
import { regain } from '../~kit/card.js'
import { soon } from '../view/soon.js'
import { MODEL, whyNot } from './about.js'
import { open as openModel } from './open.js'
import { see } from './see.js'
import { finished, loops } from './text.js'
import { inWords, Told } from './wrong.js'

const REST = 5 * 60_000 // ms
const OFTEN = 350 // ms between two times that it tells how far it is
const EACH = 50 // tokens after which it looks whether the model goes round in circles
const STOPPED = { text: null, tokens: 0, seconds: 0, why: 'stopped' } // before its turn came
const OVER = new Error('Nobody wants the drawing any more.')

export class Room {
  // tell is told of what it is at whenever that changed: see `now`.
  constructor(bridge, { tell = () => {}, open = openModel, look = see, again = regain } = {}) {
    Object.assign(this, { bridge, open, look, again })
    // What it is at: {id, name, from (the picture's path or name), stage: reads (the model, with a share from 0 to 1) |
    // looks | draws, text, tokens, speed (tokens a second)}, or null.
    this.now = null
    this.model = null
    this.line = Promise.resolve()
    this.soon = soon(() => tell(this.now), OFTEN)
    this.tell = () => tell(this.now)
  }

  // stands says how the window is for the model: {card (its name), why (it cannot run here, or null)}.
  async stands() {
    const device = await this.bridge.models.device()
    if (!device.gpu) await this.again() // it may have been taken away while the model rested
    return { card: device.name ?? '', why: whyNot(device) }
  }

  // missing says why it cannot draw now, or null: the window's fault, or the model is not on this computer yet.
  async missing() {
    const { why } = await this.stands()
    if (why) return `The small model cannot run here. ${why}`
    const { models: all } = await this.bridge.models.list()
    const { state } = all.find(({ id }) => id === MODEL) ?? {}
    if (state === 'ready') return null
    return state === 'getting' || state === 'waiting' ? 'The small model is still on its way to this computer.' : 'The small model is not on this computer: the user gets it in SVG Studio, under Drawn by.'
  }

  // draw answers the drawing of a picture, {bitmap, width, height}, once it is its turn: {text, tokens, seconds, why}. why
  // says what ended it before the model did: stopped (by the signal), late (at `until`, a time as performance.now() has it)
  // or loops. After the first two there may be no text yet. One that is stopped before its turn ends at once. With said, the
  // tokens of a drawing that was not done, the model goes on with that one. far hears after each token how far it is: {said,
  // text, seconds}.
  draw(picture, how = {}) {
    let begun = false
    const run = this.line.then(() => ((begun = true), this.work(picture, how)))
    this.line = run.catch(() => {})
    const early = new Promise((end) => how.signal?.addEventListener('abort', () => begun || end(STOPPED), { once: true }))
    return Promise.race([run, early])
  }

  set(fields) {
    const other = fields.stage !== undefined && fields.stage !== this.now?.stage
    this.now = { ...this.now, ...fields }
    if (other) this.tell()
    else this.soon()
  }

  async work(picture, { id = null, name = '', from = name, freedom = 0, said: before = [], far = () => {}, signal, until = Infinity } = {}) {
    if (signal?.aborted) return STOPPED
    const began = performance.now()
    clearTimeout(this.rest)
    this.now = { id, name, from, text: '', tokens: 0 }
    const job = await this.job(name)
    const stop = AbortSignal.any([signal, job.signal].filter(Boolean))
    const over = () => (stop.aborted ? 'stopped' : performance.now() > until ? 'late' : null)
    const seconds = () => (performance.now() - began) / 1000
    // What the model is at before it draws. Once nobody wants the drawing any more it leaves off there.
    const at = (stage, share) => {
      if (over()) throw OVER
      this.set({ stage, share })
      job.progress(share < 1 ? share : undefined, stage === 'reads' ? 'Reading the model' : 'Looking at the picture')
    }
    try {
      if (!this.model) {
        at('reads', 0)
        this.model = await this.open(this.bridge, at)
      }
      at('looks')
      const spell = this.model.spelling.reader()
      const said = [...before]
      let [text, why, since] = [said.map((token) => spell(token)).join(''), null, 0]
      for await (const token of this.model.write(this.look(picture), { freedom, said: before, at, signal: stop })) {
        since ||= performance.now()
        text += spell(token)
        said.push(token)
        const tokens = said.length
        this.set({ stage: 'draws', text, tokens, speed: (tokens - before.length - 1) / ((performance.now() - since) / 1000) || 0 })
        job.progress(undefined, `${tokens.toLocaleString('en')} tokens`)
        far({ said, text, seconds: seconds() })
        why = over() ?? (tokens % EACH === 0 && loops(text) ? 'loops' : null)
        if (why || text.endsWith('</svg>')) break
      }
      const drawing = finished(text, picture)
      if (!drawing && why !== 'stopped' && why !== 'late') throw new Told('The model drew nothing of this picture. Some freedom may help it.')
      return { text: drawing, tokens: said.length, seconds: seconds(), why }
    } catch (error) {
      if (error === OVER) return { text: null, tokens: 0, seconds: seconds(), why: over() }
      const gone = !(error instanceof Told) && !!(await this.model?.gaveUp())
      // What failed on the card may have left it in any state: next time it begins anew.
      await this.close()
      if (gone) await this.again()
      throw inWords(error, gone)
    } finally {
      this.now = null
      this.tell()
      job.end()
      this.rest = setTimeout(() => this.close(), REST)
    }
  }

  // job is the drawing in the app's status bar, with a key that stops it. The bar holds one at a time: where another is
  // there already, this one goes on unseen.
  async job(name) {
    const { jobs } = this.bridge
    const stop = new AbortController()
    const job = { signal: stop.signal, progress: () => {}, end: () => {} }
    const id = await jobs.start({ title: `Drawing ${name}`.slice(0, 80) }).then((one) => one.id, () => null)
    if (id === null) return job
    const hear = this.bridge.on('jobs.stop', (one) => one.id === id && stop.abort())
    let said = null
    const say = soon(() => said && jobs.progress({ id, ...said }).catch(() => {}), OFTEN)
    return Object.assign(job, {
      progress: (done, text) => ((said = { done, text }), say()),
      end: () => {
        said = null
        hear()
        jobs.end({ id }).catch(() => {}) // the page is going away
      },
    })
  }

  // close gives the graphics card its memory back.
  async close() {
    const { model } = this
    this.model = null
    await model?.close().catch(() => {}) // the card is gone already
  }
}
