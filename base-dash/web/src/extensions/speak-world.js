// speak-world.js: the app around Speak, for its tests: a project's files and store, the voices' model, jobs, notices and
// runs, and voices that hum, a tenth of a second for each word.
import { MODEL, RATE } from '../../../extensions/speak/engine/about.js'
import { sayAs } from '../../../extensions/speak/engine/words.js'
import { fakeBridge } from './fake-bridge.js'

const WORD = 0.1 // seconds

class Humming {
  constructor(guesses) {
    this.guesses = guesses // words whose sound it has to guess
    this.said = []
    this.wrong = null // what goes wrong with it
    this.hold = null // a promise that every text waits for
  }

  async say(text, voice, { signal, piece }) {
    this.said.push(`${voice}: ${text}`)
    await this.hold
    if (signal?.aborted) throw Object.assign(new Error('Nobody waits for it any more'), { kind: 'cancelled' })
    if (this.wrong) throw new Error(this.wrong)
    const marks = [...text.matchAll(/\S+/g)].map(({ 0: word, index }, i) => ({ at: index, end: index + word.length, from: i * WORD, to: (i + 1) * WORD }))
    piece({ samples: new Int16Array(Math.round(marks.length * WORD * RATE)).fill(1000), marks })
  }

  async reads(text, _voice, { words }) {
    return { text: sayAs(words)(text), guessed: this.guesses.filter((word) => new RegExp(`\\b${word}\\b`).test(text) && !Object.hasOwn(words, word)) }
  }
}

export function speakWorld(files = {}, { state = 'ready', guesses = [], runs = {} } = {}) {
  const fake = fakeBridge(files, { rooted: true })
  const { bridge } = fake
  const world = { ...fake, engine: new Humming(guesses), toasts: [], jobs: [], state }
  Object.assign(bridge, {
    models: { list: async () => ({ models: [{ id: MODEL, state: world.state, have: 40_000_000, size: 111_000_000 }] }) },
    jobs: {
      start: async ({ text }) => ({ id: world.jobs.push({ text, done: 0, over: false }) }),
      progress: async ({ id, done }) => void (world.jobs[id - 1].done = done),
      end: async ({ id }) => void (world.jobs[id - 1].over = true),
    },
    runs: { get: async ({ run }) => (runs[run] ? { run: runs[run] } : Promise.reject(new Error('there is no such run'))) },
  })
  bridge.ui.toast = async (toast) => void world.toasts.push(toast)
  // call is what a tool gets beside its input.
  world.call = (by = 'Claude') => {
    const { files: disk, store, project, ui } = bridge
    return { by, signal: new AbortController().signal, files: disk, store, project, ui }
  }
  return world
}
