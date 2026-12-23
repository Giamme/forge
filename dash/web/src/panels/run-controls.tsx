// Controls, a tab of the run page (Z12): what a person can still change on the run (its controls), then the run itself:
// its retro, the notes for whoever goes on with it, where it lives, a copy to share, and its end. One column, the
// things one reaches for first at its top.
import { Reading } from '@/components/say'
import { finished, useControls } from '@/lib/controls'
import { usePickToDraw } from '@/workbench/context'
import { RunControls } from './controls'
import { ControlsGate } from './controls-parts'
import { RunRecord } from './finish-line'
import { SettingsColumn } from './setting-parts'

export default function RunControlsPanel() {
  const [picked] = usePickToDraw()
  const data = useControls(picked.run)
  const run = data.run.value
  if (!run) return <Reading what="the run" error={data.run.error} />
  return (
    <SettingsColumn key={run.key} slot="run-controls">
      {run.kind === 'plan' && (
        <ControlsGate data={data}>{(controls) => (finished(controls) ? null : <RunControls controls={controls} run={run} again={data.again} />)}</ControlsGate>
      )}
      <RunRecord run={run} />
    </SettingsColumn>
  )
}
