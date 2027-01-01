// The Tasks panel: the selected run's tasks, one line each. A row has the task's lamp, id and title (or what it did in
// a sentence, when the run has summaries), its state in words (what its agent does now, what it waits for, how it
// ended), its repository in a run of several, its model, its tries, its findings and the time agents worked on it. A
// column with nothing to say is not there; the reviewer and the wave are shown from Columns. Tasks their planner put in
// groups stand under its words for them. The bank above keeps the tasks of one state. A task that was split has its
// parts under it, through every level, open until all of them are in. Picking a row shows it beside the table; Session
// opens what its dwarf says.
import { useCallback, useMemo, useRef, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { ModelPlate } from '@/components/forge/plate'
import { SeverityCounts } from '@/components/forge/severity'
import { DataGrid } from '@/components/data-grid/data-grid'
import { GridColumnsMenu } from '@/components/data-grid/columns-menu'
import { useDataGrid, type GridColumn } from '@/components/data-grid/grid'
import { Reading } from '@/components/say'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { Toggle } from '@/components/ui/toggle'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { taskDiff } from '@/lib/diff'
import { aboutTask } from '@/lib/extension-pieces'
import type { DecompositionNode, PlanGroup, RunDetail, RunRepo, Task } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { useRun } from '@/lib/live'
import { groupReview, inGroups } from '@/lib/plan-groups'
import { everyTask, findTask, ownName, partsLeft, partsOf, triesOn } from '@/lib/parts'
import { usePref } from '@/lib/prefs'
import { projectIn, projectOf, rootOf } from '@/lib/run-repos'
import { bySeverity, foundIn } from '@/lib/results'
import { useMost, useSeen } from '@/lib/settled'
import { look, taskLook } from '@/lib/status'
import { countGroups, nowRank, nowText, taskGroup, taskTime, type TaskGroup } from '@/lib/tasknow'
import { duration, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { saysMore } from '@/lib/words'
import { useCommands, usePickToDraw } from '@/workbench/context'
import { RowPieces } from '@/workbench/Pieces'
import { taskEntries } from '@/workbench/row-entries'
import { useRowSlot } from '@/workbench/use-pieces'
import { useRowMenu } from '@/workbench/use-row-menu'
import { EnvironmentBanner } from './environment-banner'
import { SessionKey } from './session-key'

// A row: a task of the run or a part of one, which is a node of its decomposition and no more with an older forge.
export interface TaskRow {
  id: string
  task?: Task
  all?: readonly Task[] // the tasks beside it: what this one waits for is among them
  node?: DecompositionNode
  group: string // of the plan's groups, '' for none; a part is in its task's
  repo?: RunRepo // where it works, in a run of several repositories
  subRows?: TaskRow[]
}

function taskRows(tasks: readonly Task[], all: readonly Task[], repos?: readonly RunRepo[]): TaskRow[] {
  return tasks.map((task) => {
    const group = task.group ?? ''
    const parts = partsOf(task)
    const row = { id: task.id, task, all, group, repo: repos?.find(({ name }) => name === task.repo) }
    return { ...row, subRows: parts.length ? taskRows(parts, parts, repos).map((part) => ({ ...part, group })) : nodeRows(task, task.id, group) }
  })
}

function nodeRows(task: Task, parent: string, group: string): TaskRow[] | undefined {
  const nodes = task.decomposition?.nodes.filter((node) => node.parent === parent) ?? []
  return nodes.length ? nodes.map((node) => ({ id: node.id, node, group, subRows: nodeRows(task, node.id, group) })) : undefined
}

function modelSpec(spec: string | null | undefined) {
  if (!spec) return <span className="text-muted-foreground">—</span>
  const [alias, effort] = spec.split(':')
  return <ModelPlate model={alias} effort={effort} title={spec.replace(':', ' ')} />
}

// Where is the run the rows are of: its key, and its project's root folder, unless a row has a repository of its own.
interface Where {
  run: string
  project: string
}

const NAME = 150 // px of the cell for the lamp and enough of the task's name

function TaskCell({ row, summaries, where }: { row: TaskRow; summaries: boolean; where: Where }) {
  const { task, node, repo } = row
  const cell = useRef<HTMLSpanElement>(null)
  const placed = useRowSlot('task.row', task ? aboutTask(repo ? rootOf(repo) : where.project, where.run, task) : null, cell)
  const state = task ? taskLook(task) : look(node?.status)
  const id = ownName(row.id)
  const line = saysMore(id, task ? (summaries && task.summary?.sentence ? task.summary.sentence : task.title) : node?.title)
  return (
    <span ref={cell} className="@container relative flex min-w-0 items-center gap-2">
      <Lamp of={`${where.run} ${row.id}`} state={state.lamp} label={state.word} />
      {/* The name comes first. With less than eight letters of room the title wraps out of sight, as the cell is one line high. */}
      <span className="flex h-5 min-w-0 flex-1 flex-wrap items-baseline gap-x-2 overflow-hidden text-[13px] leading-5">
        <span className="max-w-full flex-none truncate font-mono text-ink-strong">{id}</span>
        {line && (
          <span className="min-w-0 flex-[1_1_8ch] truncate text-muted-foreground" title={line}>
            {line}
          </span>
        )}
      </span>
      <RowPieces placed={placed} beside={NAME} className="ml-auto" />
    </span>
  )
}

const TONE = { live: 'text-ink-strong', stop: 'text-warn-ink', wait: 'text-ink', done: 'text-ink-2' } as const

function StateCell({ task, all }: { task: Task; all?: readonly Task[] }) {
  // Only a task that something works on counts up.
  const now = useNow(task.now || task.splitting ? 1000 : 3_600_000) / 1000
  const words = nowText(task, now, all)
  const { lamp } = taskLook(task)
  const names = words.tasks?.map((t) => ownName(t.id)).join(', ')
  const said = [[words.text, names].filter(Boolean).join(' '), words.detail, words.quiet].filter(Boolean).join(', ')
  const whole = [said, words.code].filter(Boolean).join('\n')
  // The command a task runs comes last, in the room that is left. With less than twelve letters of room it
  // wraps out of sight, as the cell is one line high: a command cut to its first letters says nothing. What is said beside
  // the names of tasks has the room that they leave.
  const withCommand = words.code && !words.quiet && 'h-5 flex-wrap overflow-hidden'
  return (
    <span className={cn('flex min-w-0 items-baseline gap-x-1.5 text-[13px] leading-5', withCommand)} title={whole}>
      <span className={cn('flex-none', lamp === 'red' ? 'text-alert-ink' : TONE[words.tone])}>{words.text}</span>{' '}
      {words.tasks && (
        <span className="min-w-0 truncate mono-code text-ink">
          {words.tasks.map((t, i) => (
            <span key={t.id} className={cn(t.stopped && 'text-alert-ink')}>
              {i > 0 && ', '}
              {ownName(t.id)}
              {t.stopped && <span className="sr-only"> (stopped)</span>}
            </span>
          ))}
        </span>
      )}{' '}
      {words.quiet ? (
        <span className="min-w-0 truncate mono-meta text-warn-ink">{words.quiet}</span>
      ) : (
        <>
          {words.detail && <span className={cn('mono-meta text-muted-foreground', words.code ? 'flex-none' : 'min-w-0 truncate', words.tasks && 'flex-1')}>{words.detail}</span>}{' '}
          {words.code && <span className="min-w-0 flex-[1_1_12ch] truncate mono-code text-muted-foreground">{words.code}</span>}
        </>
      )}
    </span>
  )
}

function TimeCell({ task }: { task: Task }) {
  const now = useNow(task.status === 'RUNNING' ? 1000 : 3_600_000) / 1000
  const time = taskTime(task, now)
  return <span className="mono-meta text-muted-foreground">{time === null ? '' : duration(time)}</span>
}

// capText is how many of the tries that forge gives a task it has spent.
function capText({ attempt_cap: cap, attempts_total: spent }: Task, tries: number): string | undefined {
  if (!cap) return undefined
  return `${Math.max(tries, spent)} of ${cap} tries at most${spent > tries ? ': a review that is made again counts too' : ''}`
}

const stateWord = (row: TaskRow) => (row.task ? taskLook(row.task).word : look(row.node?.status).word)
const stateRank = (row: TaskRow) => (row.task ? nowRank(row.task) : 9)

// What the rows have something to say of: a run whose tasks all took one try and left no finding has no column for either,
// and only one that works in several repositories has one for where each task does.
interface Says {
  repos: boolean
  tries: boolean
  findings: number // px that they take in the row with the most of them, 0 without any
}

// Measured at every interface size: a badge is 28.8 to 30.1 px wide, a digit beside it 7.8.
const BADGE = 31
const DIGIT = 8

// roomOf is what a task's findings take side by side: a badge for each severity, and how many where there is more than one.
function roomOf(task: Task): number {
  const f = foundIn(task)
  if (!f?.confirmed) return 0
  const found = bySeverity(f)
  return found.reduce((px, [, n]) => px + BADGE + (n > 1 ? 2 + DIGIT * String(n).length : 0), 4 * (found.length - 1))
}

const HIDDEN = ['qa', 'wave'] // shown from Columns: what one looks up, not what one follows a run by

// The widths leave the task's own column 180 px in the main area beside the sidebar and the detail pane.
// With less room the columns go in the order of their drop, the wave first.
function taskColumns(summaries: boolean, where: Where, says: Says): GridColumn<TaskRow>[] {
  const columns: (GridColumn<TaskRow> | false)[] = [
    {
      id: 'task',
      header: 'Task',
      accessorFn: (row) => row.id,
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
        row.original.task ? (
          <StateCell task={row.original.task} all={row.original.all} />
        ) : (
          <span className="block truncate text-[13px] leading-5 text-ink-2 first-letter:uppercase">{getValue() as string}</span>
        ),
      size: 236,
      minSize: 120,
      // Where a task is, not its word: running first, then what starts soonest.
      sortFn: (a, b) => stateRank(a.original) - stateRank(b.original),
      sortDescFirst: false,
      meta: { title: 'State, and what it does now', filter: 'select' },
    },
    says.repos && {
      id: 'repo',
      header: 'Repository',
      accessorFn: (row) => row.repo?.name ?? '',
      cell: ({ getValue }) => <span className="block truncate mono-meta text-ink-2">{getValue() as string}</span>,
      size: 116,
      meta: { title: 'The repository it works in', filter: 'select', drop: 1 },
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
      meta: { title: 'Wave: the tasks that can run side by side', align: 'end', filter: 'select', drop: 6 },
    },
    {
      id: 'dwarf',
      header: 'Dwarf',
      accessorFn: (row) => row.task?.dwarf ?? row.node?.model ?? '',
      cell: ({ getValue }) => modelSpec(getValue() as string),
      size: 148,
      meta: { title: 'Dwarf, who does the work', filter: 'select', drop: 3 },
    },
    {
      id: 'qa',
      header: 'Reviewer',
      accessorFn: (row) => row.task?.qa ?? '',
      cell: ({ getValue }) => modelSpec(getValue() as string),
      size: 148,
      meta: { title: 'Reviewer, who reads the work', filter: 'select', drop: 5 },
    },
    says.tries && {
      id: 'tries',
      header: 'Tries',
      accessorFn: (row) => (row.task ? triesOn(row.task) : (row.node?.attempts ?? 0)),
      cell: ({ row, getValue }) => {
        const task = row.original.task
        const tries = getValue() as number
        return (
          <span className="text-[13px] tabular-nums text-ink" title={task && tries ? capText(task, tries) : undefined}>
            {tries || ''}
          </span>
        )
      },
      size: 58,
      sortFn: 'basic',
      meta: { align: 'end', drop: 4 },
    },
    says.findings > 0 && {
      id: 'findings',
      header: 'Findings',
      accessorFn: (row) => {
        const f = row.task && foundIn(row.task)
        // One of a severity weighs more than any number of the next.
        return f ? ((f.P0 * 1e4 + f.P1) * 1e4 + f.P2) * 1e4 + f.P3 + (f.confirmed ? 0.5 : 0) : 0
      },
      cell: ({ row }) => {
        const f = row.original.task && foundIn(row.original.task)
        return f?.confirmed ? <SeverityCounts counts={bySeverity(f)} /> : null
      },
      size: Math.max(96, Math.ceil(says.findings) + 20),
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
      meta: { title: 'How long agents worked on it', align: 'end' },
    },
  ]
  return columns.filter((column) => column !== false)
}

const getRowId = (row: TaskRow) => row.id
const getSubRows = (row: TaskRow) => row.subRows
const opened = ({ task }: TaskRow) => !!task && partsLeft(task).length > 0
const NONE: string[] = []
const isBool = (value: unknown): value is boolean => typeof value === 'boolean'

const MANY = 12 // tasks: a shorter table is read, not filtered

type Which = TaskGroup | 'all'

// TaskBank keeps the tasks of one state, or all of them, with how many each has. A run whose tasks are all
// in one state has nothing to choose: it says how many there are. Until all are done a state that had tasks keeps its key.
function TaskBank({ tasks, which, onChange }: { tasks: Task[]; which: Which; onChange: (which: Which) => void }) {
  const states = tasks.map(taskGroup)
  const seen = useSeen(states)
  const groups = countGroups(tasks, states.every((state) => state === 'done') ? [which] : [which, ...seen])
  if (groups.length < 2 && which === 'all') {
    return <span className="mono-meta text-muted-foreground">{`${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`}</span>
  }
  return (
    <ToggleGroup size="sm" aria-label="Which tasks" value={[which]} onValueChange={(v) => onChange((v[0] as Which | undefined) ?? 'all')}>
      <ToggleGroupItem value="all">
        All <Count n={tasks.length} />
      </ToggleGroupItem>
      {groups.map(({ id, word, lamp, n }) => (
        <ToggleGroupItem key={id} value={id}>
          <Lamp state={lamp} decorative pulse={false} />
          {word} <Count n={n} />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

// GroupNote says how a group of the plan is doing: the one review of all its tasks, its tasks at work, those that stopped
// or need somebody, and the done.
function GroupNote({ group, tasks }: { group?: PlanGroup; tasks: Task[] }) {
  const review = groupReview(group)
  const counts = countGroups(tasks)
    .filter(({ id }) => id !== 'waiting')
    .map(({ id, word, lamp, n }) => ({ id, lamp, word: id === 'done' && n === tasks.length ? 'all done' : `${n} ${word.toLowerCase()}` }))
  return [...(review ? [{ id: 'review', ...review }] : []), ...counts].map(({ id, lamp, word }) => (
    <span key={id} className="inline-flex items-center gap-1.5">
      <Lamp state={lamp} decorative pulse={false} />
      {word}
    </span>
  ))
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
  const places = run?.repos
  const rows = useMemo(() => taskRows((tasks ?? []).filter((task) => which === 'all' || taskGroup(task) === which), tasks ?? [], places), [tasks, which, places])
  const key = run?.key ?? ''
  const project = run ? projectIn(run) : ''
  const every = useMemo(() => everyTask(tasks ?? []), [tasks])
  const tries = useMost(key, every.some((task) => triesOn(task) > 1) ? 1 : 0) > 0
  const findings = useMost(key, Math.max(0, ...every.map(roomOf)))
  const repos = !!places
  const columns = useMemo(() => taskColumns(summaries, { run: key, project }, { repos, tries, findings }), [summaries, key, project, repos, tries, findings])
  // The groups of its plan, for a run that has some. A folded one stays folded while the window lives.
  const parts = useMemo(() => inGroups(tasks ?? [], run?.groups), [tasks, run?.groups])
  const [folded, setFolded] = useKept(`tasks-folded:${key}`, NONE)
  const groups = parts
    ? {
        of: (row: TaskRow) => row.group,
        order: parts.map((part) => part.id),
        head: (id: string) => {
          const part = parts.find((one) => one.id === id)
          return <span title={part?.goal ?? undefined}>{part?.title ?? 'The other tasks'}</span>
        },
        note: (id: string, held: TaskRow[]) => <GroupNote group={run?.groups?.find((one) => one.id === id)} tasks={held.flatMap((row) => row.task ?? [])} />,
        closed: folded,
        onFold: (id: string, closed: boolean) => setFolded((now) => (closed ? [...now, id] : now.filter((one) => one !== id))),
      }
    : undefined
  const table = useDataGrid({ id: 'tasks', columns, data: rows, getRowId, getSubRows, opened, hidden: HIDDEN })
  const onSelect = useCallback((id: string) => selection.pickTask(id), [selection])
  const onActivate = useCallback(() => commands.openPanel('task-controls'), [commands])
  const row = useRowMenu(
    'task.row',
    (id) => {
      const task = run && findTask(run, id)
      return task ? { context: aboutTask(projectOf(run, id), key, task), own: taskEntries(commands, key, id, taskDiff(run, id)) } : null
    },
    picked.task,
  )
  const hasSummaries = every.some((task) => task.summary)

  return (
    <div data-slot="tasks-panel" className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-rule px-2.5 py-1.5">
        {tasks && tasks.length > 0 && <TaskBank key={key} tasks={tasks} which={which} onChange={setWhich} />}
        <span className="flex-1" />
        {hasSummaries && (
          <Toggle size="sm" variant="outline" pressed={summaries} onPressedChange={setSummaries} title="What each task did, in a sentence, in place of its title">
            Summaries
          </Toggle>
        )}
        <SessionKey task={(run && findTask(run, picked.task)?.id) ?? null} />
        {(filters || (tasks?.length ?? 0) > MANY) && (
          <Toggle size="sm" pressed={filters} onPressedChange={setFilters} aria-label="Filter row">
            Filter
          </Toggle>
        )}
        <GridColumnsMenu table={table} id="tasks" />
      </div>
      {run && <EnvironmentBanner run={run} />}
      <div className="min-h-0 flex-1">
        {!run ? (
          <Reading what="the run" error={live.error} />
        ) : (
          <DataGrid
            table={table}
            label="Tasks"
            selected={picked.task}
            onSelect={onSelect}
            onActivate={onActivate}
            onContextMenu={row.onContextMenu}
            filters={filters}
            groups={groups}
            rowHeight={36}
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
