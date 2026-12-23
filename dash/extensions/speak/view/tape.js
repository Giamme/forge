// tape.js: a sound that is a file: one of the project's, or the sample of a voice. One plays at a time.
import { Players } from '../~kit/sound.js'
import { refused } from './speaker.js'

export class Tape {
  // tell is told whenever another plays or none any more. players are the elements that play: one for a tape.
  constructor({ tell = () => {}, fail = () => {}, players = new Players({ most: 1 }) } = {}) {
    Object.assign(this, { tell, fail, players })
    this.id = null // what plays
    this.element = null
  }

  async play(id, address) {
    this.stop(false)
    const element = this.players.take()
    Object.assign(element, { src: address, onended: () => this.element === element && this.stop() })
    this.id = id
    this.element = element
    this.tell()
    try {
      await element.play()
    } catch (error) {
      if (this.element !== element || error.name === 'AbortError') return
      this.stop()
      this.fail(refused(error) ?? new Error('This sound cannot be played'))
    }
  }

  stop(tell = true) {
    const { element } = this
    if (!element) return
    this.players.give(element)
    this.element = null
    this.id = null
    if (tell) this.tell()
  }

  toggle(id, address) {
    if (this.id === id) this.stop()
    else this.play(id, address)
  }

  // share is how much of it was heard, 0 to 1.
  get share() {
    const { element } = this
    return element?.duration ? element.currentTime / element.duration : 0
  }
}
