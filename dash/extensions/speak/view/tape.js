// tape.js: a sound that is a file: one of the project's, or the sample of a voice. One plays at a time.
export class Tape {
  // tell is told whenever another plays or none any more.
  constructor({ tell = () => {}, fail = () => {}, audio = () => new Audio() } = {}) {
    Object.assign(this, { tell, fail, audio })
    this.id = null // what plays
    this.element = null
  }

  async play(id, address) {
    this.stop(false)
    const element = this.audio()
    Object.assign(element, { src: address, onended: () => this.element === element && this.stop() })
    this.id = id
    this.element = element
    this.tell()
    try {
      await element.play()
    } catch (error) {
      if (this.element !== element || error.name === 'AbortError') return
      this.stop()
      this.fail(error.name === 'NotAllowedError' ? new Error('The browser lets nothing be heard before you have clicked in the app once') : new Error('This sound cannot be played'))
    }
  }

  stop(tell = true) {
    const { element } = this
    if (!element) return
    element.onended = null
    element.pause()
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
