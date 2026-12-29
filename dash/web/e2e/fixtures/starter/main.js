// The starter's panel: forge's runs, live, drawn with the kit. Picking one picks it in the app.
import { forge } from './~kit/forge-kit.js'

const list = document.getElementById('runs')
const none = document.getElementById('none')
const count = document.getElementById('count')

// forge's task words, as the app's lamps show them.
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

forge.on('runs.changed', ({ runs }) => runs && draw(runs))
forge.on('selection.changed', ({ run }) => (list.current = run))
list.addEventListener('select', (event) => forge.selection.pick({ run: event.detail.id }))

const { runs } = await forge.runs.list()
draw(runs)
list.current = (await forge.selection.get()).run
await forge.runs.follow()
window.starterReady = true

// forge's run events, as they come (Contract 5); the e2e pass reads them here.
window.runEvents = []
for (const name of ['task.needs_you', 'run.ended']) forge.on(name, (event) => window.runEvents.push(event))
window.catchUp = async () => (await forge.runs.events({ after: 0 })).events.map((e) => e.event)

// The starter's two actions (Contract 3): a read answers at once, a change asks the user first.
window.actRead = () => forge.act('version')
window.actChange = () => forge.act('init', { name: 'demo' })

// The network (Contract 3): a host off the list is refused; the listed one does not exist, so a
// request to it fails after the broker put the secret in; a change asks first. The secret never shows.
window.fetchOff = () => forge.net.fetch({ url: 'https://127.0.0.1/' }).then((r) => ({ result: r }), (e) => ({ kind: e.kind, message: e.message }))
window.fetchListed = () =>
  forge.net.fetch({ url: 'https://forge-e2e.invalid/x', secret: 'token' }).then((r) => ({ result: r }), (e) => ({ kind: e.kind, message: e.message }))
window.fetchChange = () =>
  forge.net.fetch({ url: 'https://forge-e2e.invalid/x', method: 'POST', body: '{"a":1}' }).then((r) => ({ result: r }), (e) => ({ kind: e.kind, message: e.message }))
window.secretsSet = async () => (await forge.secrets.status()).set

// A run control (Contract 5): answering a waiting task asks the user first, as the app's own command.
window.answerTask = (run, task) =>
  forge.runs.control({ kind: 'control.answer', run, task, text: 'The value date.' }).then((r) => ({ result: r }), (e) => ({ kind: e.kind, message: e.message }))
window.stopRun = (run) => forge.runs.control({ kind: 'control.stop', run }).then((r) => ({ result: r }), (e) => ({ kind: e.kind, message: e.message }))
