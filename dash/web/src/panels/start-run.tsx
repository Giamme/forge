// Start a run (E13, board 1): the Home layout's short form for a new run. Plan it plans the goal and opens
// New run on the plan; the header's New run opens the whole form.
import { RunForm } from './run-form'

export default function StartRunPanel() {
  return <RunForm compact />
}
