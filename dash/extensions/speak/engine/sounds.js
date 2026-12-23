// sounds.js: how each line sounds. A line's sound follows from its words, its voice and the project's way to say some of
// them, and from nothing else: it is made when somebody is about to see or hear it, kept while there is room, and made
// again when it is wanted again. So there is no key to make it, and none that is out of date.
import { shape } from '../sound/level.js'
import { RATE } from './about.js'
import { wordsIn } from './words.js'

const ROOM = 45 * 60 * RATE // samples kept: 45 minutes, or 130 MB

// A Sound is {key, pieces: [{samples, marks, from, seconds}], shape: [one number for each 20 ms], seconds, done, wrong}:
// a piece for each sentence, from the first one that is there.
export class Sounds {
  // tell is told of a sound whenever more of it is there. words answers how the project says its words. room is how many
  // samples are kept.
  constructor(engine, { tell = () => {}, words = () => ({}), room = ROOM } = {}) {
    this.engine = engine
    this.room = room
    this.tell = tell
    this.words = words
    this.all = new Map() // key -> Sound, the one used last at the end
    this.wanted = [] // [{key, voice, text, words}], the one to make first at the front
    this.now = null // the one being made: {key, stop}
    this.waits = new Map() // key -> [{resolve, reject}]
  }

  // what is all that decides how a line {voice, text} sounds.
  what({ voice, text }) {
    const words = wordsIn(this.words(), text)
    return { key: JSON.stringify([voice, text, words]), voice, text, words }
  }

  // of answers a line's sound as far as it is there, or null.
  of(line) {
    return this.all.get(this.what(line).key) ?? null
  }

  // want says which lines are to be heard or seen next, the most urgent first. It takes the place of what was wanted
  // before: what is not among them, and what nobody waits for, is not made.
  want(lines) {
    const mine = lines.filter(({ text }) => text.trim()).map((line) => this.what(line))
    const waited = this.wanted.filter(({ key }) => this.waits.has(key) && !mine.some((one) => one.key === key))
    this.wanted = [...waited, ...mine]
    if (this.now && !this.waits.has(this.now.key) && this.wanted[0]?.key !== this.now.key) {
      // One that is still wanted is finished first, unless the person has turned to another.
      if (!this.wanted.some(({ key }) => key === this.now.key) || !this.has(this.wanted[0])) this.now.stop()
    }
    this.go()
  }

  has = ({ key }) => !!this.all.get(key)?.done

  // whole answers a line's sound once all of it is there: before everything else.
  whole(line) {
    const what = this.what(line)
    const there = this.all.get(what.key)
    if (there?.done) return Promise.resolve(this.use(there))
    return new Promise((resolve, reject) => {
      this.waits.set(what.key, [...(this.waits.get(what.key) ?? []), { resolve, reject }])
      const waited = this.wanted.filter(({ key }) => this.waits.has(key) && key !== what.key)
      this.wanted = [...waited, what, ...this.wanted.filter(({ key }) => !this.waits.has(key))]
      if (this.now && !this.waits.has(this.now.key)) this.now.stop()
      this.go()
    })
  }

  // use keeps a sound from being the first to go.
  use(sound) {
    this.all.delete(sound.key)
    this.all.set(sound.key, sound)
    return sound
  }

  async go() {
    if (this.now) return
    const next = this.wanted.find((one) => !this.has(one) && !this.all.get(one.key)?.wrong)
    if (!next) return
    const stop = new AbortController()
    this.now = { key: next.key, stop: () => stop.abort() }
    const sound = { key: next.key, pieces: [], shape: [], seconds: 0, done: false, wrong: null }
    this.all.set(next.key, sound)
    try {
      await this.engine.say(next.text, next.voice, {
        words: next.words,
        signal: stop.signal,
        piece: ({ samples, marks }) => {
          const seconds = samples.length / RATE
          sound.pieces.push({ samples, marks, from: sound.seconds, seconds })
          sound.shape.push(...shape(samples, RATE))
          sound.seconds += seconds
          this.tell(sound)
        },
      })
      sound.done = true
      this.end(sound, null)
    } catch (error) {
      // What was begun is no sound of the line: it is made anew.
      if (error.kind === 'cancelled') this.all.delete(next.key)
      else {
        sound.wrong = error.message
        this.end(sound, error)
      }
    }
    this.now = null
    this.tidy()
    this.tell(sound)
    this.go()
  }

  end(sound, error) {
    const waits = this.waits.get(sound.key) ?? []
    this.waits.delete(sound.key)
    for (const { resolve, reject } of waits) error ? reject(error) : resolve(sound)
  }

  // again forgets what went wrong, so that it is tried once more.
  again() {
    for (const [key, sound] of this.all) if (sound.wrong) this.all.delete(key)
    this.go()
  }

  // tidy lets go of what was used longest ago and is not wanted now, once there is too much.
  tidy() {
    const size = ({ pieces }) => pieces.reduce((n, { samples }) => n + samples.length, 0)
    let all = [...this.all.values()].reduce((n, sound) => n + size(sound), 0)
    for (const [key, sound] of this.all) {
      if (all <= this.room) break
      if (this.wanted.some((one) => one.key === key)) continue
      all -= size(sound)
      this.all.delete(key)
    }
  }
}
