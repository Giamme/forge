// The Tasks panel (board 10, top): the selected run's tasks in the data grid. Each row has the task's
// lamp, id and title (or its summary, when the run has them), its state (what its agent does now and for
// how long, why it waits, or how it ended), its wave, its models, its tries, its findings and its time.
// The bank above it keeps the tasks of one state. A split task opens into its subtasks, through every
// level. Picking a row drives the inspector; Enter opens it. Session opens what the picked task's dwarf
// says, with its steer line.
import { useCallback, useMemo, useRef, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { ModelPlate } from '@/components/forge/plate'
import { Severity } from '@/components/forge/severity'
import { DataGrid } from '@/components/data-grid/data-grid'
import { GridColumnsMenu } from '@/components/data-grid/columns-menu'
import { useDataGrid, type GridColumn } from '@/components/data-grid/grid'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { Toggle } from '@/components/ui/toggle'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { aboutTask } from '@/lib/extension-pieces'
import { repoOf, type DecompositionNode, type RunDetail, type Task } from '@/lib/forge'
import { useRun } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { look, taskLook } from '@/lib/status'
import { nowRank, nowText, TASK_GROUPS, taskGroup, taskTime, type TaskGroup } from '@/lib/tasknow'
import { duration, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useCommands, usePickToDraw } from '@/workbench/context'
import { RowPieces } from '@/workbench/Pieces'
import { taskEntries } from '@/workbench/row-entries'
import { useRowSlot } from '@/workbench/use-pieces'
import { useRowMenu } from '@/workbench/use-row-menu'
import { EnvironmentBanner } from './environment-banner'
import { SessionKey } from './session-key'

// A row: a task of the run, or a subtask of a split task (its node in the decomposition tree).
export interface TaskRow {
  id: string
  task?: Task
  node?: DecompositionNode
  subRows?: TaskRow[]
}

function taskRows(tasks: Task[]): TaskRow[] {
  return tasks.map((task) => {
    const nodes = task.decomposition?.nodes ?? []
    const below = (parent: string): TaskRow[] | undefined => {
      const children = nodes.filter((node) => node.parent === parent)
      return children.length ? children.map((node) => ({ id: node.id, node, subRows: below(node.id) })) : undefined
    }
    return { id: task.id, task, subRows: below(task.id) }
  })
}

function modelSpec(spec: string | null | undefined) {
  if (!spec) return <span className="text-muted-foreground">—</span>
  const [alias, effort] = spec.split(':')
  return <ModelPlate model={alias} effort={effort} title={spec.replace(':', ' ')} />
}

const SEVERITIES = ['P0', 'P1', 'P2', 'P3'] as const

// Where is the run the rows are of: its key, and its project's root folder.
interface Where {
  run: string
  project: string
}

const NAME = 150 // px of the cell for the lamp and enough of the task's name

function TaskCell({ row, summaries, where }: { row: TaskRow; summaries: boolean; where: Where }) {
  const { task, node } = row
  const cell = useRef<HTMLSpanElement>(null)
  // A subtask is a task of its parent's own plan: the extensions are told of the run's tasks.
  const placed = useRowSlot('task.row', task ? aboutTask(where.project, where.run, task) : null, cell)
  const state = task ? taskLook(task) : look(node?.status)
  const id = task?.id ?? node?.task ?? row.id
  const line = task ? (summaries && task.summary?.sentence ? task.summary.sentence : task.title) : node?.title
  return (
    <span ref={cell} className="@container relative flex min-w-0 flex-col gap-0.5">
      <span className="flex min-w-0 items-center gap-2">
        <Lamp state={state.lamp} label={state.word} />
        <span className="truncate font-mono text-[13px] text-ink-strong">{id}</span>
        <RowPieces placed={placed} beside={NAME} className="ml-auto" />
      </span>
      {line && <span className="line-clamp-2 pl-[17px] text-[12px] leading-[1.35] text-muted-foreground">{line}</span>}
    </span>
  )
}

// Words is a state's first line: it starts with a capital, whatever forge's word for it does.
const WORDS = 'block text-[13px] leading-[1.35] first-letter:uppercase'

function StateCell({ task }: { task: Task }) {
  // Only a running task counts up.
  const now = useNow(task.now ? 1000 : 3_600_000) / 1000
  const words = nowText(task, now)
  const failed = taskLook(task).lamp === 'red'
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span
        className={cn(
          WORDS,
          words.tone === 'live' ? 'text-ink-strong' : words.tone === 'stop' ? 'text-warn-ink' : words.tone === 'wait' ? 'text-ink' : failed ? 'text-alert-ink' : 'text-ink-2',
        )}
      >
        {words.text}
        {words.tasks && (
          <>
            {' '}
            {words.tasks.map((t, i) => (
              <span key={t.id} className={cn('font-mono text-[12.5px]', t.stopped && 'text-alert-ink')}>
                {i > 0 && ', '}
                {t.id}
                {t.stopped && ' (stopped)'}
              </span>
            ))}
          </>
        )}
      </span>
      {words.detail && (
        <span className="truncate mono-meta text-muted-foreground" title={words.detail}>
          {words.detail}
        </span>
      )}
      {words.quiet && <span className="label-small text-warn-ink">{words.quiet}</span>}
    </span>
  )
}

function TimeCell({ task }: { task: Task }) {
  const now = useNow(task.status === 'RUNNING' ? 1000 : 3_600_000) / 1000
  const time = taskTime(task, now)
  return <span className="mono-meta text-muted-foreground">{time === null ? '' : duration(time)}</span>
}

const stateWord = (row: TaskRow) => (row.task ? taskLook(row.task).word : look(row.node?.status).word)
const stateRank = (row: TaskRow) => (row.task ? nowRank(row.task) : 9)

// The widths leave the task's own column 180 px in the main area beside the sidebar and the detail pane.
// With less room the columns go in the order of their drop, the wave first.
function taskColumns(summaries: boolean, where: Where): GridColumn<TaskRow>[] {
  return [
    {
      id: 'task',
      header: 'Task',
      accessorFn: (row) => row.task?.id ?? row.node?.task ?? row.id,
      cell: ({ row }) => <TaskCell row={row.original} summaries={summaries} where={where} />,
      size: 300,
      minSize: 180,
      enableHiding: false,
      meta: { filter: 'text', grow: true },
    },
    {
      id: 'state',
      header: 'State',
      accessorFn: stateWord,
      cell: ({ row, getValue }) =>
        row.original.task ? <StateCell task={row.original.task} /> : <span className={cn(WORDS, 'text-ink-2')}>{getValue() as string}</span>,
      size: 212,
      minSize: 120,
      // Where a task is, not its word: running first, then what starts soonest.
      sortFn: (a, b) => stateRank(a.original) - stateRank(b.original),
      sortDescFirst: false,
      meta: { title: 'State, and what it does now', filter: 'select' },
    },
    {
      id: 'wave',
      header: 'Wave',
      accessorFn: (row) => row.task?.wave ?? null,
      cell: ({ getValue }) => <span className="text-[13px] tabular-nums text-ink">{(getValue() as number | null) ?? ''}</span>,
      size: 58,
      sortFn: 'basic',
      sortDescFirst: false,
      sortUndefined: 'last',
      meta: { align: 'end', filter: 'select', drop: 6 },
    },
    {
      id: 'dwarf',
      header: 'Dwarf',
      accessorFn: (row) => row.task?.dwarf ?? row.node?.model ?? '',
      cell: ({ getValue }) => modelSpec(getValue() as string),
      size: 122,
      meta: { title: 'Dwarf, who does the work', filter: 'select', drop: 3 },
    },
    {
      id: 'qa',
      header: 'QA',
      accessorFn: (row) => row.task?.qa ?? '',
      cell: ({ getValue }) => modelSpec(getValue() as string),
      size: 116,
      meta: { title: 'QA, the reviewer', filter: 'select', drop: 5 },
    },
    {
      id: 'tries',
      header: 'Tries',
      accessorFn: (row) => row.task?.attempts_total ?? row.node?.attempts ?? 0,
      cell: ({ row }) => {
        const task = row.original.task
        const tries = task?.attempts_total ?? row.original.node?.attempts ?? 0
        return (
          <span className="text-[13px] tabular-nums text-ink">
            {tries}
            {task?.attempt_cap ? <span className="text-muted-foreground">/{task.attempt_cap}</span> : ''}
          </span>
        )
      },
      size: 58,
      sortFn: 'basic',
      meta: { align: 'end', drop: 4 },
    },
    {
      id: 'findings',
      header: 'Findings',
      accessorFn: (row) => {
        const f = row.task?.findings
        return f ? f.P0 * 1000 + f.P1 * 100 + f.P2 * 10 + f.P3 : 0
      },
      cell: ({ row }) => {
        const f = row.original.task?.findings
        if (!f || !f.confirmed) return null
        return (
          <span className="flex flex-wrap items-center gap-1">
            {SEVERITIES.map((p, i) =>
              f[p] ? (
                <span key={p} className="inline-flex items-center gap-0.5">
                  <Severity p={i as 0 | 1 | 2 | 3} />
                  {f[p] > 1 && <span className="mono-meta">{f[p]}</span>}
                </span>
              ) : null,
            )}
          </span>
        )
      },
      size: 96,
      sortFn: 'basic',
      meta: { drop: 2 },
    },
    {
      id: 'time',
      header: 'Time',
      accessorFn: (row) => (row.task ? (taskTime(row.task, Date.now() / 1000) ?? -1) : -1),
      cell: ({ row }) => (row.original.task ? <TimeCell task={row.original.task} /> : null),
      size: 76,
      sortFn: 'basic',
      meta: { align: 'end' },
    },
  ]
}

const getRowId = (row: TaskRow) => row.id
const getSubRows = (row: TaskRow) => row.subRows
const isBool = (value: unknown): value is boolean => typeof value === 'boolean'

type Which = TaskGroup | 'all'

// TaskBank keeps the tasks of one state, or all of them, with how many each has. A run whose tasks are all
// in one state has nothing to choose: it says how many there are.
function TaskBank({ tasks, which, onChange }: { tasks: Task[]; which: Which; onChange: (which: Which) => void }) {
  const counts = new Map<TaskGroup, number>()
  for (const task of tasks) counts.set(taskGroup(task), (counts.get(taskGroup(task)) ?? 0) + 1)
  if (counts.size < 2 && which === 'all') {
    return <span className="mono-meta text-muted-foreground">{`${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`}</span>
  }
  return (
    <ToggleGroup size="sm" aria-label="Which tasks" value={[which]} onValueChange={(v) => onChange((v[0] as Which | undefined) ?? 'all')}>
      <ToggleGroupItem value="all">
        All <Count n={tasks.length} />
      </ToggleGroupItem>
      {TASK_GROUPS.filter(({ id }) => counts.has(id) || which === id).map(({ id, word, lamp }) => (
        <ToggleGroupItem key={id} value={id}>
          <Lamp state={lamp} decorative pulse={false} />
          {word} <Count n={counts.get(id) ?? 0} />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

const Count = ({ n }: { n: number }) => <span className="mono-meta text-muted-foreground">{n}</span>

export default function TasksPanel() {
  const [picked, selection] = usePickToDraw()
  const live = useRun(picked.run)
  const commands = useCommands()
  const run: RunDetail | undefined = live.value
  const [summaries, setSummaries] = usePref('tasks.summaries', true, isBool)
  const [filters, setFilters] = useState(false)
  const [which, setWhich] = useState<Which>('all')
  const tasks = run?.tasks
  const rows = useMemo(() => taskRows((tasks ?? []).filter((task) => which === 'all' || taskGroup(task) === which)), [tasks, which])
  const key = run?.key ?? ''
  const project = (run && repoOf(run)) ?? ''
  const columns = useMemo(() => taskColumns(summaries, { run: key, project }), [summaries, key, project])
  const table = useDataGrid({ id: 'tasks', columns, data: rows, getRowId, getSubRows })
  const onSelect = useCallback((id: string) => selection.pickTask(id), [selection])
  const onActivate = useCallback(() => commands.openPanel('inspector'), [commands])
  const row = useRowMenu(
    'task.row',
    (id) => {
      const task = tasks?.find((t) => t.id === id)
      return task ? { context: aboutTask(project, key, task), own: taskEntries(commands, key, id) } : null
    },
    picked.task,
  )
  const hasSummaries = tasks?.some((task) => task.summary) ?? false

  return (
    <div data-slot="tasks-panel" className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-rule px-2.5 py-1.5">
        {tasks && tasks.length > 0 && <TaskBank tasks={tasks} which={which} onChange={setWhich} />}
        <span className="flex-1" />
        {hasSummaries && (
          <Toggle size="sm" variant="outline" pressed={summaries} onPressedChange={setSummaries} title="What each task did, in a sentence, in place of its title">
            Summaries
          </Toggle>
        )}
        <SessionKey task={tasks?.some((t) => t.id === picked.task) ? picked.task : null} />
        <Toggle size="sm" pressed={filters} onPressedChange={setFilters} aria-label="Filter row">
          Filter
        </Toggle>
        <GridColumnsMenu table={table} id="tasks" />
      </div>
      {run && <EnvironmentBanner run={run} />}
      <div className="min-h-0 flex-1">
        {!run ? (
          <p className="m-0 px-3 py-3 text-body text-muted-foreground" aria-busy={live.loading}>
            {live.error ? `forge could not read this run: ${live.error}.` : 'Reading the run.'}
          </p>
        ) : (
          <DataGrid
            table={table}
            label="Tasks"
            selected={picked.task}
            onSelect={onSelect}
            onActivate={onActivate}
            onContextMenu={row.onContextMenu}
            filters={filters}
            rowHeight={52}
            empty={
              which === 'all' ? (
                <Empty>
                  <EmptyIcon name="list" />
                  <EmptyTitle>No tasks yet</EmptyTitle>
                  <EmptyDescription>forge has not planned this run's tasks.</EmptyDescription>
                </Empty>
              ) : (
                <Empty>
                  <EmptyIcon name="list" />
                  <EmptyTitle>No task is in this state now</EmptyTitle>
                  <Button variant="outline" size="sm" onClick={() => setWhich('all')}>
                    Show all of them
                  </Button>
                </Empty>
              )
            }
          />
        )}
      </div>
      {row.menu}
    </div>
  )
}
