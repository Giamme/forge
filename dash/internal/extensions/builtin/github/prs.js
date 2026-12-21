// Pull requests: the picked project's, by state, each with the lamp of its checks. Picking one shows it
// in the detail panel. Above them, the pull request of the run picked in the app, found by its branch,
// or a way to open one.
import { LAMP_WORDS, ago, change, checksLamp, forge, ghState, pick, read, runsHere, setWords, showEmpty, whenProjectChanges } from './github.js'

const list = document.getElementById('list')
const nothing = document.getElementById('nothing')
const empty = document.getElementById('empty')
const action = document.getElementById('action')
const count = document.getElementById('count')
const repoLine = document.getElementById('repo')
const state = document.getElementById('state')

let rows = []

async function load(fresh = false) {
  const gh = await ghState(fresh)
  if (!gh.repo) {
    list.hidden = repoLine.hidden = count.hidden = true
    nothing.hidden = false
    showEmpty(empty, action, gh)
    return
  }
  repoLine.textContent = gh.repo.nameWithOwner
  repoLine.hidden = false
  try {
    rows = await read('prs', { state: state.value })
  } catch (error) {
    list.hidden = count.hidden = true
    nothing.hidden = false
    showEmpty(empty, action, { heading: 'The pull requests could not be read', description: error.message })
    return
  }
  count.textContent = rows.length === 1 ? '1' : String(rows.length)
  count.hidden = false
  list.items = rows.map((pr) => {
    const lamp = checksLamp(pr.statusCheckRollup)
    const parts = [`#${pr.number}`, pr.headRefName, pr.isDraft ? 'draft' : '', pr.state === 'OPEN' ? LAMP_WORDS[lamp] : pr.state.toLowerCase(), ago(pr.updatedAt)]
    return { id: String(pr.number), title: pr.title, meta: parts.filter(Boolean).join(' · '), lamp: pr.state === 'MERGED' ? 'route' : lamp }
  })
  list.hidden = rows.length === 0
  nothing.hidden = rows.length > 0
  if (!rows.length) showEmpty(empty, action, { heading: `No ${state.value === 'all' ? '' : `${state.value} `}pull requests`, description: 'Pick another state above.' })
}

// ---- The picked run's pull request (#371)

const runPart = document.getElementById('run-part')
const runLine = document.getElementById('run-line')
const runPr = document.getElementById('run-pr')
const runOpen = document.getElementById('run-open')
let runShown = null // {run, goal, pr}
let drawing = 0 // the latest drawRun: an older one that ends later draws nothing

async function drawRun(key) {
  const mine = ++drawing
  runShown = null
  runPart.hidden = true
  const gh = await ghState()
  if (!key || !gh.repo) return
  const run = (await runsHere(gh.project.root).catch(() => [])).find((r) => r.key === key)
  if (!run || mine !== drawing) return // a run of another project, or one no longer listed
  const goal = (run.goal ?? '').trim().split('\n')[0] || run.run_id || run.key
  runPart.hidden = false
  runPr.hidden = runOpen.hidden = true
  if (!run.repo_branch) {
    runLine.textContent = `${goal}: its branch is not known.`
    return
  }
  let found = []
  try {
    found = await read('branch-prs', { branch: run.repo_branch })
  } catch (error) {
    if (mine !== drawing) return
    runLine.textContent = `${goal}, on ${run.repo_branch}: its pull request could not be read (${error.message}).`
    return
  }
  if (mine !== drawing) return
  const pr = found.find((p) => p.state === 'OPEN') ?? found[0]
  runShown = { run, goal, pr }
  if (pr) {
    runLine.textContent = `${goal}, on ${run.repo_branch}:`
    setWords(runPr, `#${pr.number} ${pr.title}${pr.state === 'OPEN' ? (pr.isDraft ? ' (draft)' : '') : ` (${pr.state.toLowerCase()})`}`)
    runPr.hidden = false
  } else {
    runLine.textContent = `${goal}, on ${run.repo_branch}: no pull request yet.`
    runOpen.hidden = gh.repo.viewerPermission === 'READ'
  }
}

runPr.addEventListener('click', () => runShown?.pr && void pick('pr', runShown.pr.number, runShown.pr.title))
runOpen.addEventListener('click', async () => {
  if (!runShown || runShown.pr) return
  const { run, goal } = runShown
  const body = [`From the forge run ${run.run_id ?? run.key}.`, (run.goal ?? '').trim()].filter(Boolean).join('\n\n')
  if (await change('pr-create', { branch: run.repo_branch, title: goal.slice(0, 256), body }, `A pull request from ${run.repo_branch} was opened`)) {
    await Promise.all([load(), drawRun(run.key)])
  }
})
forge.on('selection.changed', ({ run }) => void drawRun(run))

list.addEventListener('select', (event) => {
  const pr = rows.find((r) => String(r.number) === event.detail.id)
  if (pr) void pick('pr', pr.number, pr.title)
})
state.addEventListener('change', () => void load())
document.getElementById('refresh').addEventListener('click', async () => {
  await load(true)
  await drawRun((await forge.selection.get()).run)
})
whenProjectChanges(async (fresh) => {
  await load(fresh)
  await drawRun((await forge.selection.get()).run)
})

await load()
await drawRun((await forge.selection.get()).run)
window.githubReady = true
