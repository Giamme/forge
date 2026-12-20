// CI run: the workflow run picked in the CI runs panel, with its jobs and their steps, each with its
// lamp. A job's log (the failed steps' or all of it) shows here; a failed job can become the goal of a
// new forge run, written in for the user to send. The run can be watched (the bell tells once when it
// ends), re-run (failed jobs or all) or cancelled; each change asks first with its gh line.
import { ago, change, fixGoal, forge, ghState, lampOf, pickedRun, read, readText, setWatched, setWords, showEmpty, stateWord, took, watched, whenProjectChanges } from './ci.js'

const nothing = document.getElementById('nothing')
const empty = document.getElementById('empty')
const action = document.getElementById('action')
const shown = document.getElementById('shown')
const title = document.getElementById('title')
const facts = document.getElementById('facts')
const web = document.getElementById('web')
const watchKey = document.getElementById('watch')
const rerunFailed = document.getElementById('rerun-failed')
const rerunAll = document.getElementById('rerun')
const cancelKey = document.getElementById('cancel')
const jobsList = document.getElementById('jobs')
const jobPart = document.getElementById('job-part')
const jobName = document.getElementById('job-name')
const stepsList = document.getElementById('steps')
const logFailed = document.getElementById('log-failed')
const logAll = document.getElementById('log-all')
const fix = document.getElementById('fix')
const logNote = document.getElementById('log-note')
const logBox = document.getElementById('log')

let run = null
let job = null
let failedLog = ''
let loading = 0

async function load(fresh = false) {
  const mine = ++loading
  const gh = await ghState(fresh)
  if (!gh.repo) {
    shown.hidden = web.hidden = true
    nothing.hidden = false
    showEmpty(empty, action, gh)
    return
  }
  const pick = await pickedRun()
  if (mine !== loading) return
  if (!pick) {
    shown.hidden = web.hidden = true
    nothing.hidden = false
    showEmpty(empty, action, { heading: 'No CI run picked', description: 'Pick a run in the CI runs panel.' })
    return
  }
  try {
    run = await read('run', { run: pick.id })
  } catch (error) {
    shown.hidden = true
    nothing.hidden = false
    showEmpty(empty, action, { heading: 'The CI run could not be read', description: error.message })
    return
  }
  if (mine !== loading) return
  nothing.hidden = true
  shown.hidden = false
  web.hidden = !run.url
  title.textContent = `${run.workflowName} #${run.number}: ${run.displayTitle}`
  drawFacts()
  await drawKeys()
  jobsList.items = (run.jobs ?? []).map((j) => ({
    id: String(j.databaseId),
    title: j.name,
    meta: [stateWord(j), took(j.startedAt, j.completedAt)].filter(Boolean).join(' · '),
    lamp: lampOf(j),
  }))
  const again = job && (run.jobs ?? []).find((j) => j.databaseId === job.databaseId)
  const failed = (run.jobs ?? []).find((j) => lampOf(j) === 'red')
  if (again) showJob(again, false)
  else if (failed) showJob(failed)
  else jobPart.hidden = true
  window.ciRun = String(run.databaseId) // for the end-to-end pass
}

function drawFacts() {
  const lamp = document.createElement('fd-lamp')
  lamp.setAttribute('state', lampOf(run))
  lamp.setAttribute('label', stateWord(run))
  const words = document.createElement('span')
  words.className = 'repo'
  words.textContent = [stateWord(run), run.headBranch, run.event, `attempt ${run.attempt}`, `started ${ago(run.startedAt || run.createdAt)}`, took(run.startedAt, run.status === 'completed' ? run.updatedAt : null)].filter(Boolean).join(' · ')
  facts.replaceChildren(lamp, words)
}

async function drawKeys() {
  const running = run.status !== 'completed'
  const list = await watched()
  const on = list.some((w) => w.id === String(run.databaseId))
  setWords(watchKey, on ? 'Stop watching' : 'Tell me when it ends')
  watchKey.hidden = !running && !on
  rerunFailed.hidden = running || lampOf(run) !== 'red'
  rerunAll.hidden = running
  cancelKey.hidden = !running
}

function showJob(j, fresh = true) {
  job = j
  jobsList.current = String(j.databaseId)
  jobName.textContent = j.name
  stepsList.items = (j.steps ?? []).map((s) => ({ id: `${j.databaseId}-${s.number}`, title: s.name, meta: stateWord(s), lamp: lampOf(s) }))
  const failed = lampOf(j) === 'red'
  logFailed.hidden = !failed
  fix.hidden = !failed
  if (fresh) {
    failedLog = ''
    logBox.hidden = logNote.hidden = true
    logBox.textContent = ''
  }
  jobPart.hidden = false
}

async function showLog(failedOnly) {
  if (!job) return
  logNote.hidden = false
  logNote.textContent = 'Reading the log…'
  try {
    const { text, truncated } = await readText(failedOnly ? 'job-log-failed' : 'job-log', { job: String(job.databaseId) })
    if (failedOnly) failedLog = text
    logBox.textContent = text || 'The log is empty.'
    logBox.hidden = false
    logNote.textContent = truncated ? 'The log was cut: open it on GitHub for all of it.' : failedOnly ? 'The failed steps only.' : 'The whole log.'
  } catch (error) {
    logNote.textContent = `The log could not be read: ${error.message}`
  }
}

jobsList.addEventListener('select', (event) => {
  const j = (run?.jobs ?? []).find((x) => String(x.databaseId) === event.detail.id)
  if (j) showJob(j)
})
logFailed.addEventListener('click', () => void showLog(true))
logAll.addEventListener('click', () => void showLog(false))
fix.addEventListener('click', async () => {
  if (!run || !job) return
  if (!failedLog) {
    try {
      failedLog = (await readText('job-log-failed', { job: String(job.databaseId) })).text
    } catch {
      failedLog = ''
    }
  }
  try {
    await forge.ui.startRun({ goal: fixGoal(run, job, failedLog) })
  } catch (error) {
    forge.ui.toast({ title: 'Start a run did not open', description: error.message, lamp: 'red' })
  }
})
watchKey.addEventListener('click', async () => {
  if (!run) return
  const id = String(run.databaseId)
  const list = await watched()
  const on = list.some((w) => w.id === id)
  await setWatched(on ? list.filter((w) => w.id !== id) : [...list, { id, title: run.displayTitle, workflow: run.workflowName, branch: run.headBranch }])
  if (!on) forge.ui.toast({ title: 'Watching it', description: 'The bell tells you once it ends, while the app runs.', lamp: 'amber' })
  await drawKeys()
})
rerunFailed.addEventListener('click', async () => {
  if (run && (await change('rerun-failed', { run: String(run.databaseId) }, 'Its failed jobs run again'))) void load()
})
rerunAll.addEventListener('click', async () => {
  if (run && (await change('rerun', { run: String(run.databaseId) }, 'It runs again'))) void load()
})
cancelKey.addEventListener('click', async () => {
  if (run && (await change('cancel', { run: String(run.databaseId) }, 'It was cancelled'))) void load()
})
web.addEventListener('click', () => {
  if (run?.url) void forge.ui.openUrl({ url: run.url }).catch(() => {})
})
document.getElementById('refresh').addEventListener('click', () => void load(true))
forge.on('store.changed', ({ key }) => {
  if (key === 'picked-run') {
    job = null
    void load()
  }
  if (key === 'watched' && run) void drawKeys()
})
whenProjectChanges(load)
let timer = setInterval(() => run && run.status !== 'completed' && void load(), 15_000)
forge.on('visible.changed', ({ visible }) => {
  clearInterval(timer)
  if (visible) timer = setInterval(() => run && run.status !== 'completed' && void load(), 15_000)
})
void load()
