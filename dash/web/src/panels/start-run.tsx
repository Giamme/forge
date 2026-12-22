// Start a run (E13, board 1): the goal of the next run on New run's first step. Enter talks it over with a
// model first (the Chat screen); Plan it skips the talk and plans the text as the goal, with the settings
// of Plan settings.
import { NextRunComposer } from './next-run'

export default function StartRunPanel() {
  return (
    <div data-slot="start-run" aria-label="Start a run" role="group" className="flex h-full min-h-0 flex-col gap-1.5 overflow-auto px-3 py-2.5">
      <NextRunComposer label="What should this run do?" placeholder="What should this run do? A sentence, or a short spec." />
    </div>
  )
}
