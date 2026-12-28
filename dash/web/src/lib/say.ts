// What a person can say to a task, and how (forge control steer, retry, retry --answer): the line under its session.
// Each asks first, with the exact forge command.
import { goingOn, tryText } from './acts'
import type { Ask } from './ask'
import { askOf } from './asks'
import type { CommandRequest } from './commands'
import type { RunDetail, Task } from './forge'
import { partsLeft } from './parts'
import { isDone } from './status'
import { waysOn } from './task-story'
import { atWork, sessionSteps } from './transcript'
import { ended } from './words'

export const STEER_MAX = 8000 // characters in one message (forge-control STEER_MAX)
export const STEER_QUEUE = 20 // messages forge keeps waiting at once for one task (STEER_QUEUE)
const LIVE_HARNESSES = ['claude', 'openclaude'] // the dwarfs that take a message while they work

export interface SayLine {
  // now: its dwarf reads it while it works. next: its next try does. start: its first try does. retry: it is tried again,
  // with these words or none. answer: what it asked. see: a form elsewhere takes the answer.
  kind: 'now' | 'next' | 'start' | 'retry' | 'answer' | 'see'
  hint: string // in the empty field; for see, the sentence that stands there
  action: string
  why?: string // where the words go, when they do not go to a dwarf at work
}

// sayLine is what a person can say to a task now; null for one that is done, or that forge takes no words for. Nobody
// reads what is said to one that is being split, or was, while its parts are worked on: each part takes words of its own.
export function sayLine(run: Pick<RunDetail, 'kind'>, task: Task): SayLine | null {
  const { id, status } = task
  if (run.kind !== 'plan' || isDone(status) || task.splitting || partsLeft(task).length) return null
  if (status === 'NEEDS_INPUT') return { kind: 'answer', hint: 'Your answer', action: 'Send' }
  if (status === 'NEEDS_DECISION') return { kind: 'see', hint: `${id} waits for your decision.`, action: 'Decide' }
  if (status === 'AWAITING') return { kind: 'see', hint: ended(askOf(task).title), action: 'Decide now' }
  if (status === 'EXTERNAL') return { kind: 'see', hint: `${id} is a step outside forge, and yours to do.`, action: 'See it' }
  if (waysOn(task).includes('retry')) return { kind: 'retry', hint: `Tell ${id} what to do differently`, action: 'Try again' }
  if (typeof task.steer_live === 'number') return { kind: 'now', hint: `Tell ${id} something while it works`, action: 'Send' }
  if (!atWork(task) && !sessionSteps(task).length) return { kind: 'start', hint: `Tell ${id} something before it starts`, action: 'Keep it', why: `${id} reads it when it starts.` }
  const step = sessionSteps(task).find((one) => one.state === 'running' && !one.shadow)
  const harness = step?.model?.harness
  const why =
    step?.role === 'qa'
      ? `${id} is in review: it reads this on its next try, if there is one.`
      : step?.role === 'dwarf' && harness && !LIVE_HARNESSES.includes(harness)
        ? `${harness} takes no words while it works: ${id} reads this on its next try.`
        : `${id} reads it on its next try.`
  return { kind: 'next', hint: `Tell ${id} something for its next try`, action: 'Keep it', why }
}

// answerAsk gives a task the answer to what it asked, and goes on with the run when nothing works on it.
export function answerAsk(run: RunDetail, task: Pick<Task, 'id'>, text: string): Ask {
  const { go, ...words } = goingOn(run, `${task.id} starts again with your answer`)
  return {
    title: `Send this answer to ${task.id}?`,
    ...words,
    action: 'Send',
    closeOnDone: true,
    request: { kind: 'control.answer', run: run.key, task: task.id, text, ...go },
  }
}

// retryAsk tries one task that stopped again: with another model, or with a word to its dwarf, when they are given.
export function retryAsk(run: RunDetail, task: Pick<Task, 'id'>, { dwarf, text }: { dwarf?: string; text?: string } = {}): Ask {
  // Its last sentence is the run's: goingOn ends it.
  const how = tryText([task.id], run).replace(/\.$/, '')
  const { go, ...words } = goingOn(run, text ? `${how}. Its dwarf reads what you wrote first` : how)
  return {
    title: `Try ${task.id} again${dwarf ? ` with ${dwarf}` : ''}?`,
    ...words,
    action: 'Try again',
    closeOnDone: true,
    request: { kind: 'control.retry', run: run.key, task: task.id, ...(dwarf ? { dwarf } : {}), ...(text ? { text } : {}), ...go },
  }
}

// sayAsk gives a message to the dwarf of a task: at its next step while it works, else with its next try.
export function sayAsk(run: Pick<RunDetail, 'key'>, task: Pick<Task, 'id'>, line: SayLine, text: string): Ask {
  const request = { kind: 'control.steer', run: run.key, task: task.id, text } as const
  if (line.kind === 'now')
    return {
      title: `Tell ${task.id} this now?`,
      text: 'Its dwarf reads it at its next step. If the try ends first, the next one gets it.',
      action: 'Send',
      closeOnDone: true,
      request: { ...request, now: true },
      choice: { label: 'Keep it for its next try instead', apply: (sent, on) => (on ? request : sent) as CommandRequest },
    }
  return {
    title: line.kind === 'start' ? `Tell ${task.id} this when it starts?` : `Keep this for ${task.id}'s next try?`,
    text: `${line.why ?? ''} It starts nothing by itself.`.trim(),
    action: 'Keep it',
    closeOnDone: true,
    request,
  }
}
