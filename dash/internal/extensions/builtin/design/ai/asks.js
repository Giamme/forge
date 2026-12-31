// asks.js: a question to the person before an AI's tool does what is theirs to say yes to, such as deleting a board that they
// made. The background page answers the tools and nobody sees it, so a page of Design that is before the person asks for it, in
// the app's own dialog.
const ASK = 'design.ask'
const HEARD = 'design.heard'
const GO = 'design.go'
const SAID = 'design.said'
const WAITS = 800 // ms that a page has to say that it is there
const PATIENCE = 105_000 // ms that the person has: the app gives a tool of the background page two minutes in all

// asking is for the background page: const ask = asking(forge). ask(call, question) answers whether the person said yes, and fails
// where nobody could be asked. question is {project, title, text, confirm, danger}.
export function asking(bridge) {
  const open = new Map()
  bridge.on('bus.message', ({ topic, data }) => {
    if (topic === HEARD) open.get(data?.id)?.heard(data.page)
    if (topic === SAID) open.get(data?.id)?.said(data.yes)
  })
  return (call, question) => {
    const id = crypto.randomUUID()
    return new Promise((done, failed) => {
      const nobody = () => failed(new Error(`Nobody could be asked: ${question.title} The user has no page of Design before them. Ask them here in the chat to open Design, and call again once they say yes; or tell them how to do it there.`))
      let timer = setTimeout(nobody, WAITS)
      let page = null
      open.set(id, {
        heard: (from) => {
          if (page) return
          page = from
          clearTimeout(timer)
          timer = setTimeout(() => failed(new Error('The user has not answered yet, and nothing was done. Ask them here in the chat, and call again once they say yes.')), PATIENCE)
          call.bus.send({ topic: GO, data: { id, page } }).catch(nobody)
        },
        said: (yes) => (clearTimeout(timer), done(yes)),
      })
      call.bus.send({ topic: ASK, data: { id, question } }).catch(nobody)
    }).finally(() => open.delete(id))
  }
}

// asked is for the page: isFree(question) says whether the person can be asked there now.
export function asked(bridge, hello, isFree) {
  const me = crypto.randomUUID()
  const known = new Map()
  let { visible = true } = hello
  bridge.on('visible.changed', (now) => (visible = now.visible))
  bridge.on('bus.message', async ({ topic, data }) => {
    if (topic === ASK && visible && isFree(data.question)) {
      known.set(data.id, data.question)
      bridge.bus.send({ topic: HEARD, data: { id: data.id, page: me } }).catch(() => {}) // the panel is closing
    }
    if (topic !== GO || !known.has(data.id)) return
    const { title, text, confirm, danger } = known.get(data.id)
    known.delete(data.id)
    if (data.page !== me) return
    const began = Date.now()
    const { confirmed } = await bridge.ui.confirm({ title, text, confirm, danger }).catch(() => ({ confirmed: false }))
    if (confirmed && Date.now() - began > PATIENCE) {
      // It was told by then that nobody answered.
      bridge.ui.toast({ title: 'Nothing was done: the AI did not wait that long', description: 'Tell it to ask again.', lamp: 'amber' }).catch(() => {})
      return
    }
    bridge.bus.send({ topic: SAID, data: { id: data.id, yes: !!confirmed } }).catch(() => {})
  })
}
