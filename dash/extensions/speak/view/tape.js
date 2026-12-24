// tape.js: a sound that is a file: one of the project's, one that a commit holds, or the sample of a voice. One plays at a
// time.
import { Players } from '../~kit/sound.js'
import { refused } from './speaker.js'

export class Tape {
  // tell is told whenever another plays or none any more, fail of what cannot be, with its id. players are the elements that
  // play: one for a tape.
  constructor({ tell = () => {}, fail = () => {}, players = new Players({ most: 1 }) } = {}) {
    Object.assign(this, { tell, fail, players })
    this.id = null // what plays
    this.element = null
    this.made = null // the address of a sound that is on no server, for as long as it plays
    this.turns = 0 // the element that plays one sound plays the next one too: this says for which of them it was asked
  }

  // play lets a sound be heard. from is its address, or a function that reads it first and answers a Blob.
  async play(id, from) {
    this.stop(false)
    const { turns } = this
    const element = this.players.take()
    element.onended = () => this.stop()
    this.id = id
    this.element = element
    this.tell()
    try {
      const file = typeof from === 'function' ? await from() : null
      if (turns !== this.turns) return
      this.made = file && URL.createObjectURL(file)
      element.src = this.made ?? from
      await element.play()
    } catch (error) {
      if (turns !== this.turns || error.name === 'AbortError') return
      this.stop()
      this.fail(refused(error) ?? (error.kind ? error : new Error('This sound cannot be played')), id)
    }
  }

  stop(tell = true) {
    const { element, made } = this
    if (!element) return
    this.turns++
    this.players.give(element)
    if (made) URL.revokeObjectURL(made)
    Object.assign(this, { id: null, element: null, made: null })
    if (tell) this.tell()
  }

  toggle(id, from) {
    if (this.id === id) this.stop()
    else this.play(id, from)
  }

  // share is how much of it was heard, 0 to 1.
  get share() {
    const { element } = this
    return element?.duration ? element.currentTime / element.duration : 0
  }
}
