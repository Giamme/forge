// Splitting a task into parts (forge run split): whether forge takes a task for it, what the app says while a planner
// reads one, and what came of it. lib/acts.ts has the dialog that asks first. The app's own notices tell of it in the
// same words (internal/notify words.go; notice-words.test.ts holds both to them).
import { explain, type Failure } from './failure'
import type { RunDetail, RunSplit, Task } from './forge'
import { duration } from './time'

// What a run without a record of splits allows (scripts/forge_decompose.py DEFAULT_LIMITS).
const LIMITS = { depth: 2, nodes: 24 }

// What a task can be split from: it stopped, and nothing was wrong with the way to it. forge takes more, but a merge
// conflict or a harness that broke is no smaller in two parts.
const SPLITS = ['NEEDS_DECISION', 'FAIL', 'TIMEOUT', 'UNKNOWN']

// maySplit: forge would ask a planner about this task. A run has a limit to how deep its tasks are split, and to how many
// parts it has in all.
export function maySplit(run: Pick<RunDetail, 'kind' | 'removed' | 'decomposition'>, task: Pick<Task, 'id' | 'status' | 'dwarf' | 'stopped' | 'decomposition'>): boolean {
  if (run.kind !== 'plan' || run.removed || !SPLITS.includes(task.status) || task.stopped?.why === 'empty') return false
  if (task.decomposition?.sub || task.dwarf === 'external' || task.dwarf === 'script') return false
  const { depth, nodes } = run.decomposition?.limits ?? LIMITS
  return task.id.split('/').length <= depth && (run.decomposition?.subtasks ?? 0) + 2 <= nodes
}

// atWorkOn is the task that a planner reads now, for you: one of a run at a time.
export const atWorkOn = ({ split }: Pick<RunDetail, 'split'>): string | null => (split?.state === 'working' ? split.task : null)

// The forge commands that the parts can wait for, once they are written: they hold the plan until they end.
const WAITS: Record<string, string> = { run: 'the run to end', verify: 'the checks', review: 'the final review', integrate: 'the run to be taken in' }

type Splitting = NonNullable<Task['splitting']>

// splittingNow is what the planner does with a task, short, for a row of a list; now is in epoch seconds.
export function splittingNow({ at, waits }: Splitting, now: number): string | undefined {
  if (waits) return `its parts wait for ${WAITS[waits] ?? 'what forge does now'}`
  return at === null ? undefined : duration(Math.max(0, now - at))
}

// splittingText is the same as a sentence, for the task's page.
export function splittingText({ at, waits }: Splitting, now: number): string {
  if (waits) return `Its parts are ready, and wait for ${WAITS[waits] ?? 'what forge does on the run now'}.`
  return `The planner reads it, to split it into parts${at === null ? '' : ` (${duration(Math.max(0, now - at))})`}.`
}

// splitSaid is what came of a split that you hear of, as a title and its reason: the planner keeps the task whole, there
// are no parts, or there are and the run stands still. null for one that went well, was stopped or is under way.
export function splitSaid({ task, state, text, words, parts }: Pick<RunSplit, 'task' | 'state' | 'text' | 'words' | 'parts'>): { title: string; why: string } | null {
  switch (state) {
    case 'whole':
      return { title: `The planner keeps ${task} in one piece`, why: text ?? '' }
    case 'failed':
    case 'refused':
      return { title: `${task} was not split into parts`, why: words || text || '' }
    case 'split':
      return text ? { title: `${task} is in ${parts === 1 ? '1 part' : `${parts} parts`}, but its run did not go on`, why: words ?? '' } : null
  }
  return null
}

// splitOf is the last split asked for this task that gave it no parts, for as long as nothing went on with it since.
export function splitOf(run: Pick<RunDetail, 'split'>, task: Pick<Task, 'id' | 'splitting' | 'executions'>): RunSplit | null {
  const { split } = run
  if (!split || split.task !== task.id || task.splitting || split.state === 'working' || split.state === 'split') return null
  return task.executions.some((step) => (step.started ?? 0) > split.at) ? null : split
}

const ANOTHER = 'Another planner can do it.'
const HELPS: Record<string, string> = {
  no_plan: 'Another planner may see how to divide it.',
  refused: 'Ask it again: the parts are written anew then.',
  timeout: 'Another planner may be faster.',
}

// whyNoParts is why a task has no parts although a planner was asked, with what helps; now is in epoch seconds.
export function whyNoParts(split: RunSplit, now: number): Failure {
  const said = splitSaid(split)
  if (!said) return { text: `The planner was cut off before it split ${split.task}.`, passes: true }
  const text = `${said.title}.`
  if (split.state !== 'failed' || !split.failure?.text) return { text, passes: split.state !== 'failed', why: split.text ?? undefined, words: split.words ?? undefined }
  const known = explain(split.failure.text, split.failure, now, ANOTHER, HELPS)
  return { ...known, text, why: [known.text, known.why].filter(Boolean).join(' ') }
}
