// sound.js: the elements that play a sound. Safari, and forge's own window on Linux, let a page be heard only through an
// element that was loaded while somebody pressed something in the page, and the press is long over once a file has come or
// a voice has spoken its first sentence. So a few elements are there from the start, are loaded at a press, and play one
// sound after the other: import { Players } from './~kit/sound.js'.
//
//   const players = new Players()       // as the page starts, before anybody presses anything
//   const element = players.take()      // one for each sound that plays or is made ready
//   element.src = address
//   await element.play()                // NotAllowedError: nobody has pressed anything in this page yet
//   players.give(element)               // once it is over, for the next one
const PRESSES = ['click', 'keydown']

export class Players {
  // most is how many sounds there are at once. audio makes an element, page is where presses are heard.
  constructor({ most = 4, audio = () => new Audio(), page = document } = {}) {
    this.audio = audio
    this.free = Array.from({ length: most }, audio)
    const loaded = new WeakSet()
    const pressed = () => {
      if (navigator.userActivation?.isActive === false) return // Escape, or Shift alone, is no press to a browser
      for (const element of this.free) {
        if (loaded.has(element)) continue
        loaded.add(element)
        element.load()
      }
    }
    for (const name of PRESSES) page.addEventListener(name, pressed, true)
  }

  take() {
    return this.free.pop() ?? this.audio()
  }

  // give stops the element's sound, if it still plays, and keeps the element.
  give(element) {
    element.onended = null
    element.pause()
    element.removeAttribute('src')
    this.free.push(element)
  }
}
