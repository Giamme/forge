// Change log (E11, board 12 right): the selected run's last changes, read from its control.log, newest
// first, each with who made it: `ui` for the app and forge-ui, the name a terminal gave for one made
// with `forge control`, `scheduler` for its answers to a queued request. A change made in a terminal
// shows at the run's next update.
import { ScrollBox } from '@/components/scroll-pre'
import { logLine, useControls } from '@/lib/controls'
import { clock, useNow } from '@/lib/time'
import { usePickToDraw } from '@/workbench/context'
import { ControlsGate, Note } from './controls-parts'

export default function ChangeLogPanel() {
  const [picked] = usePickToDraw()
  const data = useControls(picked.run)
  const now = useNow(60_000)
  return (
    <ScrollBox label="Changes to this run" data-slot="change-log" className="flex h-full min-h-0 flex-col overflow-auto">
      <ControlsGate data={data}>
        {(controls) =>
          controls.log.length === 0 ? (
            <Note>No change yet. Changes made here, in forge-ui or with forge control show here, with who made them.</Note>
          ) : (
            <ol aria-label="Changes, newest first" className="m-0 list-none py-1.5 pl-0">
              {controls.log.map((entry, index) => {
                const line = logLine(entry)
                return (
                  <li key={`${entry.at ?? 0}:${index}`} className="flex gap-2 px-3 py-1.5 font-mono text-[12px] leading-[18px]">
                    <span className="min-w-[38px] flex-none whitespace-nowrap text-muted-foreground" title={entry.at ? new Date(entry.at * 1000).toLocaleString() : undefined}>
                      {clock(entry.at, now)}
                    </span>
                    <span className="w-[66px] flex-none truncate text-muted-foreground" title={line.who}>
                      {line.who}
                    </span>
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-ink">
                      {line.what}
                      {line.change && <span className="text-muted-foreground"> · {line.change}</span>}
                    </span>
                  </li>
                )
              })}
            </ol>
          )
        }
      </ControlsGate>
    </ScrollBox>
  )
}
