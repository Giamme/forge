// __NAME__'s panel: forge's runs, live, drawn with the kit, and the project's recent commits through
// the extension's one declared action. Picking a run picks it in the app.
import { forge } from './~kit/forge-kit.js'

const list = document.getElementById('runs')
const none = document.getElementById('none')
const count = document.getElementById('count')
const read = document.getElementById('read')
const commits = document.getElementById('commits')

// forge's task statuses, as the app's lamps show them.
const DONE = /^(MERGED|PASS|ACCEPTED|NOCHANGES)$/
const BAD = /^(FAIL|ERROR|CONFLICT|TIMEOUT|BLOCKED|BOUNCED|INCOMPLETE|CUTOFF)$/
const WAITING = /^(NEEDS_INPUT|NEEDS_DECISION|EXTERNAL|IMPLEMENTED)$/

// A run's lamp: what its tasks say, the worst first.
function lamp(run) {
  const statuses = run.task_statuses.map((t) => t.status.toUpperCase())
  if (statuses.some((s) => WAITING.test(s))) return 'hollow-red'
  if (statuses.some((s) => BAD.test(s))) return 'red'
  if (statuses.some((s) => s === 'RUNNING')) return 'amber'
  if (statuses.length && statuses.every((s) => DONE.test(s))) return 'green'
  return 'off'
}

function draw(runs) {
  list.items = runs.map((run) => ({
    id: run.key,
    title: run.goal?.split('\n')[0] || run.run_id || run.key,
    meta: `${run.task_statuses.filter((t) => DONE.test(t.status.toUpperCase())).length}/${run.task_count}`,
    lamp: lamp(run),
  }))
  count.textContent = runs.length === 1 ? '1 run' : `${runs.length} runs`
  none.hidden = runs.length > 0
  list.hidden = runs.length === 0
}

// The action "commits" in forge-extension.json: the app runs exactly that command line, in the
// picked project, with the count filled in.
read.addEventListener('click', async () => {
  read.disabled = true
  commits.clear()
  try {
    const { stdout } = await forge.act('commits', { count: '20' })
    commits.append(stdout.trimEnd() || 'No commits.')
  } catch (error) {
    commits.append(`The commits could not be read: ${error.message}`)
  } finally {
    read.disabled = false
  }
})

forge.on('runs.changed', ({ runs }) => runs && draw(runs))
forge.on('selection.changed', ({ run }) => (list.current = run))
list.addEventListener('select', (event) => forge.selection.pick({ run: event.detail.id }))

const { runs } = await forge.runs.list()
draw(runs)
list.current = (await forge.selection.get()).run
await forge.runs.follow()
