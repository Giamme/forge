// A run's stage (Z12): where it is on the way from a goal to shipped work, for the run page's stage
// strip. A pure function of the run's state, as the run list carries it.
//
//   Goal       no goal written yet
//   Plan       the planner is at work: no task yet
//   Approval   the plan waits for the user's approval
//   Work       tasks are not all done; the note says how many are ("5/8")
//   Review     every task is done: verification or the final review is still to come, or asks for
//              changes, or was made before the last merges
//   Shipped    every task is done and the final review of it all passed
//
// forge's run list says nothing of a push or a pull request: those are the Finish line's, so Shipped
// is the end of what forge itself does.
import type { RunSummary } from './forge'

export const STAGES = ['goal', 'plan', 'approval', 'work', 'review', 'shipped'] as const
export type Stage = (typeof STAGES)[number]

export const STAGE_TITLES: Record<Stage, string> = {
  goal: 'Goal',
  plan: 'Plan',
  approval: 'Approval',
  work: 'Work',
  review: 'Review',
  shipped: 'Shipped',
}

export interface StageOf {
  stage: Stage
  note?: string // beside the stage's name: "5/8", "verifying"
  alert: boolean // the stage stopped on something: a failed task, a question, a review that asks for changes
}

// The statuses of a task that is done (status.ts counts the same).
const DONE = ['MERGED', 'PASS', 'NOCHANGES']
const STOPPED = ['FAIL', 'ERROR', 'CONFLICT', 'TIMEOUT', 'BLOCKED', 'NEEDS_INPUT', 'NEEDS_DECISION', 'EXTERNAL', 'IMPLEMENTED']

const sum = (counts: Record<string, number>, words: string[]) => words.reduce((total, word) => total + (counts[word] ?? 0), 0)

export function stageOf(run: Pick<RunSummary, 'goal' | 'counts' | 'task_count' | 'verification_status' | 'approval' | 'final_review' | 'final_review_outdated'>): StageOf {
  const total = Math.max(run.task_count, Object.values(run.counts).reduce((a, b) => a + b, 0))
  if (total === 0) return run.goal?.trim() ? { stage: 'plan', note: 'planning', alert: false } : { stage: 'goal', alert: false }
  if (run.approval === 'waiting') return { stage: 'approval', note: 'waits for you', alert: false }
  const done = sum(run.counts, DONE)
  if (done < total) return { stage: 'work', note: `${done}/${total}`, alert: sum(run.counts, STOPPED) > 0 }
  if (run.verification_status === 'RUNNING') return { stage: 'review', note: 'verifying', alert: false }
  if (run.verification_status === 'FAIL') return { stage: 'review', note: 'verification failed', alert: true }
  // Work merged after the review: whatever it said, the run is to be reviewed again.
  if (run.final_review && run.final_review_outdated) return { stage: 'review', note: 'review outdated', alert: false }
  if (run.final_review === 'PASS') return { stage: 'shipped', alert: false }
  if (run.final_review) return { stage: 'review', note: run.final_review.toLowerCase(), alert: true }
  return { stage: 'review', note: 'to review', alert: false }
}
