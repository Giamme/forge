// What Home shows of the work that is going on.
import { useRuns, useRunsRead } from '@/lib/live'
import { useUnlistedPlans } from '@/lib/plans'
import { runState } from '@/lib/status'

export const DETAILED = 3 // how many runs say what their agents do: each is read live

// useAtWork is what works now, the last changed first: the runs, and the plans being made, which forge's run list does not
// have yet.
export function useAtWork() {
  const all = useRuns()
  const plans = useUnlistedPlans().filter((plan) => plan.state === 'planning')
  const runs = (all.value?.runs ?? []).filter((run) => runState(run) === 'running').sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
  return { runs, plans, loading: !all.value }
}

// useWorkRead is whether the card can show whole: the runs that say what their agents do were read.
export function useWorkRead(): boolean {
  return useRunsRead(useAtWork().runs.slice(0, DETAILED).map((run) => run.key))
}
