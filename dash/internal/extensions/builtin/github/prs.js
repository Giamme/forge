// Pull requests: the picked project's, by state, each with the lamp of its checks. Picking one shows it
// in the detail panel.
import { LAMP_WORDS, ago, checksLamp, forge, ghState, pick, read, showEmpty, whenProjectChanges } from './github.js'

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

list.addEventListener('select', (event) => {
  const pr = rows.find((r) => String(r.number) === event.detail.id)
  if (pr) void pick('pr', pr.number, pr.title)
})
state.addEventListener('change', () => void load())
document.getElementById('refresh').addEventListener('click', () => void load(true))
whenProjectChanges(load)

await load()
window.githubReady = true
