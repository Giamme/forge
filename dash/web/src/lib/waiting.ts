// What waits for the person now, as the bell lists it: what Home's "Needs you" has (tasks, plans, runs that stopped, goals
// that came to no plan), and the terminals. It is read from the runs and the terminals themselves, so it is there also when
// no note tells of it (its kind is switched off, or the notes were cleared), and gone the moment it is done. A note that
// told of it gives its words and its time; without one it has the words such a note would have (internal/notify needsNote,
// planNote, endNote, NoPlan).
import { repoName, reposText, type RunSummary } from './forge'
import { planOnYou, stoppedOnYou, waitsOnYou as taskWaits, type Aside } from './needs'
import { waitsOnYou, type Note } from './notifications'
import { placesText, planTitle, type Plan } from './plans'
import { runTitle } from './runview'
import { countTasks, notIn, runLook, statusesOf, wantedIn } from './status'
import { namesOf } from './terminal-names'
import { terminalLamp, waitsForYou, type TerminalInfo } from './terminals'

type TaskStatus = RunSummary['task_statuses'][number]

const joined = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ')

export interface Waiting {
  notes: readonly Note[]
  runs: readonly RunSummary[] | undefined // undefined while forge's list is not there: the notes say what waits
  terminals: readonly TerminalInfo[]
  failed?: readonly Plan[] // the goals that came to no plan
  aside?: Aside // the runs and the plans the person took off the list
  now: number // epoch milliseconds
}

interface Found {
  note: Note
  at: number
}
const ENDS = ['run-ended', 'review', 'verification'] // the notes on how a run ended
const asks = (note: Note): Note => ({ ...note, lamp: 'hollow-red' })

// waitingNow is what waits, as notes, the newest first. One whose time nobody knows has the time 0, and stands where
// its run last changed.
export function waitingNow({ notes, runs, terminals, failed = [], aside, now }: Waiting): Note[] {
  const found: Found[] = runs
    ? [...runs.flatMap((run) => ofRun(run, notes, now, aside, failed)), ...failed.map((plan) => ofPlan(plan, notes))]
    : notes.filter((note) => waitsOnYou(note) && !note.terminal).map((note) => ({ note: asks(note), at: note.at }))
  for (const terminal of terminals) if (waitsForYou(terminal)) found.push(ofTerminal(terminal, notes))
  return found.sort((a, b) => b.at - a.at).map(({ note }) => ({ ...note, waiting: true }))
}

function ofRun(run: RunSummary, notes: readonly Note[], now: number, aside: Aside | undefined, failed: readonly Plan[]): Found[] {
  const changed = (run.updated ?? run.created ?? 0) * 1000
  const waits = statusesOf(run)
    .filter((task) => taskWaits(task.status))
    .map((task) => {
      const note = notes.find((n) => waitsOnYou(n) && n.run === run.key && n.task === task.id) ?? taskNote(run, task)
      return { note: asks(note), at: note.at || changed }
    })
  if (planOnYou(run, now / 1000, aside)) {
    const note = notes.find((n) => n.kind === 'plan-ready' && n.run === run.key) ?? planNote(run, changed)
    return [...waits, { note: asks(note), at: note.at }]
  }
  if (!stoppedOnYou(run, now / 1000, aside) || failed.some((plan) => plan.key === run.key)) return waits
  const note = notes.find((n) => ENDS.includes(n.kind) && n.run === run.key) ?? endNote(run, changed)
  return [...waits, { note, at: note.at }]
}

function ofPlan(plan: Plan, notes: readonly Note[]): Found {
  const note = notes.find((n) => n.kind === 'plan-ready' && n.run === plan.key) ?? noPlanNote(plan)
  return { note, at: note.at }
}

function planNote(run: RunSummary, at: number): Note {
  const tasks = Math.max(run.task_count, run.task_statuses.length)
  return {
    id: `plan:${run.key}`,
    kind: 'plan-ready',
    title: `Plan ready: ${runTitle(run)}`,
    meta: joined(tasks === 1 ? '1 task' : `${tasks} tasks`, reposText(run)),
    lamp: 'hollow-red',
    at,
    run: run.key,
    read: true,
  }
}

// Why a run did not get into a branch, as the note on that try says it. repo is the one of several that stood in the way.
const KEPT_OUT: Record<string, (branch: string, repo?: string | null) => string> = {
  conflict: (branch, repo) => `${branch}${repo ? ` of ${repo}` : ''} and this run changed the same lines`,
  refused: (_, repo) => `git could not merge it${repo ? ` in ${repo}` : ''}`,
  checks: (_, repo) => `the checks${repo ? ` of ${repo}` : ''} fail on both together`,
  review: () => 'the final review did not take place',
  moved: (branch, repo) => `${branch}${repo ? ` of ${repo}` : ''} moved on while the checks ran`,
}

function endNote(run: RunSummary, at: number): Note {
  const { word, lamp } = runLook(run)
  const { done, total } = countTasks(run)
  const out = notIn(run) && run.not_taken
  const [title, meta] = out ? [`Not taken into ${wantedIn(run)}`, KEPT_OUT[out.state]?.(out.branch ?? 'your branch', out.repo)] : [word, `${done} of ${total} done`]
  return { id: `end:${run.key}`, kind: 'run-ended', title: `${title}: ${runTitle(run)}`, meta: joined(reposText(run), meta), lamp, at, run: run.key, read: true }
}

function noPlanNote(plan: Plan): Note {
  const lamp = plan.state === 'stopped' ? 'hollow-amber' : 'red'
  return { id: `plan:${plan.key}`, kind: 'plan-ready', title: `No plan: ${planTitle(plan)}`, meta: placesText(plan) || repoName(null), lamp, at: (plan.made ?? 0) * 1000, run: plan.key, read: true }
}

function taskNote(run: RunSummary, task: TaskStatus): Note {
  const name = task.title === task.id ? '' : task.title
  const repo = task.repo ?? reposText(run)
  const [title, meta] =
    task.status === 'NEEDS_INPUT'
      ? [`${task.id} has a question`, joined(repo, name)]
      : task.status === 'NEEDS_DECISION'
        ? [`${task.id} waits for your decision`, joined(repo, name)]
        : [`${name || task.id} waits on a person`, joined(repo, runTitle(run))]
  return { id: `task:${run.key}:${task.id}`, kind: 'needs-you', title, meta, lamp: 'hollow-red', at: 0, run: run.key, task: task.id, read: true, waiting: true }
}

function ofTerminal(terminal: TerminalInfo, notes: readonly Note[]): Found {
  const note = notes.find((n) => waitsOnYou(n) && n.terminal === terminal.id) ?? terminalNote(terminal)
  return { note: asks(note), at: note.at }
}

function terminalNote(terminal: TerminalInfo): Note {
  const who = terminal.name || terminal.harness || terminal.runs || terminal.title
  const { about, folder } = namesOf(terminal)
  return {
    id: `terminal:${terminal.id}`,
    kind: 'terminal',
    title: `${who} ${terminalLamp(terminal).word}`,
    meta: about.endsWith(folder) ? about : joined(folder, about),
    lamp: 'hollow-red',
    at: Date.parse(terminal.turn_since ?? '') || 0,
    terminal: terminal.id,
    read: true,
    waiting: true,
  }
}
