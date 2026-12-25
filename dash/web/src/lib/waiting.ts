// What waits for the person now, as the bell lists it: the tasks and the plans that Home's "Needs you" has, and the
// terminals. It is read from the runs and the terminals themselves, so it is there also when no note tells of it (its
// kind is switched off, or the notes were cleared), and gone the moment it is done. A note that told of it gives its
// words and its time; without one it has the words such a note would have (internal/notify needsNote, planNote).
import { repoName, repoOf, type RunSummary } from './forge'
import { planOnYou, waitsOnYou as taskWaits, type Aside } from './needs'
import { waitsOnYou, type Note } from './notifications'
import { runTitle } from './runview'
import { statusesOf } from './status'
import { namesOf } from './terminal-names'
import { terminalLamp, waitsForYou, type TerminalInfo } from './terminals'

type TaskStatus = RunSummary['task_statuses'][number]

const joined = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ')

export interface Waiting {
  notes: readonly Note[]
  runs: readonly RunSummary[] | undefined // undefined while forge's list is not there: the notes say what waits
  terminals: readonly TerminalInfo[]
  aside?: Aside // the plans the person took off the list
  now: number // epoch milliseconds
}

// waitingNow is what waits, as notes, the newest first. One whose time nobody knows has the time 0, and stands where
// its run last changed.
export function waitingNow({ notes, runs, terminals, aside, now }: Waiting): Note[] {
  const found: { note: Note; at: number }[] = runs
    ? runs.flatMap((run) => ofRun(run, notes, now, aside))
    : notes.filter((note) => waitsOnYou(note) && !note.terminal).map((note) => ({ note, at: note.at }))
  for (const terminal of terminals) if (waitsForYou(terminal)) found.push(ofTerminal(terminal, notes))
  return found.sort((a, b) => b.at - a.at).map(({ note }) => ({ ...note, lamp: 'hollow-red', waiting: true }))
}

function ofRun(run: RunSummary, notes: readonly Note[], now: number, aside?: Aside): { note: Note; at: number }[] {
  const changed = (run.updated ?? run.created ?? 0) * 1000
  const waits = statusesOf(run)
    .filter((task) => taskWaits(task.status))
    .map((task) => {
      const note = notes.find((n) => waitsOnYou(n) && n.run === run.key && n.task === task.id) ?? taskNote(run, task)
      return { note, at: note.at || changed }
    })
  if (!planOnYou(run, now / 1000, aside)) return waits
  const tasks = Math.max(run.task_count, run.task_statuses.length)
  const plan = notes.find((n) => n.kind === 'plan-ready' && n.run === run.key) ?? {
    id: `plan:${run.key}`,
    kind: 'plan-ready',
    title: `Plan ready: ${runTitle(run)}`,
    meta: joined(tasks === 1 ? '1 task' : `${tasks} tasks`, repoName(repoOf(run))),
    lamp: 'hollow-red',
    at: changed,
    run: run.key,
    read: true,
  }
  return [...waits, { note: plan, at: plan.at }]
}

function taskNote(run: RunSummary, task: TaskStatus): Note {
  const name = task.title === task.id ? '' : task.title
  const repo = repoName(repoOf(run))
  const [title, meta] =
    task.status === 'NEEDS_INPUT'
      ? [`${task.id} has a question`, joined(repo, name)]
      : task.status === 'NEEDS_DECISION'
        ? [`${task.id} waits for your decision`, joined(repo, name)]
        : [`${name || task.id} waits on a person`, joined(repo, runTitle(run))]
  return { id: `task:${run.key}:${task.id}`, kind: 'needs-you', title, meta, lamp: 'hollow-red', at: 0, run: run.key, task: task.id, read: true, waiting: true }
}

function ofTerminal(terminal: TerminalInfo, notes: readonly Note[]): { note: Note; at: number } {
  const note = notes.find((n) => waitsOnYou(n) && n.terminal === terminal.id) ?? terminalNote(terminal)
  return { note, at: note.at }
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
