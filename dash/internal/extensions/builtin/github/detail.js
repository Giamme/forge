// The detail panel: the pull request, issue or milestone picked in the other panels (they keep it for
// the project; store.changed tells this panel). A pull request shows its checks as lamps, its reviews,
// its conversation and its changes; every change goes through an action the app asks about first.
import { ago, change, checkState, forge, ghState, firstLine, issueGoal, issuesNamed, picked, read, runRows, runsHere, showEmpty, showRun, whenProjectChanges } from './github.js'

const $ = (id) => document.getElementById(id)
const nothing = $('nothing')
const shown = $('shown')
const WORDS = { red: 'failed', amber: 'running', green: 'passed', off: 'not run' }

let current = null // {kind, number, title}
let item = null // what gh said about it
let labelsRead = false

function text(tag, words, className) {
  const el = document.createElement(tag)
  el.textContent = words
  if (className) el.className = className
  return el
}

function badge(words, variant) {
  const el = text('fd-badge', words)
  if (variant) el.setAttribute('variant', variant)
  return el
}

async function load(fresh = false) {
  const gh = await ghState(fresh)
  if (!gh.repo) {
    shown.hidden = true
    nothing.hidden = false
    $('web').hidden = true
    showEmpty($('empty'), $('action'), gh)
    return
  }
  current = await picked()
  if (!current) {
    shown.hidden = true
    nothing.hidden = false
    $('web').hidden = true
    showEmpty($('empty'), $('action'), { heading: 'Nothing picked', description: 'Pick a pull request, an issue or a milestone in their panels.' })
    return
  }
  try {
    if (current.kind === 'pr') item = await read('pr', { number: String(current.number) })
    else if (current.kind === 'issue') item = await read('issue', { number: String(current.number) })
    else item = { title: current.title, number: current.number, issues: await read('milestone-issues', { milestone: current.title }) }
  } catch (error) {
    shown.hidden = true
    nothing.hidden = false
    showEmpty($('empty'), $('action'), { heading: `#${current.number} could not be read`, description: error.message })
    return
  }
  nothing.hidden = true
  shown.hidden = false
  draw(gh)
  await drawRuns(gh)
}

// drawRuns shows the forge runs tied to the item: a pull request's by its branch, an issue's by the
// goals that name it, a milestone's by both, through its issues and pull requests.
async function drawRuns(gh) {
  const kind = current.kind
  $('start-run').hidden = kind !== 'issue'
  let runs
  try {
    runs = await runsHere(gh.project.root)
  } catch (error) {
    $('runs-part').hidden = false
    $('runs').items = []
    $('runs-none').hidden = false
    $('runs-none').textContent = `The runs could not be read: ${error.message}`
    return
  }
  let mine
  if (kind === 'pr') {
    mine = runs.filter((run) => run.repo_branch && run.repo_branch === item.headRefName)
  } else if (kind === 'issue') {
    mine = runs.filter((run) => issuesNamed(run.goal).has(item.number))
  } else {
    const issues = new Set(item.issues.map((i) => i.number))
    let branches = new Set()
    try {
      branches = new Set((await read('prs', { state: 'all' })).filter((pr) => pr.milestone?.title === item.title).map((pr) => pr.headRefName))
    } catch {
      // The issues alone still tie runs to the milestone.
    }
    mine = runs.filter((run) => branches.has(run.repo_branch) || [...issuesNamed(run.goal)].some((n) => issues.has(n)))
  }
  $('runs-part').hidden = false
  $('runs').items = runRows(mine)
  $('runs-none').hidden = mine.length > 0
  $('runs-none').textContent =
    kind === 'pr'
      ? `No run of this project worked on ${item.headRefName}.`
      : kind === 'issue'
        ? `No run names #${item.number} in its goal yet.`
        : 'No run worked on this milestone’s issues or pull requests yet.'
}

function draw(gh) {
  const kind = current.kind
  $('kind').textContent = kind === 'pr' ? 'Pull request' : kind === 'issue' ? 'Issue' : 'Milestone'
  $('title').textContent = kind === 'milestone' ? item.title : `#${item.number} ${item.title}`
  const facts = $('facts')
  facts.replaceChildren()
  const web = $('web')
  web.hidden = !item.url
  if (kind !== 'milestone') {
    const state = item.isDraft ? 'draft' : item.state.toLowerCase()
    facts.append(badge(state, state === 'open' || state === 'draft' ? undefined : 'none'))
    facts.append(text('span', `by ${item.author?.login ?? 'someone'}`, 'repo'))
    if (kind === 'pr') {
      facts.append(text('span', `${item.headRefName} → ${item.baseRefName}`, 'repo'))
      facts.append(text('span', `+${item.additions} −${item.deletions} in ${item.changedFiles} files`, 'repo'))
      if (item.reviewDecision) facts.append(badge(item.reviewDecision.toLowerCase().replace(/_/g, ' ')))
      if (item.mergeable === 'CONFLICTING') facts.append(badge('conflicts', 'warn'))
    }
    for (const label of item.labels ?? []) facts.append(badge(label.name, 'none'))
    if (item.milestone) facts.append(text('span', `milestone ${item.milestone.title}`, 'repo'))
    if (item.assignees?.length) facts.append(text('span', `assigned to ${item.assignees.map((a) => a.login).join(', ')}`, 'repo'))
  } else {
    const closed = item.issues.filter((i) => i.state === 'CLOSED').length
    facts.append(text('span', `${closed}/${item.issues.length} issues closed`, 'repo'))
  }

  // Checks, reviews and changes are a pull request's.
  $('checks-part').hidden = kind !== 'pr' || !(item.statusCheckRollup ?? []).length
  if (kind === 'pr') {
    $('checks').items = (item.statusCheckRollup ?? []).map((check, i) => {
      const lamp = checkState(check)
      return { id: String(i), title: check.name || check.context || 'check', meta: [WORDS[lamp], check.workflowName].filter(Boolean).join(' · '), lamp }
    })
    const reviews = item.reviews ?? []
    $('reviews-part').hidden = !reviews.length && !(item.reviewRequests ?? []).length
    $('reviews').textContent = [
      ...reviews.map((r) => `${r.author?.login}: ${r.state.toLowerCase().replace(/_/g, ' ')}`),
      ...(item.reviewRequests ?? []).map((r) => `${r.login ?? r.name ?? r.slug}: asked`),
    ].join(' · ')
  } else {
    $('reviews-part').hidden = true
  }
  $('diff-part').hidden = kind !== 'pr'
  $('diff').hidden = true
  $('show-diff').hidden = false

  // A milestone's issues.
  $('issues-part').hidden = kind !== 'milestone'
  if (kind === 'milestone') {
    $('issues').items = item.issues.map((i) => ({ id: String(i.number), title: i.title, meta: `#${i.number} · ${i.state.toLowerCase()}`, lamp: i.state === 'CLOSED' ? 'green' : 'hollow-green' }))
  }

  // What can change.
  const open = kind !== 'milestone' && item.state === 'OPEN'
  $('act-part').hidden = kind === 'milestone' || gh.repo.viewerPermission === 'READ'
  $('how').hidden = $('merge').hidden = !(kind === 'pr' && open && !item.isDraft)
  $('ready').hidden = !(kind === 'pr' && open && item.isDraft)
  $('close').hidden = !open
  $('reopen').hidden = kind === 'milestone' || item.state !== 'CLOSED'
  $('review-form').hidden = kind !== 'pr' || !open
  $('talk-part').hidden = kind === 'milestone'
  $('body').text = item.body || '_No description._'
  const comments = $('comments')
  comments.replaceChildren()
  for (const c of item.comments ?? []) {
    const block = document.createElement('article')
    block.className = 'section'
    block.append(text('p', `${c.author?.login ?? 'someone'} · ${ago(c.createdAt)}`, 'repo'))
    const md = document.createElement('fd-markdown')
    md.text = c.body
    block.append(md)
    comments.append(block)
  }
}

// The picked item's action names: pr-close, issue-close...
const act = (verb) => `${current.kind}-${verb}`
const number = () => String(current.number)

async function then(ok) {
  if (ok) await load()
}

$('merge').addEventListener('click', async () => then(await change('pr-merge', { number: number(), how: $('how').value }, `#${current.number} was merged`)))
$('ready').addEventListener('click', async () => then(await change('pr-ready', { number: number() }, `#${current.number} is ready for review`)))
$('close').addEventListener('click', async () => then(await change(act('close'), { number: number() }, `#${current.number} was closed`)))
$('reopen').addEventListener('click', async () => then(await change(act('reopen'), { number: number() }, `#${current.number} was reopened`)))
$('label').addEventListener('change', async () => {
  const label = $('label').value
  $('label').value = ''
  if (label) await then(await change(act('label'), { number: number(), label }, `#${current.number} has the label ${label}`))
})
$('milestone').addEventListener('change', async () => {
  const milestone = $('milestone').value
  $('milestone').value = ''
  if (milestone) await then(await change(act('milestone'), { number: number(), milestone }, `#${current.number} is in ${milestone}`))
})
$('assign-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const who = $('assignee').value.trim()
  if (who && (await change(act('assign'), { number: number(), who }, `#${current.number} is assigned to ${who}`))) {
    $('assignee').value = ''
    await load()
  }
})
$('review-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const who = $('reviewer').value.trim()
  if (who && (await change('pr-review', { number: number(), who }, `${who} was asked for a review`))) {
    $('reviewer').value = ''
    await load()
  }
})
$('comment-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const body = $('comment').value
  if (body.trim() && (await change(act('comment'), { number: number(), body }, 'The comment was posted'))) {
    $('comment').value = ''
    await load()
  }
})
$('show-diff').addEventListener('click', async () => {
  const diff = $('diff')
  try {
    const result = await forge.act('pr-diff', { number: number() })
    diff.text = result.code === 0 ? result.stdout : `The changes could not be read: ${firstLine(result.stderr)}`
  } catch (error) {
    diff.text = `The changes could not be read: ${error.message}`
  }
  diff.hidden = false
  $('show-diff').hidden = true
})
$('runs').addEventListener('select', (event) => void showRun(event.detail.id))
$('start-run').addEventListener('click', () => {
  if (current?.kind === 'issue' && item) void forge.ui.startRun({ goal: issueGoal(item) })
})
$('web').addEventListener('click', () => item?.url && forge.ui.openUrl({ url: item.url }))
$('refresh').addEventListener('click', () => void load(true))

// The labels and open milestones to pick from, read once the panel can change something.
async function fillChoices() {
  if (labelsRead) return
  const gh = await ghState()
  if (!gh.repo) return
  labelsRead = true
  try {
    for (const label of await read('labels')) $('label').append(new Option(label.name, label.name))
    for (const m of await read('milestones', { repo: gh.repo.nameWithOwner })) if (m.state === 'open') $('milestone').append(new Option(m.title, m.title))
  } catch {
    labelsRead = false
  }
}

forge.on('store.changed', ({ key }) => key === 'picked' && void load())
whenProjectChanges(async (fresh) => {
  labelsRead = false
  await load(fresh)
})

await load()
await fillChoices()
window.githubReady = true
