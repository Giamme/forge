// Findings (H1, board 14 centre): every review finding of the picked project and what happened to it,
// as forge-ui's Projects screen lists them: a finding repeated over review rounds is one row. Filters
// by state and severity; rows picked with their boxes (Space) are marked fixed, dismissed, reopened or
// kept to file (finding-actions.tsx). The detail pane shows the row in focus in full (finding-detail.tsx).
import { useCallback, useMemo, useRef } from 'react'
import { GridColumnsMenu } from '@/components/data-grid/columns-menu'
import { DataGrid } from '@/components/data-grid/data-grid'
import { useDataGrid, type GridColumn } from '@/components/data-grid/grid'
import { Severity } from '@/components/forge/severity'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { aboutFinding } from '@/lib/extension-pieces'
import { useKept } from '@/lib/kept'
import { useRuns } from '@/lib/live'
import {
  countsOf,
  filterFindings,
  FINDING_STATES,
  findingKey,
  fpOf,
  SEVERITIES,
  severityOf,
  STATE_WORD,
  summaryOf,
  useFindings,
  type Finding,
  type FindingFilter,
  type ProjectRow,
} from '@/lib/projects'
import { runTitle } from '@/lib/runview'
import { ago, useNow } from '@/lib/time'
import { useCommands } from '@/workbench/context'
import { openFinding } from '@/workbench/open-finding'
import { NoProject, ProjectPick } from '@/workbench/PickInPlace'
import { RowPieces } from '@/workbench/Pieces'
import { findingEntries } from '@/workbench/row-entries'
import { useRowSlot } from '@/workbench/use-pieces'
import { useRowMenu } from '@/workbench/use-row-menu'
import { FindingActions } from './finding-actions'
import { FindingState } from './finding-parts'
import { Bar, Choices, Foot, Model, Say } from './library-parts'
import { useFindingsPick, useProjectHere } from './use-project'

const GRID = 'findings' // the settings key of its columns
const NONE: ReadonlySet<string> = new Set()
const STATES = ['all', ...FINDING_STATES] as const

export default function FindingsPanel() {
  const { project, projects, loading, own } = useProjectHere()
  if (!project) return <NoProject busy={loading} />
  return <Findings key={project.id} project={project} projects={own ? undefined : projects} />
}

// projects, when given, are the ones to pick from: a project's own page has it in its header.
function Findings({ project, projects }: { project: ProjectRow; projects: ProjectRow[] | undefined }) {
  const { id, root } = project
  const [findings, changed] = useFindings(id)
  const { filter, setFilter, picked, pick } = useFindingsPick(id)
  const [checked, setChecked] = useKept<ReadonlySet<string>>(`findings:${id}`, NONE)
  const runs = useRuns().value?.runs
  const goals = useMemo(() => new Map((runs ?? []).map((run) => [run.key, runTitle(run)])), [runs])
  const rows = useMemo(() => findings.value?.rows ?? [], [findings.value])
  const shown = useMemo(() => filterFindings(rows, filter), [rows, filter])
  const counts = useMemo(() => countsOf(rows, filter.shadow), [rows, filter.shadow])
  const shadows = useMemo(() => rows.filter((row) => row.kind === 'shadow').length, [rows])

  // What is checked and still shown: a box under a filter that hides it does not act.
  const ticked = shown.filter((row) => {
    const fp = fpOf(row)
    return fp !== null && checked.has(fp)
  })
  const toggle = useCallback(
    (row: Finding) =>
      setChecked((old) => {
        const fp = fpOf(row)
        if (!fp) return old
        const next = new Set(old)
        if (!next.delete(fp)) next.add(fp)
        return next.size ? next : NONE
      }),
    [setChecked],
  )
  const columns = useMemo(() => findingColumns({ checked, toggle, root, goals }), [checked, toggle, root, goals])
  const table = useDataGrid({ id: GRID, columns, data: shown, getRowId: findingKey, sort: [{ id: 'severity', desc: false }] })
  const store = useCommands()
  const row = useRowMenu(
    'finding.row',
    (at) => {
      const finding = shown.find((f) => findingKey(f) === at)
      return finding ? { context: aboutFinding(root, finding), own: findingEntries(store, finding) } : null
    },
    picked,
  )
  const narrowed = filter.status !== 'open' || filter.severity !== 'all' || filter.text.trim() !== ''

  return (
    <div data-slot="findings" className="flex h-full min-h-0 flex-col">
      <Bar>
        {projects && <ProjectPick projects={projects} />}
        <Choices
          label="State"
          value={filter.status}
          options={STATES.filter((s) => s === 'all' || s === 'open' || s === filter.status || (counts[s] ?? 0) > 0).map((s) => ({
            value: s,
            label: s === 'all' ? 'All' : STATE_WORD[s],
            count: findings.value && (counts[s] ?? 0), // none said before they are read
          }))}
          onChange={(status) => setFilter({ ...filter, status })}
        />
        <label className="flex items-center gap-1.5">
          <span className="label-small text-muted-foreground">Severity</span>
          <NativeSelect size="sm" value={filter.severity} onChange={(e) => setFilter({ ...filter, severity: e.target.value as FindingFilter['severity'] })}>
            <NativeSelectOption value="all">all</NativeSelectOption>
            {SEVERITIES.map((s) => (
              <NativeSelectOption key={s} value={s}>
                {s}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <Input
          size="sm"
          type="search"
          aria-label="Filter the findings"
          placeholder="Words, a file or a model"
          value={filter.text}
          onChange={(e) => setFilter({ ...filter, text: e.target.value })}
          className="min-w-32 flex-[1_1_140px]"
        />
        <span className="flex flex-none items-center gap-1.5">
          {shadows > 0 && (
            <label className="mr-1 flex items-center gap-1.5 text-[12.5px] text-ink-2" title="Findings of shadow reviews, which check a reviewer and hold nothing back">
              <input
                type="checkbox"
                checked={filter.shadow}
                // Without them, no state holds only them.
                onChange={(e) => setFilter({ ...filter, shadow: e.target.checked, status: filter.status === 'shadow' ? 'all' : filter.status })}
                className="accent-[var(--fd-route)]"
              />
              Shadow reviews <span className="font-mono text-[11px] text-muted-foreground">{shadows}</span>
            </label>
          )}
          <GridColumnsMenu table={table} id={GRID} />
          <Tip label="Read the findings again">
            <Button variant="ghost" size="icon-sm" aria-label="Read the findings again" onClick={changed}>
              <Icon name="refresh" size={14} />
            </Button>
          </Tip>
        </span>
      </Bar>
      {ticked.length > 0 && (
        <FindingActions
          project={id}
          id="list"
          rows={ticked}
          onDone={() => {
            setChecked(NONE)
            changed()
          }}
          className="border-b border-rule bg-module-2 px-2.5 py-2"
          before={
            <span className="mr-auto pr-2">
              <span className="font-semibold text-ink-strong">
                {ticked.length} {ticked.length === 1 ? 'finding' : 'findings'} picked
              </span>
            </span>
          }
          after={
            <Button size="sm" variant="ghost" onClick={() => setChecked(NONE)}>
              Clear
            </Button>
          }
        />
      )}
      <div className="min-h-0 flex-1">
        {!findings.value ? (
          <Say busy={findings.loading} alert={!!findings.error}>
            {findings.error ? `forge could not read the findings: ${findings.error}.` : 'Reading the findings.'}
          </Say>
        ) : (
          <DataGrid
            table={table}
            label={`${project.name} findings`}
            selected={picked}
            onSelect={pick}
            onActivate={(finding) => openFinding(store, finding)}
            onTick={toggle}
            onContextMenu={row.onContextMenu}
            rowHeight={50}
            empty={
              <Say>
                {rows.length === 0
                  ? 'No review finding in this project yet.'
                  : counts.all === 0
                    ? 'Only shadow reviews found something. Tick Shadow reviews to see it.'
                    : filter.status === 'open' && !narrowed
                      ? 'Nothing is open: every finding was dealt with.'
                      : 'No finding matches.'}
              </Say>
            }
          />
        )}
      </div>
      {row.menu}
      {findings.value && (
        <Foot className="flex-nowrap">
          <span aria-live="polite" className="flex-none">
            {shown.length} of {counts.all} shown
          </span>
          {(findings.value.notes ?? []).map((note) => (
            <span key={note} className="min-w-0 truncate" title={note}>
              {note.charAt(0).toUpperCase() + note.slice(1)}
            </span>
          ))}
          <span className="flex-1" />
          <span className="flex-none">Space ticks, Enter shows the diff</span>
        </Foot>
      )}
    </div>
  )
}

const SUMMARY = 260 // px of the cell for how bad a finding is and enough of what it says

function FindingCell({ finding: f, project }: { finding: Finding; project: string }) {
  const cell = useRef<HTMLDivElement>(null)
  const placed = useRowSlot('finding.row', aboutFinding(project, f), cell)
  const p = severityOf(f)
  const times = f.count ?? 1
  return (
    <div ref={cell} className="@container relative flex min-w-0 items-start gap-2">
      {p === null ? <span className="w-7 flex-none text-center mono-meta text-muted-foreground">—</span> : <Severity p={p} className="flex-none" />}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-body font-semibold text-ink-strong" title={summaryOf(f)}>
            {summaryOf(f)}
          </span>
          {times > 1 && (
            <span className="flex-none mono-meta text-muted-foreground" title={`Found in ${times} reviews`}>
              {times}×
            </span>
          )}
          <RowPieces placed={placed} beside={SUMMARY} className="ml-auto" />
        </div>
        <div className="truncate mono-meta text-muted-foreground">{f.location ?? ''}</div>
      </div>
    </div>
  )
}

// AgeCell is when a finding was last found.
function AgeCell({ at }: { at: number | null | undefined }) {
  const now = useNow(60_000)
  return <span className="mono-meta text-muted-foreground">{at ? ago(now - at * 1000) : ''}</span>
}

interface Cells {
  checked: ReadonlySet<string>
  toggle: (row: Finding) => void
  root: string
  goals: Map<string, string>
}

function findingColumns({ checked, toggle, root, goals }: Cells): GridColumn<Finding>[] {
  return [
    {
      id: 'pick',
      header: '',
      enableSorting: false,
      enableHiding: false,
      size: 34,
      meta: { title: 'Pick', fixed: true },
      cell: ({ row }) => {
        const fp = fpOf(row.original)
        if (!fp) return null
        return (
          <input
            type="checkbox"
            aria-label={`Pick: ${summaryOf(row.original)}`}
            checked={checked.has(fp)}
            onClick={(event) => event.stopPropagation()}
            onChange={() => toggle(row.original)}
            className="mt-[3px] accent-[var(--fd-route)]"
          />
        )
      },
    },
    {
      id: 'severity',
      header: 'Finding',
      accessorFn: (row) => severityOf(row) ?? 9,
      size: 420,
      minSize: 300,
      meta: { grow: true },
      enableHiding: false,
      sortDescFirst: false,
      cell: ({ row }) => <FindingCell finding={row.original} project={root} />,
    },
    {
      id: 'run',
      header: 'Found in',
      accessorFn: (row) => `${goals.get(row.run ?? '') ?? row.run_id ?? ''} ${row.task ?? ''}`,
      size: 190,
      meta: { drop: 2, title: 'Run and task' },
      cell: ({ row: { original: f } }) => (
        <div className="min-w-0">
          <div className="truncate text-[13px] text-ink-2" title={goals.get(f.run ?? '')}>
            {goals.get(f.run ?? '') ?? f.run_id ?? 'A run that is gone'}
          </div>
          <div className="truncate mono-meta text-muted-foreground">{f.task ?? (f.final_review ? 'final review' : (f.kind ?? ''))}</div>
        </div>
      ),
    },
    {
      id: 'reviewer',
      header: 'Reviewer',
      accessorFn: (row) => row.reviewer ?? '',
      size: 126,
      meta: { drop: 3 },
      cell: ({ row }) => (
        <span className="inline-flex">
          <Model spec={row.original.reviewer} />
        </span>
      ),
    },
    {
      id: 'found',
      header: 'Found',
      accessorFn: (row) => row.at ?? 0,
      size: 96,
      sortFn: 'basic',
      meta: { drop: 1, align: 'end', title: 'When it was last found' },
      cell: ({ row }) => (
        <span className="block">
          <AgeCell at={row.original.at} />
        </span>
      ),
    },
    {
      id: 'status',
      header: 'State',
      accessorFn: (row) => row.status,
      size: 108,
      cell: ({ row }) => (
        <span className="flex">
          <FindingState finding={row.original} />
        </span>
      ),
    },
  ]
}

