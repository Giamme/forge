// asks.js: what a person asked their AI to draw, on the page that makes drawings from words: the words, how many ideas,
// and where they go. The AI gives a request's id with what it draws (ai/tools.js), and so its results stand under the
// words they came from.
const PLACE = { key: 'asks', scope: 'project' }
const MOST = 40

// A request is {id, when, words, many, folder, like (made one of the drawings there), size (px, or null), of ({id, title},
// the result that is to be drawn again), after (the picture that it is drawn after: {path} of the project's, or {name,
// address} of a small copy)}.
export class Asks {
  constructor(bridge) {
    this.bridge = bridge
    this.list = []
  }

  async load() {
    const { found, value } = await this.bridge.store.get(PLACE)
    this.list = found && Array.isArray(value) ? value : []
    return this.list
  }

  async keep(list) {
    this.list = list.slice(0, MOST)
    await this.bridge.store.set({ ...PLACE, value: this.list })
  }

  // add puts a request before all others. Its id is short: the person reads it in the chat.
  async add(ask) {
    await this.load()
    let id
    do id = Math.random().toString(36).slice(2, 6).padEnd(4, 'x')
    while (this.list.some((one) => one.id === id))
    const made = { id, when: Date.now(), ...ask }
    await this.keep([made, ...this.list])
    return made
  }

  async remove(id) {
    await this.load()
    await this.keep(this.list.filter((one) => one.id !== id))
  }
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
