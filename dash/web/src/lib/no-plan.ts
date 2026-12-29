// Why a goal came to no plan, as New run and Home say it: forge's sentence, and what helps in Plan settings.
import { explain, type Failure } from './failure'
import type { Plan } from './plans'

const ANOTHER = 'Another planner can do it: pick one in Plan settings.'

const HELPS: Record<string, string> = {
  no_plan: 'Say more in the goal, or have it done as one task: in Plan settings, Make a plan, Never.',
  refused: 'Plan it again: the next one is written anew.',
  sent_back: 'Say what is missing in the goal, or plan it again.',
  unassigned: 'The profile has none for their difficulty: pick another profile in Plan settings, or change this one.',
  no_planner: 'Pick one in Plan settings, or a profile that has one.',
  not_git: 'forge gives each task its own copy of a repository: run git init in the folder, or pick another.',
  not_yours: 'If you trust what is in it, run this in a terminal, then plan it again:',
  no_commit: 'Every task starts from the last commit: make the first one, then plan it again.',
  timeout: 'Give it more minutes in Plan settings, or a smaller goal.',
}

// noPlan is why a plan that is not there did not come; now is in seconds.
export function noPlan(plan: Pick<Plan, 'state' | 'failure' | 'error'>, now: number): Failure {
  if (plan.state === 'unknown') return { text: 'forge cannot read this plan.', passes: false, words: plan.error }
  const known = plan.failure
  if (known?.text) return explain(known.text, known, now, ANOTHER, HELPS)
  return { text: plan.state === 'stopped' ? 'The planning was cut off.' : 'The planning ended without a plan.', passes: false }
}
