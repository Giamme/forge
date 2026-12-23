// What waits for you, by kind: a task's question, a task forge stopped for your decision, a step outside
// forge, and a plan at its approval.
import { waitsForApproval, type RunSummary } from './forge'

export type Need = 'question' | 'decision' | 'step' | 'plan'

export const NEEDS: readonly { need: Need; many: string }[] = [
  { need: 'question', many: 'Questions' },
  { need: 'decision', many: 'Decisions' },
  { need: 'step', many: 'Steps' },
  { need: 'plan', many: 'Plans' },
]

// The statuses a task waits for you in (lib/forge waitingOnYou counts the same).
const NEED_OF: Record<string, Need> = { NEEDS_INPUT: 'question', NEEDS_DECISION: 'decision', EXTERNAL: 'step' }

// waitsOnYou tells whether a task's status waits for you, for one kind of thing when given.
export function waitsOnYou(status: string, only?: Need | null): boolean {
  const need = NEED_OF[status]
  return !!need && (!only || need === only)
}

// needsOf counts what waits for you, by kind. now is in epoch seconds.
export function needsOf(runs: readonly RunSummary[], now: number): Record<Need, number> {
  const counts: Record<Need, number> = { question: 0, decision: 0, step: 0, plan: 0 }
  for (const run of runs) {
    for (const task of run.task_statuses) if (waitsOnYou(task.status)) counts[NEED_OF[task.status]]++
    if (waitsForApproval(run, now)) counts.plan++
  }
  return counts
}
