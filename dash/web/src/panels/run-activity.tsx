// RunActivity is how the runs ended, day by day: a column for each of the last days, a block for each run
// (as the strip has one for each task), in the lamp of how it ended. Its legend says the sums in words.
// Pointing at a day, or the arrow keys once it has the focus, says that day's; a press opens its runs in All
// runs, or tells the panel that has the runs below it (onDay), which marks the day it keeps (day).
import { useId, useMemo, useState, type KeyboardEvent } from 'react'
import { Lamp } from '@/components/forge/lamp'
import type { RunSummary } from '@/lib/forge'
import { countWords, ENDING_LAMP, ENDINGS, endedByDay, sumOf, type Day, type Ending } from '@/lib/results'
import { RUN_STATES } from '@/lib/status'
import { cn } from '@/lib/utils'
import { endedRunsAddress } from '@/workbench/bar-views'
import { useCommands } from '@/workbench/context'

const BLOCK = [7, 12] // px, a run's height: as tall as the fullest day leaves it
const GAP = 2 // px, between two blocks
const LOWEST = 40 // px, the plot of a quiet month

const FILL: Record<Ending, string> = {
  finished: 'bg-lamp-green',
  stopped: 'border-[1.5px] border-lamp-amber',
  failed: 'bg-lamp-red',
}

const dayWords = (at: number) => new Date(at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const shortDay = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

export interface RunActivityProps {
  runs: readonly RunSummary[]
  now: number
  days?: number
  height?: number
  day?: string | null
  onDay?: (key: string) => void
  className?: string
}

export function RunActivity({ runs, now, days = 28, height = 72, day: kept, onDay, className }: RunActivityProps) {
  const store = useCommands()
  const base = useId().replace(/:/g, '')
  const list = useMemo(() => endedByDay(runs, days, now), [runs, days, now])
  const [shown, setShown] = useState<number | null>(null)
  const sum = sumOf(list)
  const total = sum.finished + sum.stopped + sum.failed
  const weeks = days % 7 === 0 ? `${days / 7} weeks` : `${days} days`
  if (total === 0) return <p className={cn('m-0 px-3 py-3 text-[13px] text-muted-foreground', className)}>No run ended in the last {weeks}.</p>

  const most = Math.max(...list.map((day) => day.total))
  // A block for each run while the fullest day has room for them, else columns to the same scale.
  const room = Math.floor((height + GAP) / most) - GAP
  const block = room >= BLOCK[0] ? Math.min(BLOCK[1], room) : null
  const plot = block ? Math.max(LOWEST, most * (block + GAP) - GAP) : height
  const open = (day: Day) => {
    if (day.total === 0) return
    if (onDay) onDay(day.key)
    else store.go(endedRunsAddress(day.key))
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const at = shown ?? days - 1
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: days - 1 }[event.key]
    if (to !== undefined) setShown(Math.max(0, Math.min(days - 1, to)))
    else if (event.key === 'Enter' && shown !== null) open(list[shown])
    else return
    event.preventDefault()
  }
  const day = shown === null ? undefined : list[shown]
  return (
    <div data-slot="run-activity" className={cn('flex flex-col gap-2 px-3 pt-2.5 pb-2.5', className)}>
      <ul aria-label={`How the runs of the last ${weeks} ended`} className="m-0 flex list-none flex-wrap items-center gap-x-3.5 gap-y-1 p-0 text-[12px] text-ink-2">
        {ENDINGS.filter((ending) => sum[ending] > 0).map((ending) => (
          <li key={ending} className="inline-flex items-center gap-1.5">
            <Lamp state={ENDING_LAMP[ending]} decorative />
            <span>
              <b className="font-semibold tabular-nums text-ink-strong">{sum[ending]}</b> {RUN_STATES[ending].word.toLowerCase()}
            </span>
          </li>
        ))}
      </ul>
      <div className="relative">
        <div
          role="listbox"
          aria-label="Runs that ended, by day"
          aria-orientation="horizontal"
          aria-activedescendant={shown === null ? undefined : `${base}-${shown}`}
          tabIndex={0}
          onFocus={() => setShown((at) => at ?? days - 1)}
          onBlur={() => setShown(null)}
          onKeyDown={onKeyDown}
          onPointerLeave={(event) => event.currentTarget !== document.activeElement && setShown(null)}
          // The line under the days is one of its own: as a border it would go round the corners, which are the ring's.
          className="relative flex items-end rounded-small pb-px outline-offset-4 after:absolute after:inset-x-0 after:bottom-0 after:border-b after:border-rule-2"
          style={{ height: plot + 1 }}
        >
          {list.map((d, i) => (
            <div
              key={d.key}
              id={`${base}-${i}`}
              role="option"
              aria-selected={i === shown}
              aria-label={`${dayWords(d.at)}: ${countWords(d.counts)}${d.key === kept ? ', shown below' : ''}`}
              onPointerEnter={() => setShown(i)}
              onClick={() => open(d)}
              className={cn(
                'flex h-full min-w-0 flex-1 flex-col justify-end px-px',
                i === shown && 'bg-key-hover',
                d.key === kept && 'rounded-t-small tile-on',
                d.total > 0 && 'cursor-pointer',
              )}
            >
              <Column day={d} block={block} height={plot} most={most} />
            </div>
          ))}
        </div>
        {day && shown !== null && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-full z-10 mb-1 rounded-small border border-rule-2 bg-module-2 px-2 py-1 text-[12px] whitespace-nowrap text-ink-2 shadow-pop"
            // Under the pointer's day, and never past either end of the chart.
            style={{ left: `${((shown + 0.5) / days) * 100}%`, transform: `translateX(-${(shown / Math.max(1, days - 1)) * 100}%)` }}
          >
            <span className="font-semibold text-ink-strong">{dayWords(day.at)}</span> {countWords(day.counts)}
          </div>
        )}
        <div aria-hidden="true" className="flex pt-1 mono-meta text-[11px] leading-4 text-muted-foreground">
          {list.map((d, i) => (
            // A label each week, counted back from today, which has the last one.
            <span key={d.key} className="relative h-4 min-w-0 flex-1">
              {i === days - 1 ? <span className="absolute right-0 whitespace-nowrap">Today</span> : (days - 1 - i) % 7 === 0 ? <span className="absolute left-0 whitespace-nowrap">{shortDay(d.at)}</span> : null}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

function Column({ day, block, height, most }: { day: Day; block: number | null; height: number; most: number }) {
  if (block)
    return (
      <span className="mx-auto flex w-full max-w-[18px] flex-col-reverse" style={{ gap: GAP }}>
        {ENDINGS.flatMap((ending) =>
          Array.from({ length: day.counts[ending] }, (_, i) => <i key={`${ending}${i}`} data-ending={ending} className={cn('box-border block w-full rounded-[1.5px]', FILL[ending])} style={{ height: block }} />),
        )}
      </span>
    )
  const there = ENDINGS.filter((ending) => day.counts[ending] > 0)
  const room = height - GAP * (ENDINGS.length - 1)
  return (
    <span className="mx-auto flex w-full max-w-[18px] flex-col-reverse" style={{ gap: GAP }}>
      {there.map((ending, i) => (
        <i
          key={ending}
          data-ending={ending}
          className={cn('box-border block w-full', FILL[ending], i === there.length - 1 && 'rounded-t-[4px]')}
          style={{ height: Math.max(2, (day.counts[ending] / most) * room) }}
        />
      ))}
    </span>
  )
}
