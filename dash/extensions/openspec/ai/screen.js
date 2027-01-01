// screen.js: the page as the person has it before them, for the background page that answers an AI. It is asked over the
// bus, and only a page that shows answers: while it is closed, nobody does.
const WAIT = 700 // ms

export class Screen {
  // host is forge of the background page.
  constructor(host) {
    this.host = host
    this.asked = new Map() // an ask's number -> what takes its answer
    this.n = 0
    host.on('bus.message', ({ topic, data }) => topic === 'here' && this.asked.get(data?.ask)?.(data))
  }

  ask(topic, data) {
    const ask = `${++this.n}`
    return new Promise((resolve) => {
      const done = (answer) => {
        clearTimeout(timer)
        this.asked.delete(ask)
        resolve(answer)
      }
      const timer = setTimeout(() => done(null), WAIT)
      this.asked.set(ask, done)
      this.host.bus.send({ topic, data: { ...data, ask } }).catch(() => done(null)) // no page is there
    })
  }

  // where says in words what the person has before them, or null.
  async where({ id }) {
    return (await this.ask('where', { project: id }))?.words ?? null
  }

  // show brings something before the person (goTo in main.js), and answers whether they see it. With the page closed, or
  // while they write in it, the app leaves them a notice with a key that opens it there.
  async show(call, { id }, what) {
    if ((await this.ask('show', { project: id, what }))?.shown) return true
    await call.ui.open({ panel: 'openspec', context: what }).catch(() => {}) // the app shows no window
    return false
  }
}
