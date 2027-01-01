// What waits for you, by kind: a task's question, a task forge stopped for your decision, a step outside
// forge, a run that stopped before its work was done, and a plan: at its approval, or one that did not come.
import { useCallback, useMemo } from 'react'
import { rootsOf, waitsForApproval, type RunSummary } from './forge'
import { usePlans, type Plan } from './plans'
import { usePref } from './prefs'
import { worksIn } from './projects'
import { notIn, runState, statusesOf } from './status'

export type Need = 'question' | 'decision' | 'step' | 'stopped' | 'plan'

export const NEEDS: readonly { need: Need; many: string }[] = [
  { need: 'question', many: 'Questions' },
  { need: 'decision', many: 'Decisions' },
  { need: 'step', many: 'Steps' },
  { need: 'stopped', many: 'Stopped runs' },
  { need: 'plan', many: 'Plans' },
]

// The statuses a task waits for you in, or a part of one.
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
// provider stopped it, its process is gone, or the checks or the final review did not pass what is done. Or it is done, and
// did not get into the branch it was wanted in. now is in epoch seconds. A solo run is its caller's to try again.
export function stoppedOnYou(run: RunSummary, now: number, aside: Aside = {}): boolean {
  if (run.kind !== 'plan' || run.removed || run.parent) return false
  const state = runState(run)
  if (state !== 'failed' && state !== 'stopped' && !notIn(run)) return false
  const at = run.updated ?? run.created
  if (at === null) return true
  return now - at <= STOPPED_DAYS * 86_400 && (aside[run.key] ?? 0) < at
}

// planOnYou: a plan waits for your approval, and you did not take it off the list. There it stays off, also when forge
// writes the last of it a moment later. now is in epoch seconds.
export function planOnYou(run: RunSummary, now: number, aside: Aside = {}): boolean {
  return waitsForApproval(run, now) && !(run.key in aside)
}

// plansBeside are the other plans of a plan's goal that wait for a yes: a goal can be planned more than once, and with one
// of them approved nobody has to look at the others.
export function plansBeside(runs: readonly RunSummary[], { key, goal, repo, repos }: Pick<Plan, 'key' | 'goal' | 'repo' | 'repos'>): RunSummary[] {
  const title = goal?.trim()
  const places = repos?.length ? repos.map(({ path }) => path) : [repo]
  const samePlaces = (run: RunSummary) => rootsOf(run).length === places.length && places.every((place) => worksIn(run, place))
  return title ? runs.filter((run) => run.key !== key && run.approval === 'waiting' && run.goal?.trim() === title && samePlaces(run)) : []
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
    for (const task of statusesOf(run)) if (waitsOnYou(task.status)) counts[NEED_OF[task.status]]++
    if (planOnYou(run, now, aside)) counts.plan++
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
    waiting: runs.filter((run) => statusesOf(run).some((t) => waitsOnYou(t.status, only))),
    stopped: has('stopped') ? runs.filter((run) => stoppedOnYou(run, now, aside) && !isPlan.has(run.key)).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0)) : [],
    failed: has('plan') ? [...failed] : [],
    plans: has('plan') ? runs.filter((run) => planOnYou(run, now, aside)) : [],
  }
}

// inAll is how much waits for you in all.
export function inAll(counts: Record<Need, number>): number {
  return Object.values(counts).reduce((sum, n) => sum + n, 0)
}

const NONE: Aside = {}

const changedAt = (run: RunSummary) => run.updated ?? run.created ?? 0

// putOff is what was taken off the list with some more: without the runs that are gone or that changed since, and the
// plans that wait no more.
export function putOff(aside: Aside, off: readonly RunSummary[], all: readonly RunSummary[]): Aside {
  const byKey = new Map(all.map((run) => [run.key, run]))
  const still = Object.entries(aside).filter(([key, at]) => {
    const run = byKey.get(key)
    return run && (run.approval === 'waiting' || changedAt(run) <= at)
  })
  return Object.fromEntries([...still, ...off.map((run) => [run.key, changedAt(run)] as const)])
}

// useAside is the runs and plans taken off the list, and the way to take some off.
export function useAside(): [Aside, (off: readonly RunSummary[], all: readonly RunSummary[]) => void] {
  const [aside, setAside] = usePref<Aside>(ASIDE_KEY, NONE, isAside)
  const put = useCallback(
    (off: readonly RunSummary[], all: readonly RunSummary[]) => {
      if (off.length) setAside(putOff(aside, off, all))
    },
    [aside, setAside],
  )
  return useMemo(() => [aside, put], [aside, put])
}
