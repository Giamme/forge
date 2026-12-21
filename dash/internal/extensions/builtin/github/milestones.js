// Milestones: how far each is, its closed issues over all of them. Picking one shows its issues, with the
// runs that worked on them, in the detail panel.
import { ghState, pick, read, showEmpty, whenProjectChanges } from './github.js'

const list = document.getElementById('list')
const nothing = document.getElementById('nothing')
const empty = document.getElementById('empty')
const action = document.getElementById('action')
const repoLine = document.getElementById('repo')
const state = document.getElementById('state')

let rows = []

async function load(fresh = false) {
  const gh = await ghState(fresh)
  if (!gh.repo) {
    list.hidden = repoLine.hidden = true
    nothing.hidden = false
    showEmpty(empty, action, gh)
    return
  }
  repoLine.textContent = gh.repo.nameWithOwner
  repoLine.hidden = false
  try {
    rows = (await read('milestones', { repo: gh.repo.nameWithOwner })).filter((m) => state.value === 'all' || m.state === state.value)
  } catch (error) {
    list.hidden = true
    nothing.hidden = false
    showEmpty(empty, action, { heading: 'The milestones could not be read', description: error.message })
    return
  }
  list.items = rows.map((m) => {
    const all = m.open_issues + m.closed_issues
    const due = m.due_on ? `due ${m.due_on.slice(0, 10)}` : ''
    const lamp = m.state === 'closed' ? 'off' : all && m.open_issues === 0 ? 'green' : 'amber'
    return { id: String(m.number), title: m.title, meta: [`${m.closed_issues}/${all} closed`, due].filter(Boolean).join(' · '), lamp }
  })
  list.hidden = rows.length === 0
  nothing.hidden = rows.length > 0
  if (!rows.length) showEmpty(empty, action, { heading: `No ${state.value === 'all' ? '' : `${state.value} `}milestones`, description: 'Pick another state above.' })
}

list.addEventListener('select', (event) => {
  const m = rows.find((r) => String(r.number) === event.detail.id)
  if (m) void pick('milestone', m.number, m.title)
})
state.addEventListener('change', () => void load())
document.getElementById('refresh').addEventListener('click', () => void load(true))
whenProjectChanges(load)

await load()
window.githubReady = true
