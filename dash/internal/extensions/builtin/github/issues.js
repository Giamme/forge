// Issues: the picked project's, by state; a new one through gh issue create, which the app asks about
// first. Picking one shows it in the detail panel.
import { ago, change, ghState, pick, read, showEmpty, whenProjectChanges } from './github.js'

const list = document.getElementById('list')
const nothing = document.getElementById('nothing')
const empty = document.getElementById('empty')
const action = document.getElementById('action')
const count = document.getElementById('count')
const repoLine = document.getElementById('repo')
const state = document.getElementById('state')
const create = document.getElementById('create')
const title = document.getElementById('title')
const body = document.getElementById('body')
const newButton = document.getElementById('new')

let rows = []

async function load(fresh = false) {
  const gh = await ghState(fresh)
  newButton.hidden = !gh.repo
  if (!gh.repo) {
    list.hidden = repoLine.hidden = count.hidden = create.hidden = true
    nothing.hidden = false
    showEmpty(empty, action, gh)
    return
  }
  repoLine.textContent = gh.repo.nameWithOwner
  repoLine.hidden = false
  try {
    rows = await read('issues', { state: state.value })
  } catch (error) {
    list.hidden = count.hidden = true
    nothing.hidden = false
    showEmpty(empty, action, { heading: 'The issues could not be read', description: error.message })
    return
  }
  count.textContent = String(rows.length)
  count.hidden = false
  list.items = rows.map((issue) => {
    const labels = issue.labels.map((l) => l.name).join(', ')
    const parts = [`#${issue.number}`, issue.milestone?.title, labels, issue.assignees.length ? issue.assignees.map((a) => a.login).join(', ') : '', ago(issue.updatedAt)]
    return { id: String(issue.number), title: issue.title, meta: parts.filter(Boolean).join(' · '), lamp: issue.state === 'OPEN' ? 'hollow-green' : 'off' }
  })
  list.hidden = rows.length === 0
  nothing.hidden = rows.length > 0
  if (!rows.length) showEmpty(empty, action, { heading: `No ${state.value === 'all' ? '' : `${state.value} `}issues`, description: 'Pick another state above, or open a new one.' })
}

list.addEventListener('select', (event) => {
  const issue = rows.find((r) => String(r.number) === event.detail.id)
  if (issue) void pick('issue', issue.number, issue.title)
})
newButton.addEventListener('click', () => {
  create.hidden = false
  title.focus()
})
document.getElementById('cancel').addEventListener('click', () => {
  create.hidden = true
})
create.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (!title.value.trim()) return
  if (await change('issue-create', { title: title.value.trim(), body: body.value }, 'The issue was opened')) {
    title.value = body.value = ''
    create.hidden = true
    state.value = 'open'
    await load()
  }
})
state.addEventListener('change', () => void load())
document.getElementById('refresh').addEventListener('click', () => void load(true))
whenProjectChanges(load)

await load()
window.githubReady = true
