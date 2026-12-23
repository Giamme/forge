// RunTimeline is the run on the clock: a lane for each task, in the order they started, with a bar for each
// step it took. A dwarf's work is plain and a review has the lamp of its verdict, so a lane reads as the task
// went: work, a failed review, more work, a passed one. A dashed line is a task that could start and waited
// for a slot. Pointing at a bar says it; a lane picks its task, as a row of Tasks does.
import { Lamp } from '@/components/forge/lamp'
import { Tip } from '@/components/tooltip-button'
import type { RunDetail } from '@/lib/forge'
import { taskLook } from '@/lib/status'
import { nowText, taskTime } from '@/lib/tasknow'
import { duration, span } from '@/lib/time'
import { lanesOf, laneWords, spanOf, tickWords, ticksOf, type Bar, type BarKind, type Lane, type Span } from '@/lib/timeline'
import { cn } from '@/lib/utils'

const FILL: Record<BarKind, string> = {
  work: 'bg-muted-foreground',
  passed: 'bg-lamp-green',
  failed: 'bg-lamp-red',
  stopped: 'border-[1.5px] border-lamp-amber',
  now: 'bg-lamp-amber',
}

const LEGEND: { kind: BarKind; words: string }[] = [
  { kind: 'work', words: 'a dwarf works' },
  { kind: 'passed', words: 'review passed' },
  { kind: 'failed', words: 'review or step failed' },
  { kind: 'stopped', words: 'stopped before it ended' },
  { kind: 'now', words: 'at work now' },
]

// A wait shorter than this share of the run (%) is the scheduler's own pace, and too short to draw.
const LEAST_WAIT = 1.5

const COLUMNS = 'grid grid-cols-[minmax(120px,176px)_minmax(320px,1fr)_64px] items-center gap-x-3'

interface RunTimelineProps {
  run: RunDetail
  now: number // epoch seconds
  at: number | null // the moment a replay shows, or null
  range?: Span | null // what the replay's slider spans, so that both have one scale
  task: string | null
  critical?: readonly string[] // the chain that decided how long the run took, when it is asked for
  onPickTask: (task: string) => void
}

export function RunTimeline({ run, now, at, range, task: picked, critical, onPickTask }: RunTimelineProps) {
  const drawn = lanesOf(run, now, at)
  const whole = range ?? spanOf(at === null ? drawn : lanesOf(run, now))
  if (!whole) return <p className="absolute inset-x-0 top-0 m-0 px-3.5 py-3 text-body text-muted-foreground">Nothing has run yet: each task gets a lane here once it starts.</p>
  const seconds = Math.max(1, whole.end - whole.start)
  const share = (time: number) => Math.min(100, Math.max(0, ((time - whole.start) / seconds) * 100))
  const lanes = drawn.map((lane) => (lane.ready !== null && share(lane.bars[0].start) - share(lane.ready) < LEAST_WAIT ? { ...lane, ready: null } : lane))
  // The last label has no room at the very end.
  const ticks = ticksOf(seconds).map((tick) => ({ at: (tick / seconds) * 100, words: tickWords(tick) }))
  const kinds = new Set(lanes.flatMap((lane) => lane.bars.map((bar) => bar.kind)))
  const waited = lanes.some((lane) => lane.ready !== null)

  return (
    <div className="absolute inset-0 overflow-auto px-3 pb-3" data-scroll-key={`timeline ${run.key}`}>
      <div className={cn(COLUMNS, 'sticky top-0 z-10 bg-desk pt-2 pb-1')} aria-hidden="true">
        <span className="label-small text-muted-foreground">From its start</span>
        <span className="relative h-4">
          {ticks
            .filter((tick) => tick.at < 97)
            .map((tick) => (
              <span key={tick.words} className="absolute top-0 -translate-x-1/2 mono-meta text-[11px] text-muted-foreground first:translate-x-0" style={{ left: `${tick.at}%` }}>
                {tick.words}
              </span>
            ))}
        </span>
        <span className="text-right label-small text-muted-foreground">Time</span>
      </div>
      <ul aria-label="The run on the clock" className="m-0 flex list-none flex-col p-0">
        {lanes.map((lane) => (
          <LaneRow
            key={lane.id}
            lane={lane}
            now={at ?? now}
            picked={lane.id === picked}
            critical={!!critical?.includes(lane.id)}
            share={share}
            ticks={ticks.map((tick) => tick.at)}
            line={at === null ? null : share(at)}
            onPick={onPickTask}
          />
        ))}
      </ul>
      <ul aria-label="What the bars say" className="m-0 mt-2.5 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-[12px] text-ink-2">
        {LEGEND.filter(({ kind }) => kinds.has(kind)).map(({ kind, words }) => (
          <li key={kind} className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className={cn('box-border inline-block h-2.5 w-4 rounded-[2px]', FILL[kind])} />
            {words}
          </li>
        ))}
        {waited && (
          <li className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className="inline-block w-4 border-t-[1.5px] border-dashed border-muted-foreground" />
            could start, waited for a slot
          </li>
        )}
        {critical && critical.length > 1 && (
          <li className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className="inline-block h-0.5 w-4 bg-ink-strong" />
            critical path
          </li>
        )}
      </ul>
    </div>
  )
}

interface LaneRowProps {
  lane: Lane
  now: number
  picked: boolean
  critical: boolean
  share: (time: number) => number
  ticks: number[]
  line: number | null // where a replay stands
  onPick: (task: string) => void
}

function LaneRow({ lane, now, picked, critical, share, ticks, line, onPick }: LaneRowProps) {
  const { task, bars } = lane
  const first = bars[0]
  const last = bars[bars.length - 1]
  const look = task ? taskLook(task) : null
  const words = laneWords(lane)
  const waits = task && !first ? nowText(task, now) : null
  // A task's time is the one its row in Tasks says; a replay counts up to its moment.
  const took = task && line === null ? taskTime(task, now) : first && last ? last.end - first.start : null
  const pick = task ? () => onPick(task.id) : undefined
  return (
    <li
      data-lane={lane.name}
      onClick={pick}
      className={cn(COLUMNS, 'min-h-8 rounded-small', task && 'cursor-pointer hover:bg-module-2', picked && 'bg-module-2 outline-1 -outline-offset-1 outline-rule-2')}
    >
      {task && look ? (
        <button type="button" aria-pressed={picked} className="flex min-w-0 cursor-pointer items-center gap-2 rounded-small border-0 bg-transparent py-1 pl-1.5 text-left">
          <Lamp state={look.lamp} label={look.word} />
          <span className="truncate font-mono text-[12.5px] text-ink-strong">{task.id}</span>
          {words && <span className="sr-only">: {words}</span>}
        </button>
      ) : (
        <span className="truncate pl-1.5 text-[13px] text-ink">
          {lane.name}
          <span className="sr-only">: {words}</span>
        </span>
      )}
      <span className="relative h-8" aria-hidden="true">
        {!waits &&
          ticks.map((tick) => <i key={tick} className="absolute inset-y-0 w-px bg-rule" style={{ left: `${tick}%` }} />)}
        {lane.ready !== null && first && (
          <i className="absolute top-1/2 border-t-[1.5px] border-dashed border-muted-foreground" style={{ left: `${share(lane.ready)}%`, width: `${share(first.start) - share(lane.ready)}%` }} />
        )}
        {bars.map((bar) => (
          <BarMark key={bar.id} bar={bar} share={share} />
        ))}
        {critical && first && last && (
          <i className="absolute bottom-1 h-0.5 bg-ink-strong" style={{ left: `${share(first.start)}%`, width: `${share(last.end) - share(first.start)}%` }} />
        )}
        {waits && (
          <span className="absolute inset-0 truncate text-[12px] leading-8 text-muted-foreground first-letter:uppercase">
            {[waits.text, waits.tasks?.map((t) => t.id).join(', ')].filter(Boolean).join(' ')}
          </span>
        )}
        {line !== null && <i className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-route" style={{ left: `${line}%` }} />}
      </span>
      <span className="pr-1.5 text-right mono-meta text-muted-foreground">{took === null ? '' : span(took)}</span>
    </li>
  )
}

const hour = (time: number) => new Date(time * 1000).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

function BarMark({ bar, share }: { bar: Bar; share: (time: number) => number }) {
  const from = share(bar.start)
  return (
    <Tip label={`${bar.words} · ${duration(bar.end - bar.start)} · ${hour(bar.start)} to ${bar.kind === 'now' ? 'now' : hour(bar.end)}`}>
      <i
        data-bar={bar.kind}
        className={cn('absolute top-1/2 box-border h-3.5 min-w-[3px] -translate-y-1/2 rounded-[3px]', FILL[bar.kind])}
        style={{ left: `${from}%`, width: `max(3px, calc(${share(bar.end) - from}% - 2px))` }}
      />
    </Tip>
  )
}
