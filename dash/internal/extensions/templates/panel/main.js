// __NAME__'s panel: forge's runs, live, drawn with the kit, and the project's last commits through the
// extension's two declared actions. Picking a run picks it in the app; picking a commit shows what it changed.
import { forge } from './~kit/forge-kit.js'

const at = (id) => document.getElementById(id)
const runs = at('runs')
const commits = at('commits')

// ---- the runs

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

function draw(list) {
  runs.items = list.map((run) => ({
    id: run.key,
    title: run.goal?.split('\n')[0] || run.run_id || run.key,
    meta: `${run.task_statuses.filter((t) => DONE.test(t.status.toUpperCase())).length}/${run.task_count}`,
    lamp: lamp(run),
  }))
  at('count').textContent = list.length ? String(list.length) : ''
  at('none').hidden = list.length > 0
  runs.hidden = list.length === 0
}

// ---- the commits

// Each reading has a number: an answer that comes when another project was picked, or another commit, is dropped.
let reading = 0

async function read() {
  const mine = ++reading
  const show = (items, said = '') => {
    if (mine !== reading) return
    commits.items = items
    commits.hidden = items.length === 0
    commits.current = null
    at('commit').hidden = true
    at('said').textContent = said
  }
  try {
    // The action "commits" in forge-extension.json: the app runs exactly that command line, in the picked
    // project, with the count filled in.
    const { stdout } = await forge.act('commits', { count: '20' })
    const lines = stdout.split('\n').filter(Boolean)
    show(
      lines.map((line) => {
        const [hash, ...title] = line.split(' ')
        return { id: hash, title: title.join(' '), meta: hash }
      }),
      lines.length ? '' : 'No commit yet.',
    )
  } catch (error) {
    show([], error.message)
  }
}

async function open(hash) {
  const mine = ++reading
  commits.current = hash
  const log = at('commit')
  const text = await forge.act('commit', { hash }).then(
    ({ stdout }) => stdout.trim(),
    (error) => error.message,
  )
  if (mine !== reading) return
  log.clear()
  log.append(text)
  log.hidden = false
}

// ---- what happens

runs.addEventListener('select', (event) => forge.selection.pick({ run: event.detail.id }))
commits.addEventListener('select', (event) => open(event.detail.id))
at('again').addEventListener('click', read)

forge.on('runs.changed', (event) => event.runs && draw(event.runs))
forge.on('selection.changed', ({ run }) => (runs.current = run))
forge.on('project.changed', read)

const [{ runs: list }, { run }] = await Promise.all([forge.runs.list(), forge.selection.get(), read()])
draw(list)
runs.current = run
await forge.runs.follow()
