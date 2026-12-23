// speaker.js: what is heard. It plays the lines of a script one after the other, each sentence as soon as its sound is
// there, waits where one is not, and knows which word is being said.
import { Players } from '../~kit/sound.js'
import { RATE } from '../engine/about.js'
import { wav } from '../sound/wav.js'

export const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2]
const AHEAD = 3 // lines after the one that is heard, whose sounds are wanted next
const LAST = 0.05 // seconds at the end of a sound that nobody misses

// refused is what to say where the browser does not let the page be heard: nobody has pressed anything in it yet.
const SILENT = 'The browser lets nothing be heard before you have clicked in this page once'
export const refused = ({ name }) => (name === 'NotAllowedError' ? Object.assign(new Error(SILENT), { refused: true }) : null)

export class Speaker {
  // tell is told whenever something else is heard, or nothing any more; fail of what cannot be. players are the elements
  // that play: two for a speaker.
  constructor(sounds, { tell = () => {}, fail = () => {}, players = new Players({ most: 2 }) } = {}) {
    Object.assign(this, { sounds, tell, fail, players })
    this.rate = 1 // for the listener alone: the sound itself has the speed that the voice has
    this.state = 'still' // or plays, waits (for a sound that is not there yet), paused
    this.lines = () => [] // the lines as they are now: somebody may change them while they are heard
    // The line that is said, {line, sound, piece, at, heard, over}: at is where to begin in it, heard that some of it is
    // heard by now, over that all of it was said.
    this.now = null
    this.playing = null // {element, piece, address, offset}: offset is where in the piece it began
    this.next = null // the same for the piece after it, which is made ready
  }

  // play begins with one of the lines, some seconds into it. A line is {id, voice, text, pause}; until is the id of the last
  // one to play.
  play(lines, { id, at = 0, until = null } = {}) {
    this.quiet()
    this.lines = typeof lines === 'function' ? lines : () => lines
    this.until = until
    const line = this.lines().find((one) => id === undefined || one.id === id)
    if (line) this.begin(line, at)
    else this.stop()
  }

  begin(line, at = 0) {
    this.now = { line, sound: null, piece: 0, at, heard: false, over: false }
    this.state = 'waits'
    this.tell()
    return this.say()
  }

  // say plays the piece that is next, once it is there.
  async say() {
    const { now, sounds } = this
    if (!now || this.state === 'paused') return
    const sound = sounds.of(now.line) ?? now.sound
    now.sound = sound
    if (sound?.wrong) {
      this.stop()
      this.fail(new Error(sound.wrong))
      return
    }
    if (now.at && sound) {
      // It begins somewhere inside the line.
      const found = sound.pieces.findIndex(({ from, seconds }) => now.at < from + seconds)
      if (found < 0 && !sound.done) return
      now.piece = found < 0 ? sound.pieces.length : found
    }
    const piece = sound?.pieces[now.piece]
    if (!piece) {
      if (sound?.done) this.end()
      else this.turn('waits')
      return
    }
    const offset = now.at ? Math.max(0, now.at - piece.from) : 0
    now.at = 0
    const one = this.next?.piece === piece ? this.next : this.ready(piece)
    this.next = null
    this.playing = one
    one.offset = offset
    const { element } = one
    // Where to begin is told once the browser knows the sound. Told before, it often stands still there in WebKit, which
    // draws forge's own window on Linux.
    const begin = () => (element.currentTime = offset)
    Object.assign(element, { playbackRate: this.rate, preservesPitch: true, onended: () => this.playing === one && this.said(one), onloadedmetadata: offset ? begin : null })
    if (offset && element.readyState !== 0) begin()
    this.turn('plays')
    try {
      await element.play()
    } catch (error) {
      if (this.playing !== one || error.name === 'AbortError') return
      this.turn('paused')
      this.fail(refused(error) ?? error)
      return
    }
    if (this.playing !== one) return
    const after = sound.pieces[now.piece + 1]
    if (after) this.next = this.ready(after)
    if (now.heard) return
    now.heard = true
    this.tell()
  }

  ready(piece) {
    const address = URL.createObjectURL(new Blob([wav(piece.samples, RATE)], { type: 'audio/wav' }))
    const element = this.players.take()
    element.preload = 'auto'
    element.onloadedmetadata = null // of a sound before that was let go of early
    element.src = address
    return { element, piece, address, offset: 0 }
  }

  drop(one) {
    if (!one) return
    this.players.give(one.element)
    URL.revokeObjectURL(one.address)
  }

  // said goes on after a piece: with the next one of the line, or with the line after it.
  said(one) {
    this.drop(one)
    this.playing = null
    this.now.piece++
    this.say()
  }

  // end is the end of a line: after its pause comes the next one.
  end() {
    const { now } = this
    now.over = true
    const all = this.lines()
    const i = all.findIndex(({ id }) => id === now.line.id)
    if (now.line.id === this.until || (i >= 0 && i === all.length - 1) || !all.length) {
      this.stop()
      return
    }
    this.turn('plays')
    this.timer = setTimeout(() => this.onward(), (now.line.pause * 1000) / this.rate)
  }

  onward() {
    const all = this.lines()
    const i = all.findIndex(({ id }) => id === this.now.line.id)
    // Where the line is gone meanwhile, nobody knows what comes after it.
    if (i < 0 || !all[i + 1]) this.stop()
    else this.begin(all[i + 1])
  }

  turn(state) {
    if (this.state === state) return
    this.state = state
    this.tell()
  }

  // came is told that there is more of a sound.
  came() {
    if (this.state === 'waits' && !this.playing) this.say()
    else if (this.playing && !this.next) {
      const after = this.now.sound.pieces[this.now.piece + 1]
      if (after) this.next = this.ready(after)
    }
  }

  pause() {
    if (this.state === 'still' || this.state === 'paused') return
    clearTimeout(this.timer)
    this.playing?.element.pause()
    this.turn('paused')
  }

  // resume goes on where it was paused.
  resume() {
    if (this.state !== 'paused') return
    if (this.now.over) {
      this.state = 'plays'
      this.onward()
    } else if (this.playing) {
      const { element } = this.playing
      this.turn('plays')
      // Paused in its last moment, a sound goes on to its end in WebKit on Linux, but never says that it is over.
      if (element.duration - element.currentTime < LAST) this.said(this.playing)
      else element.play().catch(() => this.turn('paused'))
    } else {
      this.state = 'waits'
      this.tell()
      this.say()
    }
  }

  // quiet lets go of what plays, and stop of the whole of it.
  quiet() {
    clearTimeout(this.timer)
    this.drop(this.playing)
    this.drop(this.next)
    this.playing = null
    this.next = null
  }

  stop() {
    this.quiet()
    this.now = null
    this.turn('still')
  }

  speed(rate) {
    this.rate = rate
    if (this.playing) this.playing.element.playbackRate = rate
    this.tell()
  }

  // runs says that something is heard, or will be as soon as its sound is there.
  get runs() {
    return this.state === 'plays' || this.state === 'waits'
  }

  // place is where it is: {id, at}, at in seconds from the line's first word; null when nothing is heard.
  get place() {
    const { now, playing } = this
    if (!now) return null
    const at = playing ? playing.piece.from + this.time : now.at || (now.sound?.pieces[now.piece - 1] ? now.sound.pieces[now.piece - 1].from + now.sound.pieces[now.piece - 1].seconds : 0)
    return { id: now.line.id, at }
  }

  // time is how far the piece is that plays: where it is to begin, until the browser knows it.
  get time() {
    const { element, offset } = this.playing
    return element.readyState === 0 ? offset : element.currentTime
  }

  // word is the mark of the word that is being said, {at, end} in the line's text, or null between two.
  get word() {
    const { playing } = this
    if (!playing) return null
    const { time } = this
    const { marks } = playing.piece
    // Between two words the one before still counts: the eye would only see it flicker.
    return marks.findLast(({ from }) => from <= time + 0.02) ?? null
  }

  // ahead are the lines whose sounds are wanted first: the one that is heard, and some after it.
  ahead() {
    const { now } = this
    if (!now) return []
    const all = this.lines()
    const i = all.findIndex(({ id }) => id === now.line.id)
    return [now.line, ...(i < 0 ? [] : all.slice(i + 1, i + 1 + AHEAD))]
  }
}
