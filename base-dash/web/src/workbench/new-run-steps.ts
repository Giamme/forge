// New run's three steps, and which one shows (Z13).

export const STEPS = [
  { id: 'describe', title: 'Describe' },
  { id: 'plan', title: 'Plan' },
  { id: 'approve', title: 'Approve' },
] as const

export type StepState = 'done' | 'now' | 'next'

// stepStates says, for the tab the address shows and the picked plan's step (lib/plans stepOf: 1 a
// new goal, 2 planning, 3 waiting for approval, 4 started), which step is shown and which are done.
export function stepStates(tab: string | null | undefined, step: number): StepState[] {
  const shown = tab === 'plan' ? (step >= 3 ? 2 : 1) : 0
  return STEPS.map((_, i) => (i === shown ? 'now' : step > i + 1 ? 'done' : 'next'))
}
