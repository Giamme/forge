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
//
// Nobody can press anything in a background page, so there Safari never lets a sound be heard. The app's own page plays
// them for it, with the capability sound: new AppPlayers(forge), with the same take and give.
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

export class AppPlayers {
  constructor(bridge) {
    this.bridge = bridge
    this.heard = new Map() // the id of a sound that plays -> its player
    bridge.on('sound.over', ({ id }) => {
      const player = this.heard.get(id)
      this.heard.delete(id)
      player?.onended?.()
    })
  }

  take() {
    return new AppPlayer(this)
  }

  give(player) {
    player.onended = null
    player.pause()
  }
}

// An AppPlayer is as much of an <audio> element as a sound needs that is heard once, from its beginning, at its own speed.
class AppPlayer {
  constructor(players) {
    Object.assign(this, { players, src: '', onended: null, id: null })
    this.stops = 0
  }

  async play() {
    const { bridge, heard } = this.players
    const { stops } = this
    const data = await (await fetch(this.src)).arrayBuffer()
    if (stops !== this.stops) throw new DOMException('It was stopped before it began.', 'AbortError')
    const { id, refused } = await bridge.sound.play({ data }, { transfer: [data] })
    if (refused) throw new DOMException('Nobody has pressed anything in the app yet.', 'NotAllowedError')
    if (stops !== this.stops) {
      bridge.sound.stop({ id })
      throw new DOMException('It was stopped before it began.', 'AbortError')
    }
    this.id = id
    heard.set(id, this)
  }

  pause() {
    this.stops++
    const { bridge, heard } = this.players
    if (heard.delete(this.id)) bridge.sound.stop({ id: this.id })
  }
}
