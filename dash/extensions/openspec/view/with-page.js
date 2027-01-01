// with-page.js: a panel beside the OpenSpec page, and how it speaks with that. The page has all that is known of a change: the
// panel shows what it hears over the bus, in this window alone, and says what is pressed in it. view/telling.js is the page's
// side of it.
import { html, nothing } from '../~kit/html.js'
import { key } from './bits.js'

const PATIENCE = 2500 // ms in which a page of the app answers, when there is one

export class WithPage {
  // topic is the one under which the page tells this panel.
  constructor({ forge, topic, draw }) {
    Object.assign(this, { forge, topic, draw })
    this.told = null // what the page says, undefined while nobody answers
    this.busy = null // what was pressed last, until it is done
    this.asks = new Map()
    this.n = 0
  }

  // ask has the page say how it is.
  async ask() {
    const project = (await this.forge.project.get())?.id ?? null
    if (project !== this.project) this.told = null
    this.project = project
    this.draw()
    this.tell('tell')
    clearTimeout(this.late)
    this.late = setTimeout(() => {
      if (this.told !== null) return
      this.told = undefined
      this.draw()
    }, PATIENCE)
  }
  // heard is a message of the bus.
  heard({ topic, data }) {
    if (topic === 'did') this.did(data)
    else if (topic === this.topic && data.project === this.project) this.hears(data)
  }

  tell(does, more) {
    const ask = `${this.topic} ${++this.n}`
    this.forge.bus.send({ topic: 'page', data: { project: this.project, change: this.told?.change?.name, does, ask, ...more }, here: true }).catch(() => {})
    return ask
  }
  // does has the page do something, and answers with what came of it.
  does(does, more) {
    return new Promise((done) => {
      const ask = this.tell(does, more)
      const timer = setTimeout(() => this.did({ ask, trouble: 'The OpenSpec page does not answer. Open it, and try again.' }), 20_000)
      this.asks.set(ask, (data) => (clearTimeout(timer), done(data)))
    })
  }
  did(data) {
    this.asks.get(data?.ask)?.(data)
    this.asks.delete(data?.ask)
  }
  fail = (says, title = 'That did not work') => this.forge.ui.toast({ title, description: says, lamp: 'red' }).catch(() => {})
  // press does something, with all keys off until it is done. It answers whether it was.
  async press(does, more, title) {
    if (this.busy) return null
    this.busy = does
    this.draw()
    const answer = await this.does(does, more)
    this.busy = null
    this.draw()
    if (answer.trouble) this.fail(answer.trouble, title)
    return answer.trouble ? null : answer
  }

  // noPage stands in the panel while no page answers. says is what it is for.
  noPage = (says) => nothingIn(says, key('Open the page', () => this.forge.ui.open({ panel: 'openspec' }), { icon: 'scroll-text' }))
}

export const nothingIn = (says, keys = nothing) => html`<div class="nothing"><p>${says}</p>${keys}</div>`
