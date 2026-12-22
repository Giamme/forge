// The Tasks panel (board 10, top): the selected run's tasks in the data grid. Each row has the task's
// lamp, id and title (or its summary, when the run has them), its status, where it is now and why it
// waits, its wave, its models, its tries, its findings and its time. A split task opens into its
// subtasks, through every level. Picking a row drives the inspector; Enter opens it. Session opens what
// the picked task's dwarf says, with its steer line.
import { useCallback, useMemo, useRef, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { ModelPlate } from '@/components/forge/plate'
import { Severity } from '@/components/forge/severity'
import { DataGrid } from '@/components/data-grid/data-grid'
import { GridColumnsMenu } from '@/components/data-grid/columns-menu'
import { useDataGrid, type GridColumn } from '@/components/data-grid/grid'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { Toggle } from '@/components/ui/toggle'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { aboutTask } from '@/lib/extension-pieces'
import { repoOf, type DecompositionNode, type RunDetail, type Task } from '@/lib/forge'
import { useRun } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { look, taskLook } from '@/lib/status'
import { nowRank, nowText, taskTime } from '@/lib/tasknow'
import { duration, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useCommands, useSelection } from '@/workbench/context'
import { PieceMarks, RowKeys } from '@/workbench/Pieces'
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
  return <ModelPlate model={alias} effort={effort} />
}

const SEVERITIES = ['P0', 'P1', 'P2', 'P3'] as const

// Where is the run the rows are of: its key, and its project's root folder.
interface Where {
  run: string
  project: string
}

function TaskCell({ row, summaries, where }: { row: TaskRow; summaries: boolean; where: Where }) {
  const { task, node } = row
  const cell = useRef<HTMLSpanElement>(null)
  // A subtask is a task of its parent's own plan: the extensions are told of the run's tasks.
  const placed = useRowSlot('task.row', task ? aboutTask(where.project, where.run, task) : null, cell)
  const state = task ? taskLook(task) : look(node?.status)
  const id = task?.id ?? node?.task ?? row.id
  const line = task ? (summaries && task.summary?.sentence ? task.summary.sentence : task.title) : node?.title
  return (
    <span ref={cell} className="relative flex min-w-0 flex-col gap-0.5">
      <span className="flex min-w-0 items-center gap-2">
        <Lamp state={state.lamp} label={state.word} />
        <span className="truncate font-mono text-[13px] text-ink-strong">{id}</span>
        <PieceMarks placed={placed} plain className="ml-auto" />
      </span>
      {line && <span className="line-clamp-2 pl-[17px] text-[12px] leading-[1.35] text-muted-foreground">{line}</span>}
      <RowKeys placed={placed} className="top-4 right-0" />
    </span>
  )
}

function NowCell({ task }: { task: Task }) {
  // Only a running task counts up.
  const now = useNow(task.now ? 1000 : 3_600_000) / 1000
  const words = nowText(task, now)
  if (words.tone === 'done') return <span className="mono-meta text-muted-foreground">—</span>
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className={cn('text-[13px]', words.tone === 'live' ? 'text-ink-strong' : words.tone === 'stop' ? 'text-warn-ink' : 'text-ink')}>
        {words.text}
        {words.tasks && (
          <>
            {' '}
            {words.tasks.map((t, i) => (
              <span key={t.id} className={cn('font-mono', t.stopped && 'text-alert-ink')}>
                {i > 0 && ', '}
                {t.id}
                {t.stopped && ' (stopped)'}
              </span>
            ))}
          </>
        )}
      </span>
      {words.detail && <span className="truncate mono-meta text-muted-foreground">{words.detail}</span>}
      {words.quiet && <span className="label-small text-warn-ink">{words.quiet}</span>}
    </span>
  )
}

function TimeCell({ task }: { task: Task }) {
  const now = useNow(task.status === 'RUNNING' ? 1000 : 3_600_000) / 1000
  const time = taskTime(task, now)
  return <span className="mono-meta text-muted-foreground">{time === null ? '' : duration(time)}</span>
}

function taskColumns(summaries: boolean, where: Where): GridColumn<TaskRow>[] {
  return [
    {
      id: 'task',
      header: 'Task',
      accessorFn: (row) => row.task?.id ?? row.node?.task ?? row.id,
      cell: ({ row }) => <TaskCell row={row.original} summaries={summaries} where={where} />,
      size: 300,
      minSize: 160,
      enableHiding: false,
      meta: { filter: 'text', grow: true },
    },
    {
      id: 'status',
      header: 'Status',
      accessorFn: (row) => (row.task ? taskLook(row.task).word : look(row.node?.status).word),
      cell: ({ getValue }) => <span className="text-[13px] text-ink">{getValue() as string}</span>,
      size: 120,
      meta: { filter: 'select' },
    },
    {
      id: 'now',
      header: 'Now',
      accessorFn: (row) => (row.task ? nowRank(row.task) : 9),
      cell: ({ row }) => (row.original.task ? <NowCell task={row.original.task} /> : null),
      size: 240,
      sortFn: 'basic',
      sortDescFirst: false, // a rank: running first
    },
    {
      id: 'wave',
      header: 'Wave',
      accessorFn: (row) => row.task?.wave ?? null,
      cell: ({ getValue }) => <span className="mono-value text-ink">{(getValue() as number | null) ?? ''}</span>,
      size: 64,
      sortFn: 'basic',
      sortDescFirst: false,
      sortUndefined: 'last',
      meta: { align: 'end', filter: 'select' },
    },
    {
      id: 'dwarf',
      header: 'Dwarf',
      accessorFn: (row) => row.task?.dwarf ?? row.node?.model ?? '',
      cell: ({ getValue }) => modelSpec(getValue() as string),
      size: 130,
      meta: { filter: 'select' },
    },
    {
      id: 'qa',
      header: 'QA',
      accessorFn: (row) => row.task?.qa ?? '',
      cell: ({ getValue }) => modelSpec(getValue() as string),
      size: 130,
      meta: { title: 'QA, the reviewer', filter: 'select' },
    },
    {
      id: 'tries',
      header: 'Tries',
      accessorFn: (row) => row.task?.attempts_total ?? row.node?.attempts ?? 0,
      cell: ({ row }) => {
        const task = row.original.task
        const tries = task?.attempts_total ?? row.original.node?.attempts ?? 0
        return (
          <span className="mono-value text-ink">
            {tries}
            {task?.attempt_cap ? `/${task.attempt_cap}` : ''}
          </span>
        )
      },
      size: 64,
      sortFn: 'basic',
      meta: { align: 'end' },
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
      size: 120,
      sortFn: 'basic',
    },
    {
      id: 'time',
      header: 'Time',
      accessorFn: (row) => (row.task ? (taskTime(row.task, Date.now() / 1000) ?? -1) : -1),
      cell: ({ row }) => (row.original.task ? <TimeCell task={row.original.task} /> : null),
      size: 80,
      sortFn: 'basic',
      meta: { align: 'end' },
    },
  ]
}

const getRowId = (row: TaskRow) => row.id
const getSubRows = (row: TaskRow) => row.subRows
const isBool = (value: unknown): value is boolean => typeof value === 'boolean'

export default function TasksPanel() {
  const [picked, selection] = useSelection()
  const live = useRun(picked.run)
  const commands = useCommands()
  const run: RunDetail | undefined = live.value
  const [summaries, setSummaries] = usePref('tasks.summaries', true, isBool)
  const [filters, setFilters] = useState(false)
  const tasks = run?.tasks
  const rows = useMemo(() => taskRows(tasks ?? []), [tasks])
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
        <span className="mono-meta text-muted-foreground">
          {run ? `${run.tasks.length} ${run.tasks.length === 1 ? 'task' : 'tasks'}` : ''}
        </span>
        <span className="flex-1" />
        {hasSummaries && (
          <>
            <span className="label-small text-muted-foreground">Summaries</span>
            <ToggleGroup size="sm" aria-label="Summaries" value={[summaries ? 'on' : 'off']} onValueChange={(v) => v[0] && setSummaries(v[0] === 'on')}>
              <ToggleGroupItem value="on">On</ToggleGroupItem>
              <ToggleGroupItem value="off">Off</ToggleGroupItem>
            </ToggleGroup>
          </>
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
              <Empty>
                <EmptyIcon name="list" />
                <EmptyTitle>No tasks yet</EmptyTitle>
                <EmptyDescription>forge has not planned this run's tasks.</EmptyDescription>
              </Empty>
            }
          />
        )}
      </div>
      {row.menu}
    </div>
  )
}
