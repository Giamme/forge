// A run's stage (Z12): where it is on the way from a goal to shipped work, for the run page's stage
// strip. A pure function of the run's state, as the run list carries it.
//
//   Goal       no goal written yet
//   Plan       the planner is at work: no task yet
//   Approval   the plan waits for the user's approval
//   Work       tasks are not all done; the note says how many are ("5/8")
//   Review     every task is done: the checks or the final review are still to come, or ask for changes
//   Shipped    the final review passed, so the work can go into the user's branch; without a note, it is there
//
// A merge by hand or through a pull request is not known to forge's run list: such a run stays at Review.
import { finalVerdict, working, type RunSummary } from './forge'
import { countTasks, type Stated } from './status'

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

// What the current stage says while a command of forge's own works on the whole run.
const AT_WORK: Record<string, string> = { review: 'under review', verify: 'checking', integrate: 'taking it in' }

export function stageOf(run: Stated & Pick<RunSummary, 'goal' | 'landed'>): StageOf {
  const { total, done, broken } = countTasks(run)
  if (total === 0) return run.goal?.trim() ? { stage: 'plan', note: 'planning', alert: false } : { stage: 'goal', alert: false }
  if (run.approval === 'waiting') return { stage: 'approval', note: 'waits for you', alert: false }
  const asks = (run.counts.NEEDS_INPUT ?? 0) + (run.counts.NEEDS_DECISION ?? 0) + (run.counts.EXTERNAL ?? 0)
  if (done < total) return { stage: 'work', note: `${done}/${total}`, alert: broken + asks > 0 || !working(run) }
  const doing = run.at_work && (AT_WORK[run.at_work.command] ?? 'checking')
  if (doing || run.verification_status === 'RUNNING') return { stage: 'review', note: doing || 'checking', alert: false }
  if (run.landed) return { stage: 'shipped', alert: false }
  if (run.verification_status === 'FAIL') return { stage: 'review', note: 'checks fail', alert: true }
  // Work merged after the review: whatever it said, the run is to be reviewed again.
  const verdict = finalVerdict(run)
  if (verdict && run.final_review_outdated) return { stage: 'review', note: 'review outdated', alert: false }
  if (verdict) return verdict.toUpperCase() === 'PASS' ? { stage: 'shipped', note: 'to take in', alert: false } : { stage: 'review', note: 'asks for changes', alert: true }
  return { stage: 'review', note: 'to review', alert: false }
}
