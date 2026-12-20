// What the GitHub extension's panels share: gh's state for the picked project (installed, signed in, a
// GitHub repository), reading gh's JSON, the lamps of checks, and the row picked for the detail panel.
// Everything goes through the actions in forge-extension.json: the app runs exactly those gh command
// lines, and asks first for each one that changes something. The app holds no GitHub token.
import { forge } from './~kit/forge-kit.js'

export { forge }

// The picked project, and gh's state for it, looked at once per project until a refresh.
let looked = null

// project is the picked project: {id, name, root}, or null.
export async function project() {
  return await forge.project.get()
}

// ghState says whether the panels can read the picked project's repository: {repo} when they can, or
// {heading, description, action} for the panel's empty state.
export function ghState(fresh = false) {
  if (fresh || !looked) looked = look()
  return looked
}

async function look() {
  const picked = await project()
  if (!picked?.root) {
    return { heading: 'Pick a project', description: 'Pick a project in the Projects panel: its GitHub repository shows here.' }
  }
  let signedIn
  try {
    signedIn = await forge.act('signed-in')
  } catch (error) {
    if (error.kind === 'unavailable' && /not installed/.test(error.message)) {
      return {
        heading: 'gh is not installed',
        description: 'These panels read GitHub through the gh program. Install it, sign in with gh auth login, and the repository shows here.',
        action: { label: 'Open cli.github.com', run: () => forge.ui.openUrl({ url: 'https://cli.github.com' }) },
      }
    }
    return { heading: 'gh could not run', description: error.message }
  }
  if (signedIn.code !== 0) {
    return {
      heading: 'gh is not signed in',
      description: 'Sign in with gh auth login in a terminal. gh keeps the token; the app never sees it.',
      action: { label: 'Type gh auth login in a terminal', run: () => forge.terminal.open({ line: 'gh auth login', title: 'gh auth login' }) },
    }
  }
  const repo = await forge.act('repo')
  if (repo.code !== 0) {
    return {
      heading: 'Not a GitHub repository',
      description: `${picked.name} has no GitHub remote that gh knows${firstLine(repo.stderr) ? `: ${firstLine(repo.stderr)}` : '.'}`,
    }
  }
  return { repo: JSON.parse(repo.stdout), project: picked }
}

export function firstLine(text) {
  return (text ?? '').trim().split('\n')[0].slice(0, 200)
}

// read runs a reading action and parses its JSON.
export async function read(action, fields = {}) {
  const result = await forge.act(action, fields)
  if (result.code !== 0) throw new Error(firstLine(result.stderr) || `gh ended with ${result.code}`)
  return JSON.parse(result.stdout || 'null')
}

// change runs an action that changes something: the app shows its command line and asks first. It
// answers whether it ran well; a cancel answers false.
export async function change(action, fields, note) {
  try {
    const result = await forge.act(action, fields)
    if (result.code !== 0) {
      forge.ui.toast({ title: `${note} did not work`, description: firstLine(result.stderr), lamp: 'red' })
      return false
    }
    forge.ui.toast({ title: note, lamp: 'green' })
    return true
  } catch (error) {
    if (error.kind !== 'cancelled') forge.ui.toast({ title: `${note} did not work`, description: error.message, lamp: 'red' })
    return false
  }
}

const FAILED = /^(FAILURE|ERROR|CANCELLED|TIMED_OUT|ACTION_REQUIRED|STARTUP_FAILURE|STALE)$/
const PENDING = /^(PENDING|QUEUED|IN_PROGRESS|WAITING|REQUESTED|EXPECTED)$/

// checkState is one check's lamp: green passed, amber running, red failed.
export function checkState(check) {
  const state = (check.conclusion || check.state || check.status || '').toUpperCase()
  if (FAILED.test(state)) return 'red'
  if (PENDING.test(state) || (check.status && check.status.toUpperCase() !== 'COMPLETED')) return 'amber'
  if (state) return 'green'
  return 'off'
}

// checksLamp is a pull request's lamp from its checks, the worst first; off when it has none.
export function checksLamp(rollup) {
  const states = (rollup ?? []).map(checkState)
  if (states.includes('red')) return 'red'
  if (states.includes('amber')) return 'amber'
  return states.length ? 'green' : 'off'
}

export const LAMP_WORDS = { red: 'checks failed', amber: 'checks running', green: 'checks passed', off: 'no checks' }

// pick shows a row in the detail panel: it is kept for the project, and the detail panel hears it.
export async function pick(kind, number, title) {
  await forge.store.set({ key: 'picked', value: { kind, number, title }, scope: 'project' })
  await forge.ui.open({ panel: 'detail' })
}

// picked is the row the detail panel shows.
export async function picked() {
  const { found, value } = await forge.store.get({ key: 'picked', scope: 'project' })
  return found ? value : null
}

// setWords puts words on an fd-button: on the real button it wraps, or the button would be lost.
export function setWords(button, words) {
  ;(button.querySelector('button') ?? button).textContent = words
}

// showEmpty fills a panel's empty state, with its one action when it has one.
export function showEmpty(empty, action, state) {
  empty.setAttribute('heading', state.heading)
  empty.setAttribute('description', state.description ?? '')
  empty.hidden = false
  action.hidden = !state.action
  if (state.action) {
    setWords(action, state.action.label)
    action.onclick = () => state.action.run().catch((error) => forge.ui.toast({ title: 'It did not open', description: error.message, lamp: 'red' }))
  }
}

export function ago(iso) {
  if (!iso) return ''
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours} h ago`
  return `${Math.round(hours / 24)} days ago`
}

// whenProjectChanges calls redo when the picked project changes, and on the panel's Refresh.
export function whenProjectChanges(redo) {
  forge.on('project.changed', () => {
    looked = null
    redo(true)
  })
}

// ---- Ties to forge (#371): the picked project's runs, found by their branch or by the issues their
// goal names. Nothing is kept for it: a run started from an issue names it in its goal.

const DONE = new Set(['MERGED', 'PASS', 'ACCEPTED', 'NOCHANGES'])
const BAD = new Set(['FAIL', 'ERROR', 'CONFLICT', 'TIMEOUT', 'BLOCKED', 'BOUNCED', 'INCOMPLETE', 'CUTOFF'])

// runsHere is the runs of the project at root, the newest first.
export async function runsHere(root) {
  const { runs } = await forge.runs.list()
  return runs.filter((run) => (run.repo_root ?? run.repo) === root).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
}

// issuesNamed is the issue numbers a goal names: #7, not #70 or a#7.
export function issuesNamed(goal) {
  return new Set([...(goal ?? '').matchAll(/(?<![\w&#])#(\d{1,8})(?!\d)/g)].map((m) => Number(m[1])))
}

// runRows is runs as list rows: the goal's first line, the branch, and how far the tasks are.
export function runRows(runs) {
  return runs.map((run) => {
    const counts = Object.entries(run.counts ?? {})
    const done = counts.filter(([status]) => DONE.has(status)).reduce((sum, [, n]) => sum + n, 0)
    const bad = counts.some(([status, n]) => BAD.has(status) && n > 0)
    const running = (run.counts?.RUNNING ?? 0) > 0
    const lamp = bad ? 'red' : running ? 'amber' : run.task_count && done >= run.task_count ? 'green' : 'off'
    const goal = (run.goal ?? '').trim().split('\n')[0] || run.run_id || run.key
    return {
      id: run.key,
      title: goal.slice(0, 160),
      meta: [run.repo_branch, `${done}/${run.task_count} tasks done`, ago(run.updated ? new Date(run.updated * 1000).toISOString() : '')].filter(Boolean).join(' · '),
      lamp,
    }
  })
}

// showRun picks a run in the app, and shows it there.
export async function showRun(key) {
  await forge.selection.pick({ run: key })
  await forge.ui.open({ panel: 'selected-run' })
}

// issueGoal is the goal a run from an issue starts with: its title and number, its text, its address.
export function issueGoal(issue) {
  const body = (issue.body ?? '').trim()
  return [`${issue.title} (#${issue.number})`, body, issue.url ? `The GitHub issue: ${issue.url}` : ''].filter(Boolean).join('\n\n').slice(0, 10_000)
}
