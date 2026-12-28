// The runs around a run: the one whose work it goes on from, and the one that goes on from its own (forge run plan
// --after, forge run next). Each is a run with a page of its own; taking in the last one brings all of them.
import { useMemo } from 'react'
import type { RunSummary } from './forge'
import { useRuns } from './live'
import { planTitle, usePlans, type Plan } from './plans'
import { runTitle } from './runview'
import { runState, type RunState } from './status'

export interface Link {
  key: string
  title: string
  state: RunState | 'planning'
  landed: boolean // its work is in the user's branch
}

export interface Chain {
  before: Link | null
  then: Link | null // the newest, of several
}

export const NO_CHAIN: Chain = { before: null, then: null }

const linkOf = (run: RunSummary): Link => ({ key: run.key, title: runTitle(run), state: runState(run), landed: !!run.landed && !run.landed.remote })

export function chainOf(run: Pick<RunSummary, 'key' | 'after'>, runs: readonly RunSummary[], plans: readonly Plan[]): Chain {
  const before = run.after && runs.find((one) => one.key === run.after?.key)
  // forge lists a plan once it is made. A planning that came to nothing went no further.
  const planning = plans.find((plan) => plan.state === 'planning' && plan.follows?.key === run.key)
  const after = runs.filter((one) => one.after?.key === run.key && one.approval !== 'failed')
  const newest = after.length ? after.reduce((a, b) => ((b.created ?? 0) > (a.created ?? 0) ? b : a)) : null
  return {
    before: before ? linkOf(before) : null,
    then: planning ? { key: planning.key, title: planTitle(planning), state: 'planning', landed: false } : newest && linkOf(newest),
  }
}

// useChain is the chain around a run, for its page.
export function useChain(run: Pick<RunSummary, 'key' | 'after'> | undefined): Chain {
  const runs = useRuns().value?.runs
  const plans = usePlans().value
  return useMemo(() => (run ? chainOf(run, runs ?? [], plans ?? []) : NO_CHAIN), [run, runs, plans])
}
