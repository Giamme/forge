// The page of CI that runs while nobody has it open. It answers the AI's tools ("tools" in the manifest), says what the
// app's own panels show of the checks, and has the bell tell of runs that ended.
import { forge } from './~kit/forge-kit.js'
import { Readers } from './ai/reader.js'
import { Screen } from './ai/screen.js'
import { toolsOf } from './ai/tools.js'
import { Bell, IDLE } from './hub/bell.js'
import { checksOf, mainOf, markOf } from './hub/marks.js'
import { upper } from './hub/words.js'

const { settings } = await forge.hello
const readers = new Readers()

forge.tools.handle(toolsOf(readers, new Screen(forge)))

// ---- what the app's own panels show

const onRuns = (say) => async (rows, call) => (await checksOf(await readers.of(call), rows)).map(say)
const changed = () => forge.pieces.changed({}).catch(() => {})
forge.pieces.handle({
  checks: onRuns(markOf),
  run: onRuns((checks) => {
    const mark = markOf(checks)
    return mark && { ...mark, text: upper(mark.text), title: `Open the checks of ${mark.title}` }
  }),
  'run-section': onRuns((checks) => (checks ? {} : null)),
  'project-section': async (rows, call) => {
    const main = await mainOf(await readers.of(call))
    return rows.map(() => (main ? {} : null))
  },
})

// ---- the bell

const bell = new Bell({ notify: forge.ui.notify, changed })
let { tell } = settings
let timer = 0
let round = 0
const soon = (ms) => {
  clearTimeout(timer)
  timer = setTimeout(look, ms)
}
async function look() {
  const mine = ++round
  const next = await readers.of(forge).then((reader) => bell.look(reader, tell)).catch(() => IDLE) // no project, or GitHub did not answer
  if (mine === round) soon(next)
}

forge.on('settings.changed', (now) => {
  tell = now.settings.tell
  soon(1000)
})
forge.on('project.changed', () => soon(3000))
forge.on('store.changed', ({ key }) => key === 'followed' && soon(1000))
// Something was started, cancelled or run again in the page: GitHub takes a moment until it shows.
forge.on('bus.message', ({ topic }) => {
  if (topic !== 'changed') return
  readers.forget()
  changed()
  soon(5000)
})
soon(3000)
