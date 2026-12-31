// bench.js: the check of a board with no app: `forge dash board check --full` opens bench.html in a browser that nobody sees and
// serves it these files and the board's (dash/internal/boards/bench.go). It looks at all that the pane of the app looks at, by the
// same rules and in the same words, and tells the program what it found.
import { Desk } from './ai/desk.js'
import { inAll } from './ai/review.js'
import { folderBridge } from './doc/folder.js'

const here = new URL('.', location.href)
const { searchParams: asked } = new URL(location.href)

const tell = (said) => fetch(new URL('~told', here), { method: 'POST', body: JSON.stringify(said) })
const broke = (error) => tell({ error: error?.message ?? String(error) })
addEventListener('error', ({ error, message }) => broke(error ?? message))
addEventListener('unhandledrejection', ({ reason }) => broke(reason))

const name = asked.get('board')
const kept = new Map(asked.has('system-only') ? [[`only:${name}`, true]] : [])
const call = { ...folderBridge(here, kept), by: 'forge dash board check' }
await tell(await new Desk(document.body).on(call, name, inAll))
