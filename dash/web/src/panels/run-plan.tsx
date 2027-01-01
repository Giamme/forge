// RunPlan is the plan drawn flat: a column for each wave, a block for each task and a line to each task that
// waits on it. A block picks its task, as a row of Tasks does. The lines of the picked task are lit: what it
// waits on and what waits on it. Lines that others imply are left out until then. A task that was split says into how
// many parts where others name the model that does them.
import { useMemo } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { ModelPlate } from '@/components/forge/plate'
import type { RunDetail, Task } from '@/lib/forge'
import { partsOf, triesOn } from '@/lib/parts'
import { planColumns, planLinks } from '@/lib/planmap'
import { taskLook } from '@/lib/status'
import { taskTime } from '@/lib/tasknow'
import { duration } from '@/lib/time'
import { cn } from '@/lib/utils'
import { saysMore } from '@/lib/words'

// The blocks have one size, so the lines know where each stands (px).
const WIDTH = 188
const HEIGHT = 98
const ACROSS = 46
const DOWN = 12
const HEAD = 26
const EDGE = 14

const left = (column: number) => EDGE + column * (WIDTH + ACROSS)
const top = (row: number) => EDGE + HEAD + row * (HEIGHT + DOWN)

interface RunPlanProps {
  run: RunDetail
  now: number // epoch seconds
  task: string | null
  critical?: readonly string[] // the chain that decided how long the run took, when it is asked for
  onPickTask: (task: string) => void
}

export function RunPlan({ run, now, task: picked, critical, onPickTask }: RunPlanProps) {
  const columns = useMemo(() => planColumns(run), [run])
  const links = useMemo(() => planLinks(run), [run])
  const place = new Map(columns.flatMap(({ tasks }, x) => tasks.map((task, y) => [task.id, { x, y }] as const)))
  const width = left(columns.length) - ACROSS + EDGE
  const height = top(Math.max(0, ...columns.map(({ tasks }) => tasks.length))) - DOWN + EDGE

  const line = (from: string, to: string) => {
    const a = place.get(from)
    const b = place.get(to)
    if (!a || !b) return null
    const [x1, y1, x2, y2] = [left(a.x) + WIDTH, top(a.y) + HEIGHT / 2, left(b.x), top(b.y) + HEIGHT / 2]
    const bend = Math.max(ACROSS / 2, Math.abs(x2 - x1) / 2)
    return `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`
  }
  const drawn = links.filter((link) => !link.implied || link.from === picked || link.to === picked)
  const chain = (critical ?? []).slice(1).map((id, i) => ({ from: critical![i], to: id }))
  const lit = drawn.filter((link) => link.from === picked || link.to === picked)

  return (
    <div className="absolute inset-0 overflow-auto" data-scroll-key={`plan ${run.key}`}>
      <div role="list" aria-label="The plan, wave by wave" className="relative" style={{ width, height }}>
        <svg aria-hidden="true" width={width} height={height} className="pointer-events-none absolute inset-0 fill-none">
          {drawn.map((link) => (
            <path key={`${link.from} ${link.to}`} d={line(link.from, link.to) ?? undefined} className="stroke-rule-2" strokeWidth={1.5} />
          ))}
          {chain.map((link) => (
            <path key={`c ${link.from} ${link.to}`} d={line(link.from, link.to) ?? undefined} className="stroke-ink-strong" strokeWidth={2.5} />
          ))}
          {lit.map((link) => (
            <path key={`l ${link.from} ${link.to}`} d={line(link.from, link.to) ?? undefined} className="stroke-route" strokeWidth={2} />
          ))}
        </svg>
        {columns.map((column, x) => (
          <div key={column.name} role="listitem">
            <span className="absolute label-small text-muted-foreground" style={{ left: left(x), top: EDGE }}>
              {column.name}
            </span>
            {column.tasks.map((task, y) => (
              <Block key={task.id} task={task} now={now} picked={task.id === picked} critical={!!critical?.includes(task.id)} x={x} y={y} onPick={onPickTask} />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

function Block({ task, now, picked, critical, x, y, onPick }: { task: Task; now: number; picked: boolean; critical: boolean; x: number; y: number; onPick: (task: string) => void }) {
  const state = taskLook(task)
  const time = taskTime(task, now)
  const [model, effort] = (task.dwarf ?? '').split(':')
  const parts = partsOf(task).length
  return (
    <button
      type="button"
      aria-pressed={picked}
      onClick={() => onPick(task.id)}
      style={{ left: left(x), top: top(y), width: WIDTH, height: HEIGHT }}
      className={cn(
        'absolute flex cursor-pointer flex-col gap-1 rounded-key border bg-module px-2.5 py-2 text-left hover:bg-module-2',
        picked ? 'border-route outline-1 outline-route' : critical ? 'border-ink-strong' : 'border-rule-2 hover:border-ink-2',
      )}
    >
      <span className="flex w-full items-center gap-2">
        <Lamp state={state.lamp} label={state.word} />
        <span title={task.id} className="min-w-0 flex-1 truncate font-mono text-[13px] text-ink-strong">
          {task.id}
        </span>
        {triesOn(task) > 1 && <span className="flex-none mono-meta text-[11px] text-muted-foreground">{triesOn(task)} tries</span>}
      </span>
      <span className="line-clamp-2 text-[12px] leading-[1.3] text-ink-2">{saysMore(task.id, task.title)}</span>
      <span className="mt-auto flex w-full items-center gap-2">
        {parts ? <span className="mono-meta text-[11px] text-muted-foreground">in {parts} parts</span> : model && <ModelPlate model={model} effort={effort} />}
        {/* where it works, in a run of several repositories */}
        <span className="min-w-0 flex-1 truncate text-right mono-meta text-[11px] text-muted-foreground">{task.repo}</span>
        {time !== null && <span className="flex-none mono-meta text-[11px] text-muted-foreground">{duration(time)}</span>}
      </span>
    </button>
  )
}
