// Controls, a tab of the run page (Z12): the run's controls (its scheduler, its values, the models of
// the tasks not started) beside its finish line (how it ended, and what to do with it now).
import ControlsPanel from './controls'
import FinishLinePanel from './finish-line'

export default function RunControlsPanel() {
  return (
    <div data-slot="run-controls" className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section aria-label="Controls" className="min-h-0 min-w-0">
        <ControlsPanel />
      </section>
      <section aria-label="Finish line" className="min-h-0 min-w-0 border-l border-rule">
        <FinishLinePanel />
      </section>
    </div>
  )
}
