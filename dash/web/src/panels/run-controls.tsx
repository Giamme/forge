// Controls, a tab of the run page (Z12): the run's controls (its scheduler, its values, the models of
// the tasks not started) beside its finish line (how it ended, and what to do with it now).
import ControlsPanel from './controls'
import FinishLinePanel from './finish-line'

export default function RunControlsPanel() {
  return (
    <div className="@container/both h-full">
      <div data-slot="run-controls" className="grid h-full min-h-0 grid-cols-1 overflow-auto @[640px]/both:grid-cols-2 @[640px]/both:overflow-visible">
        <section aria-label="Controls" className="min-w-0 @[640px]/both:min-h-0">
          <ControlsPanel />
        </section>
        <section aria-label="Finish line" className="min-w-0 border-t border-rule @[640px]/both:min-h-0 @[640px]/both:border-t-0 @[640px]/both:border-l">
          <FinishLinePanel />
        </section>
      </div>
    </div>
  )
}
