// PlanRead is a plan that waits, to read before it is approved: its tasks in the groups its planner made, or else wave
// by wave, in a list or drawn with the lines between them, and beside it the task that is picked: who does it, what it
// waits for, its files, and what its agent will be told, checks and all.
import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { Markdown } from '@/components/forge/markdown'
import { PathName } from '@/components/forge/path-name'
import { Spec } from '@/components/forge/spec'
import { Reading, Say } from '@/components/say'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { filesText, TaskDetail, type PlanGroup, type RunDetail } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { useRead } from '@/lib/live'
import { inGroups } from '@/lib/plan-groups'
import type { Plan, PlannedTask } from '@/lib/plans'
import { usePref } from '@/lib/prefs'
import { useScrollFocus } from '@/lib/scroll-focus'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { saysMore } from '@/lib/words'
import { RunPlan } from './run-plan'

type View = 'list' | 'map'

function isView(value: unknown): value is View {
  return value === 'list' || value === 'map'
}

export function PlanRead({ plan, run }: { plan: Plan; run?: RunDetail }) {
  const [view, setView] = usePref<View>('newrun.view', 'list', isView)
  const [picked, pick] = useKept(`plan-task:${plan.key}`, '')
  const now = useNow(60_000) / 1000
  const tasks = plan.tasks ?? []
  const task = tasks.find((t) => t.id === picked) ?? tasks[0]
  const drawn = view === 'map' && !!run
  return (
    <div className="@container/plan flex min-h-0 flex-1 flex-col">
      <div
        className={cn(
          'grid min-h-0 flex-1',
          drawn ? 'grid-rows-[minmax(0,1.35fr)_minmax(0,1fr)]' : 'grid-rows-[minmax(0,1fr)_minmax(0,1fr)] @[600px]/plan:grid-cols-[minmax(264px,38%)_minmax(0,1fr)] @[600px]/plan:grid-rows-[minmax(0,1fr)]',
        )}
      >
        <div className={cn('flex min-h-0 min-w-0 flex-col border-rule', drawn ? 'border-b' : 'border-b @[600px]/plan:border-r @[600px]/plan:border-b-0')}>
          <div className="flex items-center gap-2 border-b border-rule px-2.5 py-1.5">
            <ToggleGroup size="sm" aria-label="The plan as" value={[drawn ? 'map' : 'list']} onValueChange={(v) => isView(v[0]) && setView(v[0])}>
              <ToggleGroupItem value="list">List</ToggleGroupItem>
              <ToggleGroupItem value="map" disabled={!run} title="Its waves, and what waits on what">
                Map
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
          {drawn ? (
            <div className="relative min-h-0 flex-1 bg-desk">
              <RunPlan run={run} now={now} task={task?.id ?? null} onPickTask={pick} />
            </div>
          ) : (
            <TaskList tasks={tasks} groups={plan.groups} picked={task?.id} onPick={pick} />
          )}
        </div>
        {task && <Brief key={task.id} task={task} tasks={tasks} run={run} onPick={pick} />}
      </div>
    </div>
  )
}

// waves are the tasks in the order they start; one with no wave comes last, on its own.
function wavesOf(tasks: readonly PlannedTask[]): { wave: number; tasks: PlannedTask[] }[] {
  const by = new Map<number, PlannedTask[]>()
  for (const task of tasks) by.set(task.wave ?? Infinity, [...(by.get(task.wave ?? Infinity) ?? []), task])
  return [...by].sort(([a], [b]) => a - b).map(([wave, of]) => ({ wave, tasks: of }))
}

// A part of the list: a group of the plan, or a wave of it.
interface Part {
  key: string
  name: string
  note?: string
  tasks: PlannedTask[]
}

function partsOf(tasks: readonly PlannedTask[], groups: readonly PlanGroup[] | undefined): Part[] {
  const grouped = inGroups(tasks, groups)
  if (grouped) return grouped.map((group) => ({ key: `group:${group.id}`, name: group.title, note: group.goal ?? undefined, tasks: group.tasks }))
  return wavesOf(tasks).map(({ wave, tasks: of }, i, waves) => {
    const note = [of.length > 1 && `${of.length} side by side`, i > 0 && `after wave ${waves[i - 1].wave}`].filter(Boolean).join(', ')
    return { key: `wave:${wave}`, name: Number.isFinite(wave) ? `Wave ${wave}` : 'In no wave', note: note || undefined, tasks: of }
  })
}

function TaskList({ tasks, groups, picked, onPick }: { tasks: readonly PlannedTask[]; groups?: readonly PlanGroup[]; picked?: string; onPick: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  // The arrow keys go through the tasks across the parts.
  const keyDown = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    const rows = [...(box.current?.querySelectorAll<HTMLButtonElement>('[data-task]') ?? [])]
    const next = rows[rows.indexOf(document.activeElement as HTMLButtonElement) + step]
    if (!next) return
    event.preventDefault()
    next.focus()
    onPick(next.dataset.task!)
  }
  return (
    <div ref={box} role="region" aria-label="The plan's tasks" data-scroll-key="plan-tasks" className="min-h-0 flex-1 overflow-auto pb-2" onKeyDown={keyDown}>
      {partsOf(tasks, groups).map(({ key, name, note, tasks: of }) => (
        <section key={key} aria-label={name}>
          <h3 className="sticky top-0 z-1 m-0 flex flex-wrap items-baseline gap-x-2 bg-module px-3.5 pt-3 pb-1 text-[12px] leading-4 font-normal text-muted-foreground">
            <span className="font-semibold text-ink-strong">{name}</span> {note}
          </h3>
          <ul className="m-0 flex list-none flex-col gap-0.5 px-1.5 py-0.5">
            {of.map((task) => (
              <li key={task.id}>
                <button
                  type="button"
                  data-task={task.id}
                  aria-pressed={task.id === picked}
                  onClick={() => onPick(task.id)}
                  className={cn(
                    'flex w-full cursor-pointer items-start gap-2.5 rounded-key border border-transparent bg-transparent px-2 py-1.5 text-left hover:bg-key-hover',
                    task.id === picked && 'border-rule-2 bg-module-2',
                  )}
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate font-mono text-[13px] text-ink-strong">{task.id}</span>{' '}
                    {saysMore(task.id, task.title) && <span className="line-clamp-2 text-[12px] leading-4 text-ink-2">{task.title}</span>}
                  </span>{' '}
                  <span className="flex-none pt-px">
                    <Spec spec={task.dwarf} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

// Fact is one line about a task: its name on the left.
function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[72px_minmax(0,1fr)] items-baseline gap-x-3">
      <dt className="text-[12px] text-muted-foreground">{name}</dt>
      <dd className="m-0 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-ink">{children}</dd>
    </div>
  )
}

function Brief({ task, tasks, run, onPick }: { task: PlannedTask; tasks: readonly PlannedTask[]; run?: RunDetail; onPick: (id: string) => void }) {
  const scroll = useScrollFocus<HTMLDivElement>()
  const [detail] = useRead(run ? `/api/runs/${encodeURIComponent(run.key)}/tasks/${encodeURIComponent(task.id)}` : null, TaskDetail, run?.updated)
  const told = detail.value?.texts
  const then = tasks.filter((t) => t.deps.includes(task.id)).map((t) => t.id)
  const go = (id: string) => (
    <button key={id} type="button" onClick={() => onPick(id)} className="cursor-pointer border-0 bg-transparent p-0 font-mono text-[12.5px] text-ink underline decoration-rule-2 underline-offset-3 hover:decoration-ink">
      {id}
    </button>
  )
  return (
    <div ref={scroll} role="region" aria-label={`The task ${task.id}`} className="@container/brief min-h-0 min-w-0 overflow-auto">
      {/* Beside the list it is one column; under the map, what it is and what it is told stand side by side. */}
      <div className="flex flex-col gap-4 px-4 py-3.5 @[720px]/brief:grid @[720px]/brief:grid-cols-[minmax(0,300px)_minmax(0,76ch)] @[720px]/brief:gap-x-8">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h3 className="m-0 font-mono text-[15px] leading-5 font-semibold break-words text-ink-strong">{task.id}</h3>
            {saysMore(task.id, task.title) && <p className="m-0 text-[14px] leading-5 text-ink">{task.title}</p>}
          </div>
          <dl className="m-0 flex flex-col gap-2">
            <Fact name="Dwarf">
              <Spec spec={task.dwarf} />
              {task.difficulty && <span className="text-[12px] text-muted-foreground">{task.difficulty} difficulty</span>}
            </Fact>
            <Fact name="Reviewer">
              <Spec spec={task.qa} />
            </Fact>
            <Fact name="After">{task.deps.length ? task.deps.map(go) : <span className="text-ink-2">nothing: it can start at once</span>}</Fact>
            {then.length > 0 && <Fact name="Then">{then.map(go)}</Fact>}
            <Fact name="Files">
              {task.files.length ? (
                (filesText(task.files) ?? (
                  <span className="flex min-w-0 flex-col gap-1">
                    {task.files.map((file) => (
                      <PathName key={file} path={file} />
                    ))}
                  </span>
                ))
              ) : (
                <span className="text-ink-2">none named</span>
              )}
            </Fact>
          </dl>
        </div>
        <div className="flex max-w-[76ch] min-w-0 flex-col gap-4">
          {told?.approach && (
            <Told title="The approach">
              <Markdown text={told.approach} className="text-[13px] leading-[1.6] text-ink-2" />
            </Told>
          )}
          <Told title="What its dwarf is told">
            {told?.prompt ? (
              <Markdown text={told.prompt} className="text-[13px] leading-[1.6] text-ink-2" />
            ) : told ? (
              <Say className="p-0">Nothing beyond its title.</Say>
            ) : (
              <Reading what="it" error={detail.error} className="p-0" />
            )}
          </Told>
        </div>
      </div>
    </div>
  )
}

function Told({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2 border-t border-rule pt-3.5 @[720px]/brief:first:border-t-0 @[720px]/brief:first:pt-0">
      <h4 className="m-0 text-[12px] font-semibold text-muted-foreground">{title}</h4>
      {children}
    </section>
  )
}
