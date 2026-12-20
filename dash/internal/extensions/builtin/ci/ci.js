// What the CI extension's panels share: gh's state for the picked project (installed, signed in, a
// GitHub repository), reading gh's JSON, a workflow run's lamp, the CI run picked for the CI run panel,
// and the runs the user watches. Everything goes through the actions in forge-extension.json: the app
// runs exactly those gh command lines, and asks first for each one that changes something.
import { forge } from './~kit/forge-kit.js'

export { forge }

let looked = null

// ghState says whether the panels can read the picked project's repository: {repo, project} when they
// can, or {heading, description, action} for the panel's empty state.
export function ghState(fresh = false) {
  if (fresh || !looked) looked = look()
  return looked
}

async function look() {
  const picked = await forge.project.get()
  if (!picked?.root) {
    return { heading: 'Pick a project', description: 'Pick a project in the Projects panel: its GitHub Actions show here.' }
  }
  let signedIn
  try {
    signedIn = await forge.act('signed-in')
  } catch (error) {
    if (error.kind === 'unavailable' && /not installed/.test(error.message)) {
      return {
        heading: 'gh is not installed',
        description: 'These panels read GitHub Actions through the gh program. Install it, sign in with gh auth login, and the runs show here.',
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
    return { heading: 'Not a GitHub repository', description: `${picked.name} has no GitHub remote that gh knows${firstLine(repo.stderr) ? `: ${firstLine(repo.stderr)}` : '.'}` }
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

// readText runs a reading action and answers what it printed.
export async function readText(action, fields = {}) {
  const result = await forge.act(action, fields)
  if (result.code !== 0) throw new Error(firstLine(result.stderr) || `gh ended with ${result.code}`)
  return { text: result.stdout, truncated: !!result.truncated }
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

const FAILED = new Set(['failure', 'cancelled', 'timed_out', 'action_required', 'startup_failure', 'stale'])

// lampOf is a workflow run's or a job's lamp: green passed, amber running or waiting, red failed;
// off when it was skipped or there is nothing to say.
export function lampOf(item) {
  const status = (item.status ?? '').toLowerCase()
  const conclusion = (item.conclusion ?? '').toLowerCase()
  if (status && status !== 'completed') return 'amber'
  if (FAILED.has(conclusion)) return 'red'
  if (conclusion === 'success') return 'green'
  return 'off'
}

// stateWord is what a lamp means, in words, for the meta line and a screen reader.
export function stateWord(item) {
  const status = (item.status ?? '').toLowerCase()
  if (status && status !== 'completed') return status.replace(/_/g, ' ')
  return (item.conclusion || 'ended').toLowerCase().replace(/_/g, ' ')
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

// took is how long something ran, from its start to its end (or now), in words.
export function took(start, end) {
  if (!start) return ''
  const seconds = Math.max(0, Math.round(((end ? new Date(end) : new Date()).getTime() - new Date(start).getTime()) / 1000))
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min ${seconds % 60} s`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

// runRow is a workflow run as a list row.
export function runRow(run) {
  const meta = [run.workflowName, run.headBranch, run.event, stateWord(run), ago(run.createdAt)]
  return { id: String(run.databaseId), title: run.displayTitle || run.workflowName, meta: meta.filter(Boolean).join(' · '), lamp: lampOf(run) }
}

// pickRun shows a workflow run in the CI run panel: it is kept for the project, and that panel hears it.
export async function pickRun(id, title) {
  await forge.store.set({ key: 'picked-run', value: { id: String(id), title }, scope: 'project' })
  await forge.ui.open({ panel: 'job' })
}

export async function pickedRun() {
  const { found, value } = await forge.store.get({ key: 'picked-run', scope: 'project' })
  return found ? value : null
}

// The runs the user watches, kept for the project: the background page tells the bell once each ends.
export async function watched() {
  const { found, value } = await forge.store.get({ key: 'watched', scope: 'project' })
  return found && Array.isArray(value) ? value : []
}

export async function setWatched(list) {
  await forge.store.set({ key: 'watched', value: list.slice(-20), scope: 'project' })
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

// whenProjectChanges calls redo when the picked project changes.
export function whenProjectChanges(redo) {
  forge.on('project.changed', () => {
    looked = null
    redo(true)
  })
}

// pickedBranch is the branch of the forge run picked in the app, when it ran in this project.
export async function pickedBranch(root) {
  const { run } = await forge.selection.get()
  if (!run) return null
  const { runs } = await forge.runs.list()
  const found = runs.find((r) => r.key === run)
  if (!found || (found.repo_root ?? found.repo) !== root || !found.repo_branch) return null
  return { branch: found.repo_branch, goal: (found.goal ?? '').trim().split('\n')[0] }
}

// fixGoal is the goal of a forge run that fixes a failed job: what failed, where, and the end of its log.
export function fixGoal(run, job, log) {
  const tail = (log ?? '').trim().split('\n').slice(-60).join('\n')
  return [
    `Fix the failing CI job "${job.name}" of the workflow "${run.workflowName}" on the branch ${run.headBranch}.`,
    `The run: ${run.url}`,
    tail ? `The end of the job's failed steps' log:\n\n${tail}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 10_000)
}
