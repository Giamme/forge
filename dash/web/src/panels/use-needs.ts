// What waits for you, as Home and the panel Needs you list it, and whether it can show: a question, or why a run stopped,
// comes with the run's own details, and a list that grows row by row as they come moves all that is under it.
import type { RunSummary } from '@/lib/forge'
import { useRuns, useRunsRead } from '@/lib/live'
import { itemsOf, needsOf, useAside, useFailedPlans, type Need } from '@/lib/needs'
import { usePlans, type Plan } from '@/lib/plans'
import { useNow } from '@/lib/time'

// How many runs that stopped the list has: each is read whole. All runs has the others.
export const STOPPED = 3

export interface Needs {
  runs?: RunSummary[]
  error?: string
  loading: boolean
  failed: Plan[]
  counts: Record<Need, number>
  ready: boolean // forge has answered for all of it
}

export function useNeeds(): Needs {
  const { value, error, loading } = useRuns()
  const plans = usePlans()
  const now = useNow(60_000) / 1000
  const [aside] = useAside()
  const failed = useFailedPlans(now)
  const runs = value?.runs
  const { waiting, stopped } = itemsOf(runs ?? [], now, aside, failed)
  const read = useRunsRead([...waiting, ...stopped.slice(0, STOPPED)].map((run) => run.key))
  return { runs, error, loading, failed, counts: needsOf(runs ?? [], now, aside, failed), ready: !loading && !plans.loading && read }
}
