// Change log (E11, board 12 right): what people changed on the selected run, read from its control.log, the newest first,
// each with who made it: you for the app and forge-ui, the name a terminal gave for one made with `forge control`. What
// forge says back to a request is part of the request's line. A change made in a terminal shows at the run's next update.
import { Say } from '@/components/say'
import { ScrollBox } from '@/components/scroll-pre'
import { changesOf, useControls } from '@/lib/controls'
import { clock, useNow } from '@/lib/time'
import { usePickToDraw } from '@/workbench/context'
import { ControlsGate } from './controls-parts'

export default function ChangeLogPanel() {
  const [picked] = usePickToDraw()
  const data = useControls(picked.run)
  const now = useNow(60_000)
  return (
    <ScrollBox label="Changes to this run" data-slot="change-log" className="flex h-full min-h-0 flex-col overflow-auto">
      <ControlsGate data={data}>
        {(controls) => {
          const lines = changesOf(controls.log)
          if (!lines.length) return <Say>Nothing was changed on this run yet. What you or a terminal change shows here.</Say>
          return (
            <ol aria-label="Changes, newest first" className="m-0 list-none px-3 py-1.5">
              {lines.map((line, index) => (
                <li key={`${line.at ?? 0}:${index}`} className="border-b border-rule py-2 last:border-b-0">
                  <p className="m-0 [overflow-wrap:anywhere] text-body text-ink">
                    {line.task && <span className="mono-value text-ink-strong">{line.task} </span>}
                    {line.what}
                    {line.change && <span className="text-ink-2"> {line.change}</span>}
                  </p>
                  {line.refused && <p className="m-0 [overflow-wrap:anywhere] text-body text-alert-ink">forge refused: {line.refused}</p>}
                  <p className="m-0 mono-meta text-muted-foreground" title={line.at ? new Date(line.at * 1000).toLocaleString() : undefined}>
                    {line.who}, {clock(line.at, now)}
                  </p>
                </li>
              ))}
            </ol>
          )
        }}
      </ControlsGate>
    </ScrollBox>
  )
}
