// show.js: an AI has a person see something (docs/extensions.md, "What an AI shows"). Its tool is answered by the
// background page, and a page that the person looks at goes there at once. Where there is none, or they are at work in it,
// the tool goes on to ui.open, which gives them a key for it.

const SHOW = 'kit.show'
const SHOWN = 'kit.shown'
const WAITS = 700 // ms that the pages have to say that one of them shows it
const FIRST = 120 // ms in which a page that has it open says so, before one that would have to open it does

// showing is for the background page: const shown = showing(forge). Then shown(call, what) brings something before the
// person, and answers whether a page did. what is the extension's own to say, as JSON.
export function showing(bridge) {
  const asked = new Map()
  bridge.on('bus.message', ({ topic, data }) => topic === SHOWN && asked.get(data.ask)?.(true))
  return (call, what) => {
    const ask = crypto.randomUUID()
    return new Promise((done) => {
      asked.set(ask, done)
      setTimeout(done, WAITS, false)
      call.bus.send({ topic: SHOW, data: { ask, what } }).catch(() => done(false))
    }).finally(() => asked.delete(ask))
  }
}

// shows is for the page. hello is what forge.hello answered, and on says how it shows things:
//
//   has(what)    whether it is open here
//   takes(what)  whether the page would open it
//   show(what)   brings it before the person
//
// The first two say no while the person is at work in the page: what they are at stays before them. A page that is not in
// sight is not asked.
export function shows(bridge, hello, on) {
  let { visible = true } = hello
  const waits = new Map() // what a page that has it open would answer, by the ask
  bridge.on('visible.changed', (now) => (visible = now.visible))
  bridge.on('bus.message', async ({ topic, data }) => {
    if (topic === SHOWN) waits.get(data.ask)?.(true)
    if (topic !== SHOW || !visible) return
    const { ask, what } = data
    if (!on.has(what)) {
      if (!on.takes(what)) return
      const other = await new Promise((done) => {
        waits.set(ask, done)
        setTimeout(done, FIRST, false)
      })
      waits.delete(ask)
      if (other || !visible || !on.takes(what)) return
    }
    bridge.bus.send({ topic: SHOWN, data: { ask } }).catch(() => {}) // the panel is closing
    on.show(what)
  })
}
