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

// showEmpty fills a panel's empty state, with its one action when it has one.
export function showEmpty(empty, action, state) {
  empty.setAttribute('heading', state.heading)
  empty.setAttribute('description', state.description ?? '')
  empty.hidden = false
  action.hidden = !state.action
  if (state.action) {
    // fd-button wraps a real button: its words go there, or the button is lost.
    ;(action.querySelector('button') ?? action).textContent = state.action.label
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
