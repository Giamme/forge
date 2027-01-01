// The keys of a plan that did not run: change its goal, or throw it away. Its goal is not thrown away with it: it goes
// back to the composer.
import { Button } from '@/components/ui/button'
import { afterOf, goalOf, ofPlan, placesOf, type Plan } from '@/lib/plans'
import { usePrefsStore } from '@/lib/prefs'
import { useCommands } from '@/workbench/context'
import { takeGoal } from './take-goal'
import { useDiscardPlan } from './use-next-run'

// EditGoal puts the plan's goal back in the composer on Describe, to change it and plan it anew. What was
// being written there comes back with Undo. The goal of a stage is a part of a larger one, which its own run holds.
export function EditGoal({ plan, request }: { plan: Plan; request?: string | null }) {
  const prefs = usePrefsStore()
  const store = useCommands()
  const edit = () => {
    takeGoal(prefs, { goal: goalOf(prefs, plan, request), ...placesOf(plan), after: afterOf(plan), chat: ofPlan(plan) })
    store.openPlan(null)
  }
  if (plan.follows?.stage) return null
  return (
    <Button variant="outline" size="sm" onClick={edit}>
      Edit the goal
    </Button>
  )
}

// DiscardKey throws away a plan `forge run plan` made, after asking; no other plan has the key.
export function DiscardKey({ plan, request, label = 'Discard' }: { plan: Plan; request?: string | null; label?: string }) {
  const discard = useDiscardPlan()
  if (plan.made === null || plan.made === undefined) return null
  return (
    <Button variant="outline" onClick={() => discard(plan, { request, label })}>
      {label}
    </Button>
  )
}
