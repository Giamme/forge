// background.js: what the pages of an extension ask of its background page, and what that tells them. The background page
// ("background" in the manifest) runs in one window of the app only, often another than the one a page is in. It can start
// later than a page, and goes on in another window when its own is closed. So a question goes to every window, and is asked
// again when a background page opens: import { Background, answers } from './~kit/background.js'.
//
//   // the background page
//   const tell = answers(forge, { draw: async ({ words }) => (await picture(words)).path })
//   tell({ at: 'a kettle' })
//
//   // any other page
//   const background = new Background(forge, { told: ({ at }) => show(at) })
//   const path = await background.ask('draw', { words: 'a kettle' })
//
// What goes to and fro is JSON, 300,000 characters at most. A picture or a sound goes as a file: with the capability
// own-files the page puts it in ~own, and names it in its question.
const TOPIC = 'background'
const PATIENCE = 30_000 // ms until a question is heard: when the app has just started, there may be no background page yet
const KNOWN = 200 // the questions that a background page remembers: one that is asked again is answered once
const SILENT = 'The part of this extension that runs unseen does not answer. Load the window of the app again.'

// answers has the background page answer the others. can holds what it does for them, by name: what such a function
// answers goes back to the page that asked, and so does an error. It answers tell(data), for what every page should hear.
export function answers(bridge, can) {
  const send = (data) => bridge.bus.send({ topic: TOPIC, data })
  const say = (data) => void send(data).catch(() => {}) // the window is closing
  const known = []
  bridge.on('bus.message', async ({ topic, data }) => {
    if (topic !== TOPIC || !data.ask) return
    const { ask, from, call } = data
    if (known.includes(`${from} ${call}`)) return
    known.push(`${from} ${call}`)
    if (known.length > KNOWN) known.shift()
    say({ to: from, call, heard: true })
    try {
      if (!Object.hasOwn(can, ask)) throw new Error(`The background page has no answer to “${ask}”.`)
      const value = await can[ask](data.data)
      await send({ to: from, call, value })
    } catch (error) {
      say({ to: from, call, wrong: { message: error.message, kind: error.kind } })
    }
  })
  say({ opened: true })
  return (data) => say({ told: data })
}

// Background is the background page as every other page has it.
export class Background {
  // told hears what it tells every page. opened is called when one has just started: what the last one was at ended with it,
  // but for what this page has no answer to yet, which it is asked again.
  constructor(bridge, { told = () => {}, opened = () => {}, patience = PATIENCE } = {}) {
    Object.assign(this, { bridge, patience })
    this.from = crypto.randomUUID()
    this.count = 0
    this.calls = new Map() // a question's number -> {send, heard, done, failed}
    bridge.on('bus.message', ({ topic, data }) => {
      if (topic !== TOPIC) return
      if (data.opened) {
        for (const one of this.calls.values()) one.send()
        opened()
      } else if ('told' in data) told(data.told)
      else if (data.to === this.from) this.hear(data)
    })
  }

  hear({ call, heard, value, wrong }) {
    const one = this.calls.get(call)
    if (!one) return
    if (heard) return one.heard()
    if (wrong) one.failed(Object.assign(new Error(wrong.message), { kind: wrong.kind }))
    else one.done(value)
  }

  // ask answers what the background page answers, however long that takes it. Where none hears the question in time, it
  // rejects with the kind silent.
  ask(what, data = {}) {
    const call = ++this.count
    return new Promise((done, failed) => {
      const over = () => (clearTimeout(timer), this.calls.delete(call))
      const one = {
        send: () => this.bridge.bus.send({ topic: TOPIC, data: { ask: what, from: this.from, call, data } }).catch(one.failed),
        heard: () => clearTimeout(timer),
        done: (value) => (over(), done(value)),
        failed: (error) => (over(), failed(error)),
      }
      const timer = setTimeout(() => one.failed(Object.assign(new Error(SILENT), { kind: 'silent' })), this.patience)
      this.calls.set(call, one)
      one.send()
    })
  }
}
