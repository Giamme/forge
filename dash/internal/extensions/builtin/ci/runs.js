// CI runs: the picked project's workflow runs, newest first, each with its lamp (green passed, amber
// running, red failed), for every workflow or one. Above them, the runs of the forge run picked in the
// app, found by its branch. Picking one shows it in the CI run panel.
import { forge, ghState, pickRun, pickedBranch, read, runRow, showEmpty, whenProjectChanges } from './ci.js'

const list = document.getElementById('list')
const nothing = document.getElementById('nothing')
const empty = document.getElementById('empty')
const action = document.getElementById('action')
const count = document.getElementById('count')
const repoLine = document.getElementById('repo')
const which = document.getElementById('which')

let runs = []
let loading = 0

async function load(fresh = false) {
  const mine = ++loading
  const gh = await ghState(fresh)
  if (mine !== loading) return
  if (!gh.repo) {
    list.hidden = repoLine.hidden = count.hidden = true
    branchPart.hidden = true
    nothing.hidden = false
    showEmpty(empty, action, gh)
    return
  }
  repoLine.textContent = gh.repo.nameWithOwner
  repoLine.hidden = false
  try {
    runs = await read('runs')
  } catch (error) {
    list.hidden = count.hidden = true
    nothing.hidden = false
    showEmpty(empty, action, { heading: 'The CI runs could not be read', description: error.message })
    return
  }
  if (mine !== loading) return
  fillWorkflows()
  draw()
  if (fresh === 'first') void runsOf()
  window.ciReady = true // for the end-to-end pass
  void drawBranch(gh)
}

// fillWorkflows offers each workflow that has runs, keeping the one chosen.
function fillWorkflows() {
  const chosen = which.value
  const names = [...new Set(runs.map((r) => r.workflowName).filter(Boolean))].sort()
  which.replaceChildren(new Option('All workflows', 'all'), ...names.map((name) => new Option(name, name)))
  which.value = names.includes(chosen) ? chosen : 'all'
}

function draw() {
  const shown = which.value === 'all' ? runs : runs.filter((r) => r.workflowName === which.value)
  count.textContent = String(shown.length)
  count.hidden = false
  list.items = shown.map(runRow)
  list.hidden = shown.length === 0
  nothing.hidden = shown.length > 0
  if (!shown.length) showEmpty(empty, action, { heading: 'No workflow runs', description: 'GitHub Actions has run nothing here yet, or nothing for this workflow.' })
}

// ---- The picked forge run's branch: its CI runs beside it.

const branchPart = document.getElementById('branch-part')
const branchLine = document.getElementById('branch-line')
const branchList = document.getElementById('branch-list')
let drawingBranch = 0

async function drawBranch(gh) {
  const mine = ++drawingBranch
  const picked = gh?.project ? await pickedBranch(gh.project.root).catch(() => null) : null
  if (mine !== drawingBranch) return
  if (!picked) {
    branchPart.hidden = true
    return
  }
  let found = []
  try {
    found = await read('branch-runs', { branch: picked.branch })
  } catch (error) {
    branchLine.textContent = `${picked.branch}: ${error.message}`
    branchList.items = []
    branchPart.hidden = false
    return
  }
  if (mine !== drawingBranch) return
  branchLine.textContent = found.length ? `${picked.branch} · ${picked.goal}` : `${picked.branch}: no CI run yet`
  branchList.items = found.slice(0, 5).map(runRow)
  branchList.hidden = found.length === 0
  branchPart.hidden = false
}

const open = (event) => {
  const run = [...runs].find((r) => String(r.databaseId) === event.detail.id)
  void pickRun(event.detail.id, run?.displayTitle ?? '').catch((error) => forge.ui.toast({ title: 'It did not open', description: error.message, lamp: 'red' }))
}
list.addEventListener('select', open)
branchList.addEventListener('select', (event) => void pickRun(event.detail.id, '').catch(() => {}))
which.addEventListener('change', draw)
// The Workflows panel's "Show its runs" picks the workflow here.
async function runsOf() {
  const { found, value } = await forge.store.get({ key: 'runs-of', scope: 'project' })
  if (!found || typeof value !== 'string') return
  if (![...which.options].some((o) => o.value === value)) which.append(new Option(value, value))
  which.value = value
  draw()
}
forge.on('store.changed', ({ key }) => {
  if (key === 'runs-of') void runsOf()
})
document.getElementById('refresh').addEventListener('click', () => void load(true))
whenProjectChanges(load)
forge.on('selection.changed', () => void ghState().then(drawBranch))
// A watched or re-run run moves on: read again now and then while the panel shows.
let timer = 0
forge.on('visible.changed', ({ visible }) => {
  clearInterval(timer)
  if (visible) timer = setInterval(() => void load(), 30_000)
})
timer = setInterval(() => void load(), 30_000)
void load('first')
