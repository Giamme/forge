// A run's stage (Z12): where it is on the way from a goal to shipped work, for the run page's stage
// strip. A pure function of the run's state, as the run list carries it.
//
//   Goal       no goal written yet
//   Plan       the planner is at work: no task yet
//   Approval   the plan waits for the user's approval
//   Work       tasks are not all done; the note says how many are ("5/8")
//   Review     every task is done: the checks or the final review are still to come, or ask for changes, or the review of
//              a try to take the work in never took place, or another run goes on from its work, or the run changed nothing
//   Shipped    the final review passed, so the work can go into the user's branch, or it was to go there and did not get in;
//              without a note, it is there
//
// forge's run list knows of a merge by hand, or through a pull request, once the run's page has asked git, or at once
// where a try to take the run in had failed before it. The files the run changed are known from the run's page alone.
import { finalVerdict, working, type RunSummary } from './forge'
import { countTasks, goesOn, hasBroken, judged, notIn, runWaitingWord, type Stated } from './status'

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
  alert: boolean // the stage is stuck on something: a failed task, a review that asks for changes, a question nothing works beside
}

// What the current stage says while a command of forge's own works on the whole run.
const AT_WORK: Record<string, string> = { review: 'under review', verify: 'checking', integrate: 'taking it in' }

// What kept a run out of your branch. All but the review that never took place stand at the last stage: the run got there.
const KEPT_OUT: Record<string, string> = { conflict: 'conflicts', refused: 'git refused', checks: 'checks fail', review: 'not reviewed', moved: 'to take in again' }

export function stageOf(run: Stated & Pick<RunSummary, 'goal'>, filesChanged?: number): StageOf {
  const { total, done } = countTasks(run)
  if (total === 0) return run.goal?.trim() ? { stage: 'plan', note: 'planning', alert: false } : { stage: 'goal', alert: false }
  if (run.approval === 'waiting') return { stage: 'approval', note: 'waits for you', alert: false }
  if (done < total) return { stage: 'work', note: `${done}/${total}`, alert: hasBroken(run) || (!working(run) && runWaitingWord(run) !== null) }
  const doing = run.at_work && (AT_WORK[run.at_work.command] ?? 'checking')
  if (doing || run.verification_status === 'RUNNING') return { stage: 'review', note: doing || 'checking', alert: false }
  if (run.landed) return { stage: 'shipped', alert: false }
  if (goesOn(run)) return { stage: 'review', note: 'goes on', alert: false }
  const out = notIn(run)
  if (out) return { stage: run.not_taken?.state === 'review' ? 'review' : 'shipped', note: KEPT_OUT[run.not_taken?.state ?? ''], alert: out.lamp === 'red' }
  if (run.verification_status === 'FAIL') return { stage: 'review', note: 'checks fail', alert: true }
  if (run.verification_status === 'INTERRUPTED') return { stage: 'review', note: 'checks stopped', alert: false }
  const review = judged(run)
  if (review === 'changes') return { stage: 'review', note: 'failed', alert: true }
  if (review === 'unclear') return { stage: 'review', note: 'no clear verdict', alert: false }
  if (filesChanged === 0) return { stage: 'review', note: 'changed nothing', alert: false }
  // Work merged after the review: whatever it said, the run is to be reviewed again.
  if (!finalVerdict(run)) return { stage: 'review', note: 'to review', alert: false }
  return run.final_review_outdated ? { stage: 'review', note: 'review outdated', alert: false } : { stage: 'shipped', note: 'to take in', alert: false }
}
