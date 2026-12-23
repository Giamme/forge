// asks.js: what a person asked their AI to draw, on the page that makes drawings from words: the words, how many ideas,
// and where they go. The AI gives a request's id with what it draws (ai/tools.js), and so its results stand under the
// words they came from.
const PLACE = { key: 'asks', scope: 'project' }
const MOST = 40
const ROOM = 700_000 // characters of the pictures that go with them
const asksIn = (value) => (Array.isArray(value) ? value : [])

// A request is {id, when, words, many, folder, like (made one of the drawings there), size (px, or null), of ({id, title},
// the result that is to be drawn again), after (the picture that it is drawn after: {path} of the project's, or {name,
// address} of a small copy, which an old one has no more)}.
export class Asks {
  constructor(bridge) {
    this.bridge = bridge
    this.list = []
  }

  async load() {
    this.list = asksIn((await this.bridge.store.get(PLACE)).value)
    return this.list
  }

  // change has work answer the list that follows the one there is now, whichever page wrote that.
  async change(work) {
    this.list = await this.bridge.store.update(PLACE, (value) => {
      let room = ROOM
      return work(asksIn(value))
        .slice(0, MOST)
        .map((ask) => (ask.after?.address && (room -= ask.after.address.length) < 0 ? { ...ask, after: { name: ask.after.name } } : ask))
    })
  }

  // add puts a request before all others. Its id is short: the person reads it in the chat.
  async add(ask) {
    let made
    await this.change((list) => {
      let id
      do id = Math.random().toString(36).slice(2, 6).padEnd(4, 'x')
      while (list.some((one) => one.id === id))
      made = { id, when: Date.now(), ...ask }
      return [made, ...list]
    })
    return made
  }

  remove = (id) => this.change((list) => list.filter((one) => one.id !== id))
}

// messageOf is a request as the person says it to their AI; more asks for so many ideas on top of those there.
export function messageOf({ id, words, many, folder, like, size, of, after }, { more = 0 } = {}) {
  const said = words.trim().replace(/[\s.,;:]+$/, '')
  const from = after ? ` after the picture ${after.path ?? `${after.name}, which goes with this message`}` : ''
  const where = [`for ${folder || 'the project’s own folder'}`, like && 'like the others there', size && `${size} × ${size}`].filter(Boolean).join(', ')
  const what = more
    ? `Draw ${more === 1 ? 'one more idea' : `${more} more ideas`} for “${said}”${from}, other ones than are there already, ${where}`
    : of
      ? `Draw “${of.title}” (result ${of.id}) again, ${where}: ${said}`
      : `Draw “${said}”${from}${many > 1 ? `: ${many} different ideas` : ''}, ${where}`
  return `${what}. Request ${id}.`
}
