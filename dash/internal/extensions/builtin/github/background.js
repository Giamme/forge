// The page of GitHub that runs while nobody has it open. It answers the AI's tools ("tools" in the manifest), and
// says what the app's own panels show of GitHub: the pull request of a run, the issue of a finding. What is changed in
// one of the other pages shows there at once.
import { forge } from './~kit/forge-kit.js'
import { Readers } from './ai/reader.js'
import { Screen } from './ai/screen.js'
import { toolsOf } from './ai/tools.js'
import { findingsSay, runsSay } from './hub/marks.js'

const { read_only: readOnly } = await forge.hello
const readers = new Readers()

forge.tools.handle(toolsOf(readers, new Screen(forge)))

const onRuns = (say) => async (rows, call) => (await runsSay(await readers.of(call), rows)).map(say)
const onFindings = (say) => async (rows, call) => (await findingsSay(await readers.of(call), rows, { readOnly })).map(say)
const key = ({ mark, may }) => (mark ? { ...mark, title: `Open ${mark.title}` } : may && !readOnly ? { text: 'Open a pull request', title: 'Open a pull request with this run’s work' } : null)
forge.pieces.handle({
  pull: onRuns(({ mark }) => mark),
  run: onRuns(key),
  'run-entry': onRuns(key),
  'run-section': onRuns(({ mark }) => (mark ? {} : null)),
  file: onFindings(({ mark, may }) => (may && !mark ? {} : null)),
  issue: onFindings(({ mark }) => mark),
})
forge.on('bus.message', ({ topic }) => {
  if (topic !== 'changed') return
  readers.forget()
  forge.pieces.changed({}).catch(() => {})
})
