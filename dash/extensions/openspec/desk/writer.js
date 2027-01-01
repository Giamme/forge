// writer.js: what the Writer is at, the agent of this extension's chat: in which of its talks a change is written, what it
// asks, and which talks it answers now. The extension's store keeps that for the project, for the page and the background
// page both add to it.
const PLACE = { key: 'writer', scope: 'project' }
const SOON = 6000 // ms in which it begins with what it was sent, where nothing is in the way
const KEPT = 200 // talks, and questions, of which the oldest go first
const fresh = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

const isMap = (value) => !!value && typeof value === 'object' && !Array.isArray(value)
const last = (map) => Object.fromEntries(Object.entries(map).slice(-KEPT))

// keptIn is what the store has, without what is no such thing:
//   talks   {change: {talk, sure}}: sure says that the Writer wrote to the change in that talk; else somebody spoke there
//           while they had the change before them
//   asks    [{id, talk, change, at, questions: [{question, about, spec, options: [{title, about}]}], done}]: done is when it
//           was answered, 0 while it waits
//   begun   {talk: {words, at}}: talks about a change that has no name yet
const keptIn = (value) => ({
  talks: isMap(value?.talks) ? { ...value.talks } : {},
  asks: Array.isArray(value?.asks) ? value.asks.filter((ask) => ask?.talk && Array.isArray(ask.questions)).map((ask) => ({ ...ask })) : [],
  begun: isMap(value?.begun) ? { ...value.begun } : {},
})

export class Writer {
  constructor(forge) {
    this.forge = forge
    Object.assign(this, keptIn(null))
    this.going = new Map() // talk -> when its turn began
    this.over = new Map() // talk -> when its turn was heard to end
    this.sent = null // {change, timer}: a change that it was just sent something about
  }

  async read() {
    Object.assign(this, keptIn((await this.forge.store.get(PLACE)).value))
  }

  // change has work change what is kept, as it is by then. work answers false where there is nothing to do.
  async change(work) {
    const value = await this.forge.store.update(PLACE, (there) => {
      const kept = keptIn(there)
      if (work(kept) === false) return undefined
      return { talks: last(kept.talks), asks: kept.asks.slice(-KEPT), begun: last(kept.begun) }
    })
    Object.assign(this, keptIn(value))
  }

  // ---- what belongs to what

  talkOf = (change) => this.talks[change]?.talk ?? null
  changeOf = (talk) => Object.keys(this.talks).findLast((change) => this.talks[change].talk === talk) ?? null
  // known are all talks that belong to something.
  get known() {
    return new Set([...Object.values(this.talks).map(({ talk }) => talk), ...Object.keys(this.begun)])
  }
  // isSure says that it wrote to some change in a talk.
  isSure = (talk) => Object.values(this.talks).some((one) => one.talk === talk && one.sure)
  // asksOf are the questions about a change that wait for an answer, and askedOf the one before them that was answered.
  isOf = (change) => (ask) => (ask.change ? ask.change === change : ask.talk === this.talkOf(change))
  asksOf = (change) => this.asks.filter((ask) => !ask.done && this.isOf(change)(ask))
  answeredOf = (change) => this.asks.findLast((ask) => ask.done && this.isOf(change)(ask)) ?? null

  // on is what it is at with a change: {talk, asks, works}.
  on(change) {
    const talk = this.talkOf(change)
    return { talk, asks: this.asksOf(change), works: (!!talk && this.going.has(talk)) || this.sent?.change === change }
  }
  // wasSent says that something about a change is on its way to it: it is at work on that from now on. over hears of it where
  // it did not begin.
  wasSent(change, over) {
    this.endSent()
    this.sent = { change, timer: setTimeout(() => (this.endSent(), over()), SOON) }
  }
  endSent() {
    clearTimeout(this.sent?.timer)
    this.sent = null
  }

  // unnamed is how a talk stands about a change that has no name yet: {talk, words, asks, works}. open are those in which
  // the Writer answers, or asks something.
  unnamed = ({ talk, words }) => ({ talk, words, asks: this.asks.filter((ask) => ask.talk === talk && !ask.done), works: this.going.has(talk) })
  get open() {
    return Object.entries(this.begun).map(([talk, { words }]) => this.unnamed({ talk, words })).filter(({ asks, works }) => asks.length || works)
  }

  // ---- what is new

  // tie notes in which talk a change is written. What was only taken for it, as the page showed it then, gives way.
  tie(change, talk, { sure = true } = {}) {
    return this.change((kept) => {
      const was = kept.talks[change]
      if (was?.talk === talk && (was.sure || !sure)) return false
      for (const [other, one] of Object.entries(kept.talks)) if (other === change || (one.talk === talk && !one.sure)) delete kept.talks[other]
      kept.talks[change] = { talk, sure }
      delete kept.begun[talk]
      for (const ask of kept.asks) if (ask.talk === talk && !ask.change && sure) ask.change = change
      return true
    })
  }

  // forget is for a change that begins: what was said and asked about one of that name before, which is gone, is not about it.
  forget = (change) =>
    this.change((kept) => {
      const asks = kept.asks.filter((ask) => ask.change === change && !ask.done)
      if (!asks.length && !kept.talks[change]) return false
      for (const ask of asks) ask.done = Date.now()
      return delete kept.talks[change]
    })

  begin = (talk, words) => this.change((kept) => void (kept.begun[talk] = { words: words.trim().slice(0, 400), at: Date.now() }))

  ask = ({ talk, change, questions }) => this.change((kept) => void kept.asks.push({ id: fresh(), talk, change, at: Date.now(), questions, done: 0 }))

  // again asks something anew that was answered, and leave takes a question away that nobody wants to answer.
  again = (id) => this.change((kept) => void kept.asks.filter((ask) => ask.id === id).forEach((ask) => Object.assign(ask, { done: 0, at: Date.now() })))
  leave = (id) => this.change((kept) => void kept.asks.filter((ask) => ask.id === id).forEach((ask) => (ask.done = Date.now())))

  // heard is for news of a talk, chat.changed: the Writer began to answer there, or ended. What it had asked before was
  // answered then: at is the second in which its turn began, and it may have asked something else by the time this is heard.
  async heard({ talk, running, at }) {
    if (!running) {
      this.going.delete(talk)
      this.over.set(talk, Date.now())
      this.endSent()
      return
    }
    this.going.set(talk, at)
    const before = Math.max(at, this.over.get(talk) ?? 0)
    const close = (kept) => {
      const own = kept.asks.filter((ask) => ask.talk === talk && !ask.done && ask.at <= before)
      for (const ask of own) ask.done = Math.max(at, 1)
      return own.length > 0
    }
    close(this)
    await this.change(close)
  }
}
