// What waits for you, by kind: a task's question, a task forge stopped for your decision, a step outside
// forge, a run that stopped before its work was done, and a plan: at its approval, or one that did not come.
import { useCallback, useMemo } from 'react'
import { waitsForApproval, type RunSummary } from './forge'
import { usePlans, type Plan } from './plans'
import { usePref } from './prefs'
import { runState } from './status'

export type Need = 'question' | 'decision' | 'step' | 'stopped' | 'plan'

export const NEEDS: readonly { need: Need; many: string }[] = [
  { need: 'question', many: 'Questions' },
  { need: 'decision', many: 'Decisions' },
  { need: 'step', many: 'Steps' },
  { need: 'stopped', many: 'Stopped runs' },
  { need: 'plan', many: 'Plans' },
]

// The statuses a task waits for you in (lib/forge waitingOnYou counts the same).
const NEED_OF: Record<string, Need> = { NEEDS_INPUT: 'question', NEEDS_DECISION: 'decision', EXTERNAL: 'step' }

// waitsOnYou tells whether a task's status waits for you, for one kind of thing when given.
export function waitsOnYou(status: string, only?: Need | null): boolean {
  const need = NEED_OF[status]
  return !!need && (!only || need === only)
}

// STOPPED_DAYS: a run that stopped needs you for three days. One left longer was given up, and Runs still has it.
export const STOPPED_DAYS = 3

// Aside is the runs the person took off the list, each with when it had last changed then: once it changes again,
// it is back.
export type Aside = Readonly<Record<string, number>>

export const ASIDE_KEY = 'needs.aside'

export function isAside(value: unknown): value is Aside {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every((at) => typeof at === 'number')
}

// stoppedOnYou: nothing works on the run, no task of it asks something, and its work is not done: a task failed, the
// provider stopped it, its process is gone, or the checks or the final review did not pass what is done. now is in
// epoch seconds. A solo run is its caller's to try again.
export function stoppedOnYou(run: RunSummary, now: number, aside: Aside = {}): boolean {
  if (run.kind !== 'plan' || run.removed || run.parent) return false
  const state = runState(run)
  if (state !== 'failed' && state !== 'stopped') return false
  const at = run.updated ?? run.created
  if (at === null) return true
  return now - at <= STOPPED_DAYS * 86_400 && (aside[run.key] ?? 0) < at
}

// failedPlans are the plannings the app started that came to no plan, in the last days: each stays until its goal is
// planned again or it is thrown away. now is in epoch seconds.
export function failedPlans(plans: readonly Plan[] | undefined, now: number): Plan[] {
  return (plans ?? []).filter((plan) => (plan.state === 'failed' || plan.state === 'stopped') && now - (plan.made ?? 0) <= STOPPED_DAYS * 86_400)
}

export function useFailedPlans(now: number): Plan[] {
  const { value } = usePlans()
  return useMemo(() => failedPlans(value, now), [value, now])
}

// needsOf counts what waits for you, by kind; failed are the plannings that came to no plan. forge's run list has one of
// those too once it had tasks: it counts once. now is in epoch seconds.
export function needsOf(runs: readonly RunSummary[], now: number, aside: Aside = {}, failed: readonly Plan[] = []): Record<Need, number> {
  const counts: Record<Need, number> = { question: 0, decision: 0, step: 0, stopped: 0, plan: failed.length }
  for (const run of runs) {
    for (const task of run.task_statuses) if (waitsOnYou(task.status)) counts[NEED_OF[task.status]]++
    if (waitsForApproval(run, now)) counts.plan++
    else if (stoppedOnYou(run, now, aside) && !failed.some((plan) => plan.key === run.key)) counts.stopped++
  }
  return counts
}

// Items is what waits for you, in the order a list has it.
export interface Items {
  waiting: RunSummary[] // the runs with a task that asks something
  stopped: RunSummary[] // the last one first
  failed: Plan[]
  plans: RunSummary[] // at their approval
}

// itemsOf sorts what waits for you, all of it or one kind.
export function itemsOf(runs: readonly RunSummary[], now: number, aside: Aside, failed: readonly Plan[], only: Need | null = null): Items {
  const has = (need: Need) => !only || only === need
  const isPlan = new Set(failed.map((plan) => plan.key))
  return {
    waiting: runs.filter((run) => run.task_statuses.some((t) => waitsOnYou(t.status, only))),
    stopped: has('stopped') ? runs.filter((run) => stoppedOnYou(run, now, aside) && !isPlan.has(run.key)).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0)) : [],
    failed: has('plan') ? [...failed] : [],
    plans: has('plan') ? runs.filter((run) => waitsForApproval(run, now)) : [],
  }
}

// inAll is how much waits for you in all.
export function inAll(counts: Record<Need, number>): number {
  return Object.values(counts).reduce((sum, n) => sum + n, 0)
}

const NONE: Aside = {}

// useAside is the runs taken off the list, and the way to take one off. A run that is gone, or that changed since, is
// forgotten as another one is added.
export function useAside(): [Aside, (run: RunSummary, all: readonly RunSummary[]) => void] {
  const [aside, setAside] = usePref<Aside>(ASIDE_KEY, NONE, isAside)
  const put = useCallback(
    (run: RunSummary, all: readonly RunSummary[]) => {
      const changed = new Map(all.map((r) => [r.key, r.updated ?? r.created ?? 0]))
      const still = Object.entries(aside).filter(([key, at]) => (changed.get(key) ?? Infinity) <= at)
      setAside({ ...Object.fromEntries(still), [run.key]: run.updated ?? run.created ?? 0 })
    },
    [aside, setAside],
  )
  return useMemo(() => [aside, put], [aside, put])
}
