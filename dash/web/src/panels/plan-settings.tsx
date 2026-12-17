// Plan settings (E13, board 4, left): the goal of a new run, its repository and how forge plans it. With
// a plan in view, its key reads Plan again: a new plan from the same goal and settings, the first one
// kept until it is discarded.
import { usePickedPlan } from '@/workbench/context'
import { RunForm } from './run-form'

export default function PlanSettingsPanel() {
  const [plan] = usePickedPlan()
  return <RunForm again={plan !== null} />
}
