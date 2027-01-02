// PlanRead is a plan that waits, to read before it is approved: its tasks in the groups its planner made, or else wave
// by wave, in a list or drawn with the lines between them, and beside it the task that is picked: who does it, what it
// waits for, its files, and what its agent will be told, checks and all. A task that its planner split has its parts
// under it in the list, each to read as a task is.
import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { Markdown } from '@/components/forge/markdown'
import { PathName } from '@/components/forge/path-name'
import { Spec } from '@/components/forge/spec'
import { Reading, Say } from '@/components/say'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { filesText, TaskDetail, type PlanGroup, type RunDetail, type RunExtensions, type Task } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { useRead } from '@/lib/live'
import { findTask, homeOf, ownName, partsOf, wholeOf } from '@/lib/parts'
import { inGroups } from '@/lib/plan-groups'
import { usePlanAgain, type Plan, type PlannedTask } from '@/lib/plans'
import { usePref } from '@/lib/prefs'
import { useScrollFocus } from '@/lib/scroll-focus'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { saysMore } from '@/lib/words'
import { RunPlan } from './run-plan'
import { ExtensionSigns, TaskExtensions } from './task-extensions'

type View = 'list' | 'map'

function isView(value: unknown): value is View {
  return value === 'list' || value === 'map'
}

// partsIn are the parts of a task of the plan, or of a part of one: the run's own answer has them.
function partsIn(run: RunDetail | undefined, path: string): Task[] {
  const task = run && findTask(run, path)
  return task ? partsOf(task) : []
}

export function PlanRead({ plan, run }: { plan: Plan; run?: RunDetail }) {
  const [view, setView] = usePref<View>('newrun.view', 'list', isView)
  const [picked, pick] = useKept(`plan-task:${plan.key}`, '')
  const now = useNow(60_000) / 1000
  const tasks = plan.tasks ?? []
  const task = tasks.find((t) => t.id === picked) ?? (run && wholeOf(picked) ? findTask(run, picked) : undefined) ?? tasks[0]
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
              <RunPlan run={run} now={now} task={task?.id.split('/')[0] ?? null} onPickTask={pick} />
            </div>
          ) : (
            <TaskList tasks={tasks} groups={plan.groups} extensions={plan.extensions} run={run} picked={task?.id} onPick={pick} />
          )}
        </div>
        {task && <Brief key={task.id} plan={plan} task={task} tasks={tasks} run={run} onPick={pick} />}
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

// A section of the list: a group of the plan, or a wave of it.
interface Section {
  key: string
  name: string
  note?: string
  tasks: PlannedTask[]
}

function sectionsOf(tasks: readonly PlannedTask[], groups: readonly PlanGroup[] | undefined): Section[] {
  const grouped = inGroups(tasks, groups)
  if (grouped) return grouped.map((group) => ({ key: `group:${group.id}`, name: group.title, note: group.goal ?? undefined, tasks: group.tasks }))
  return wavesOf(tasks).map(({ wave, tasks: of }, i, waves) => {
    const note = [of.length > 1 && `${of.length} side by side`, i > 0 && `after wave ${waves[i - 1].wave}`].filter(Boolean).join(', ')
    return { key: `wave:${wave}`, name: Number.isFinite(wave) ? `Wave ${wave}` : 'In no wave', note: note || undefined, tasks: of }
  })
}

// A task of the list, or a part of one under it. Where a task has a part's name beside it, that is the short one.
interface Picks {
  run?: RunDetail
  extensions?: RunExtensions | null
  picked?: string
  onPick: (id: string) => void
}

function Row({ task, ...picks }: Picks & { task: PlannedTask }) {
  const { run, extensions, picked, onPick } = picks
  const parts = partsIn(run, task.id)
  return (
    <li>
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
          <span className="truncate font-mono text-[13px] text-ink-strong">{ownName(task.id)}</span>{' '}
          {saysMore(ownName(task.id), task.title) && <span className="line-clamp-2 text-[12px] leading-4 text-ink-2">{task.title}</span>}
        </span>{' '}
        <span className="flex max-w-[45%] flex-none flex-col items-end gap-0.5 pt-px">
          {parts.length ? <span className="mono-meta text-muted-foreground">in {parts.length} parts</span> : <Spec spec={task.dwarf} />}{' '}
          <ExtensionSigns all={extensions} task={task.id} />{' '}
          {/* The parts of a task work where it does. */}
          {task.repo && !wholeOf(task.id) && <span className="max-w-full truncate mono-meta text-muted-foreground">{task.repo}</span>}
        </span>
      </button>
      {parts.length > 0 && (
        <ul aria-label={`The parts of ${ownName(task.id)}`} className="m-0 ml-4 flex list-none flex-col gap-0.5 p-0 pt-0.5">
          {parts.map((part) => (
            <Row key={part.id} task={part} {...picks} />
          ))}
        </ul>
      )}
    </li>
  )
}

function TaskList({ tasks, groups, ...picks }: Picks & { tasks: readonly PlannedTask[]; groups?: readonly PlanGroup[] }) {
  const box = useRef<HTMLDivElement>(null)
  // The arrow keys go through the tasks and their parts, across the sections.
  const keyDown = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    const rows = [...(box.current?.querySelectorAll<HTMLButtonElement>('[data-task]') ?? [])]
    const next = rows[rows.indexOf(document.activeElement as HTMLButtonElement) + step]
    if (!next) return
    event.preventDefault()
    next.focus()
    picks.onPick(next.dataset.task!)
  }
  return (
    <div ref={box} role="region" aria-label="The plan's tasks" data-scroll-key="plan-tasks" className="min-h-0 flex-1 overflow-auto pb-2" onKeyDown={keyDown}>
      {sectionsOf(tasks, groups).map(({ key, name, note, tasks: of }) => (
        <section key={key} aria-label={name}>
          <h3 className="sticky top-0 z-1 m-0 flex flex-wrap items-baseline gap-x-2 bg-module px-3.5 pt-3 pb-1 text-[12px] leading-4 font-normal text-muted-foreground">
            <span className="font-semibold text-ink-strong">{name}</span> {note}
          </h3>
          <ul className="m-0 flex list-none flex-col gap-0.5 px-1.5 py-0.5">
            {of.map((task) => (
              <Row key={task.id} task={task} {...picks} />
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

function Brief({ plan, task, tasks, run, onPick }: { plan: Plan; task: PlannedTask; tasks: readonly PlannedTask[]; run?: RunDetail; onPick: (id: string) => void }) {
  const scroll = useScrollFocus<HTMLDivElement>()
  const found = run && findTask(run, task.id)
  const home = found && homeOf(run, found)
  const [detail] = useRead(home ? `/api/runs/${encodeURIComponent(home.run)}/tasks/${encodeURIComponent(home.task)}` : null, TaskDetail, run?.updated)
  const told = detail.value?.texts
  const again = usePlanAgain(plan.key)
  // Now and then forge gives a task the model of the difficulty next to its own, and learns how that one does.
  const instead = found?.route?.filter((pick) => pick.explored && pick.chosen === task.dwarf).at(-1)?.default
  const parts = partsIn(run, task.id)
  const whole = wholeOf(task.id)
  const then = (whole ? partsIn(run, whole) : tasks).filter((t) => t.deps.includes(task.id)).map((t) => t.id)
  const go = (id: string) => (
    <button key={id} type="button" onClick={() => onPick(id)} className="cursor-pointer border-0 bg-transparent p-0 font-mono text-[12.5px] text-ink underline decoration-rule-2 underline-offset-3 hover:decoration-ink">
      {ownName(id)}
    </button>
  )
  return (
    <div ref={scroll} role="region" aria-label={`The task ${task.id}`} className="@container/brief min-h-0 min-w-0 overflow-auto">
      {/* Beside the list it is one column; under the map, what it is and what it is told stand side by side. */}
      <div className="flex flex-col gap-4 px-4 py-3.5 @[720px]/brief:grid @[720px]/brief:grid-cols-[minmax(0,300px)_minmax(0,76ch)] @[720px]/brief:gap-x-8">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-1">
            {whole && <p className="m-0 text-[12px] leading-4 text-muted-foreground">A part of {go(whole)}</p>}
            <h3 className="m-0 font-mono text-[15px] leading-5 font-semibold break-words text-ink-strong">{ownName(task.id)}</h3>
            {saysMore(ownName(task.id), task.title) && <p className="m-0 text-[14px] leading-5 text-ink">{task.title}</p>}
          </div>
          <dl className="m-0 flex flex-col gap-2">
            {parts.length > 0 && (
              <Fact name="Parts">
                {parts.map((part) => go(part.id))}
                {found?.decomposition?.reason && <span className="w-full text-ink-2">{found.decomposition.reason}</span>}
              </Fact>
            )}
            <Fact name="Dwarf">
              <Spec spec={task.dwarf} />
              <span className="text-[12px] text-muted-foreground">
                {parts.length ? 'only if the whole is sent back' : task.difficulty && `${task.difficulty} difficulty`}
              </span>
              {instead && (
                <span className="w-full text-[12px] leading-5 text-muted-foreground">
                  in place of <Spec spec={instead} />: forge tries another model now and then, to learn how it does
                </span>
              )}
            </Fact>
            <Fact name="Reviewer">
              <Spec spec={task.qa} />
              {parts.length > 0 && <span className="text-[12px] text-muted-foreground">of the whole, once its parts are in</span>}
            </Fact>
            {plan.extensions && (
              <Fact name="Works with">
                <TaskExtensions all={plan.extensions} run={plan.key} task={task.id} onChanged={again} />
              </Fact>
            )}
            <Fact name="After">
              {task.deps.length ? task.deps.map(go) : <span className="text-ink-2">{whole ? `nothing: it starts with ${ownName(whole)}` : 'nothing: it can start at once'}</span>}
            </Fact>
            {then.length > 0 && <Fact name="Then">{then.map(go)}</Fact>}
            {task.repo && (
              <Fact name="Repository">
                <span className="font-mono text-[12.5px] wrap-anywhere">{task.repo}</span>
              </Fact>
            )}
            <Fact name="Files">
              {task.files.length ? (
                (filesText(task.files, task.repo) ?? (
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
          {told ? (
            <>
              {told.approach && (
                <Told title="The approach">
                  <Markdown text={told.approach} className="text-[13px] leading-[1.6] text-ink-2" />
                </Told>
              )}
              <Told title={parts.length ? 'What the whole is checked against' : 'What its dwarf is told'}>
                {told.prompt ? <Markdown text={told.prompt} className="text-[13px] leading-[1.6] text-ink-2" /> : <Say className="p-0">Nothing beyond its title.</Say>}
              </Told>
            </>
          ) : (
            <Reading what="what its dwarf is told" error={detail.error} className="p-0" />
          )}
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
