// worker.js: a thread that reads projects beside the pages (aside.js). It is told {id, what, order} and answers
// {id, done} or {id, wrong}; {id, stop} says that nobody waits for it any more. What it needs of the app it asks the
// page for: {id, ask, path, args}, answered with {ask, done} or {ask, wrong}.
import { Desk, tell } from './desk.js'
import { Git } from './read/git.js'
import { lookAll } from './read/scan.js'

const STATES = 3 // the desk here holds: of commits that follow one another each is asked for twice

const questions = new Map()
const orders = new Map()
let last = 0
let own = null // {of, desk}: the project told of last

// bridge is the app's bridge, as the page that gave an order has it.
const bridge = (id, path = '') =>
  new Proxy(() => {}, {
    get: (_, name) => (name === 'then' ? undefined : bridge(id, path ? `${path}.${name}` : name)),
    apply: (_, _this, args) =>
      new Promise((done, wrong) => {
        questions.set(++last, { done, wrong })
        postMessage({ id, ask: last, path, args })
      }),
  })

const WORK = {
  // look says what some files hold: [[blob, [what each of its paths says]]].
  async look(files, { bridge, signal }) {
    const all = []
    await lookAll({ git: new Git(bridge), files, say: (blob, said) => all.push([blob, said]), signal })
    return all
  },

  // told says what two states differ in, in a few words.
  async told({ of, book, pair }, { bridge, signal }) {
    if (own?.of !== of) {
      own = { of, desk: new Desk(bridge, { states: STATES }) }
      // What is read is kept by the page.
      own.desk.keep.held = true
    }
    const { desk } = own
    desk.lend(bridge)
    desk.book.data = book
    return tell(desk.atlas(await desk.between({ ...pair, signal })))
  },
}

addEventListener('message', async ({ data: { id, what, order, stop, ask, done, wrong } }) => {
  if (ask) {
    const one = questions.get(ask)
    questions.delete(ask)
    if (wrong) one.wrong(Object.assign(new Error(wrong.message), { kind: wrong.kind }))
    else one.done(done)
    return
  }
  if (stop) return void orders.get(id)?.abort()
  const abort = new AbortController()
  orders.set(id, abort)
  try {
    postMessage({ id, done: await WORK[what](order, { bridge: bridge(id), signal: abort.signal }) })
  } catch (error) {
    postMessage({ id, wrong: { message: String(error?.message ?? error), kind: error?.kind } })
  } finally {
    orders.delete(id)
  }
})
