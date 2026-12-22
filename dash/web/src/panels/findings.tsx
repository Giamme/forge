// Findings (H1, board 14 centre): every review finding of the picked project and what happened to it,
// as forge-ui's Projects screen lists them: a finding repeated over review rounds is one row. Filters
// by state and severity; rows picked with their boxes are marked fixed, dismissed, reopened or kept to
// file as a GitHub issue, each through its `forge findings` command, shown first. Marking one to file
// sends nothing to GitHub: forge keeps a draft, which `forge issues` files once you say so.
import { useCallback, useMemo, useRef, useState, type FormEvent } from 'react'
import { DataGrid } from '@/components/data-grid/data-grid'
import { useDataGrid, type GridColumn } from '@/components/data-grid/grid'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { Severity } from '@/components/forge/severity'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useAsk } from '@/lib/ask'
import type { LibraryRequest } from '@/lib/commands'
import { aboutFinding } from '@/lib/extension-pieces'
import { useKept } from '@/lib/kept'
import {
  ALL_FINDINGS,
  countsOf,
  filterFindings,
  fpOf,
  isOpen,
  SEVERITIES,
  STATE_WORD,
  summaryOf,
  useFindings,
  usePickedProject,
  useProjects,
  type Finding,
  type FindingFilter,
} from '@/lib/projects'
import { clock } from '@/lib/time'
import { cn } from '@/lib/utils'
import { Bar, Choices, Foot, Model, Say } from './library-parts'
import { useCommands } from '@/workbench/context'
import { NoProject, ProjectPick } from '@/workbench/PickInPlace'
import { PieceMarks, RowKeys } from '@/workbench/Pieces'
import { findingEntries } from '@/workbench/row-entries'
import { useRowSlot } from '@/workbench/use-pieces'
import { useRowMenu } from '@/workbench/use-row-menu'

type Action = 'fix' | 'dismiss' | 'reopen' | 'to-file'

const LAMP: Record<string, LampState> = {
  open: 'off',
  'to-file': 'route',
  filed: 'amber',
  fixed: 'green',
  swept: 'green',
  dismissed: 'off',
  duplicate: 'off',
  shadow: 'hollow-amber',
  unlabelled: 'hollow-amber',
  superseded: 'hollow-amber',
}

const NONE: ReadonlySet<string> = new Set()

export default function FindingsPanel() {
  const [projects] = useProjects()
  const [id] = usePickedProject(projects.value?.projects)
  const project = projects.value?.projects.find((p) => p.id === id)
  const [version, setVersion] = useState(0)
  const [findings, again] = useFindings(id, version)
  const [filter, setFilter] = useState<FindingFilter>(ALL_FINDINGS)
  const [checked, setChecked] = useKept<ReadonlySet<string>>(`findings:${id}`, NONE)
  const [selected, setSelected] = useState<string | null>(null)
  const rows = useMemo(() => findings.value?.rows ?? [], [findings.value])
  const shown = useMemo(() => filterFindings(rows, filter), [rows, filter])
  const counts = useMemo(() => countsOf(rows, filter.shadow), [rows, filter.shadow])

  // What is checked and still shown: a box under a filter that hides it does not act.
  const picked = shown.filter((row) => {
    const fp = fpOf(row)
    return fp !== null && checked.has(fp)
  })
  const toggle = useCallback((fp: string, on: boolean) => {
    setChecked((old) => {
      const next = new Set(old)
      if (on) next.add(fp)
      else next.delete(fp)
      return next.size ? next : NONE
    })
  }, [setChecked])
  const root = project?.root ?? ''
  const columns = useMemo(() => findingColumns(checked, toggle, root), [checked, toggle, root])
  const table = useDataGrid({ id: 'findings', columns, data: shown, getRowId: rowId, sort: [{ id: 'severity', desc: false }] })
  const store = useCommands()
  const row = useRowMenu(
    'finding.row',
    (at) => {
      const finding = shown.find((f) => rowId(f) === at)
      return finding ? { context: aboutFinding(root, finding), own: findingEntries(store, finding) } : null
    },
    selected,
  )

  if (!id) return <NoProject busy={projects.loading} />

  const statuses = (['all', 'open', 'to-file', 'filed', 'fixed', 'swept', 'dismissed', 'duplicate', 'superseded'] as const).filter(
    (s) => s === 'all' || s === 'open' || (counts[s] ?? 0) > 0,
  )
  const done = () => {
    setChecked(NONE)
    setVersion((n) => n + 1)
  }

  return (
    <div data-slot="findings" className="flex h-full min-h-0 flex-col">
      <Bar>
        <ProjectPick projects={projects.value?.projects} />
        <Choices
          label="State"
          value={filter.status}
          options={statuses.map((s) => ({ value: s, label: s === 'all' ? 'All' : STATE_WORD[s], count: counts[s] ?? 0 }))}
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
          aria-label="Filter the findings"
          placeholder="Filter"
          value={filter.text}
          onChange={(e) => setFilter({ ...filter, text: e.target.value })}
          className="w-36"
        />
        <label className="flex items-center gap-1.5 text-body text-ink">
          <input type="checkbox" checked={filter.shadow} onChange={(e) => setFilter({ ...filter, shadow: e.target.checked })} className="accent-[var(--fd-route)]" />
          Shadow reviews
        </label>
        <span className="flex-1" />
        <Tip label="Read the findings again">
          <Button variant="ghost" size="icon-sm" aria-label="Read the findings again" onClick={again}>
            <Icon name="refresh" size={14} />
          </Button>
        </Tip>
      </Bar>
      {picked.length > 0 && <Actions project={id} rows={picked} onDone={done} onClear={() => setChecked(NONE)} />}
      <div className="min-h-0 flex-1">
        {!findings.value ? (
          <Say busy={findings.loading} alert={!!findings.error}>
            {findings.error ? `forge could not read the findings: ${findings.error}.` : 'Reading the findings.'}
          </Say>
        ) : (
          <DataGrid
            table={table}
            label={`${project?.name ?? 'Project'} findings`}
            selected={selected}
            onSelect={setSelected}
            onActivate={(row) => {
              const fp = fpOf(row)
              if (fp) toggle(fp, !checked.has(fp))
            }}
            onContextMenu={row.onContextMenu}
            rowHeight={52}
            empty={<Say>{rows.length === 0 ? 'No review finding in this project yet.' : 'No finding is in this state.'}</Say>}
          />
        )}
      </div>
      {row.menu}
      {findings.value && (
        <Foot>
          <span>
            {shown.length} of {rows.length} shown · a finding repeated over review rounds is one row
          </span>
          {(findings.value.notes ?? []).map((note) => (
            <span key={note} className="text-warn-ink">
              {note}
            </span>
          ))}
        </Foot>
      )}
    </div>
  )
}

function rowId(row: Finding): string {
  return `${row.fp ?? row.record_fp ?? ''}:${row.run ?? ''}:${row.task ?? ''}:${row.summary.slice(0, 40)}`
}

function sevNumber(row: Finding): number {
  const n = Number(row.severity?.replace('P', ''))
  return Number.isInteger(n) && n >= 0 && n <= 3 ? n : 9
}

function FindingCell({ finding: f, project }: { finding: Finding; project: string }) {
  const cell = useRef<HTMLDivElement>(null)
  const placed = useRowSlot('finding.row', aboutFinding(project, f), cell)
  const p = sevNumber(f)
  return (
    <div ref={cell} className="relative flex min-w-0 items-start gap-2 py-1">
      {p <= 3 ? <Severity p={p as 0 | 1 | 2 | 3} /> : <span className="mono-meta text-muted-foreground">—</span>}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-body font-semibold text-ink-strong" title={f.summary}>
            {summaryOf(f)}
          </span>
          <PieceMarks placed={placed} plain className="ml-auto flex-none" />
        </div>
        <div className="truncate mono-meta text-muted-foreground">{f.location ?? ''}</div>
      </div>
      <RowKeys placed={placed} className="top-0 right-0" />
    </div>
  )
}

function findingColumns(checked: ReadonlySet<string>, toggle: (fp: string, on: boolean) => void, project: string): GridColumn<Finding>[] {
  return [
    {
      id: 'pick',
      header: '',
      enableSorting: false,
      enableHiding: false,
      enableResizing: false,
      size: 36,
      meta: { title: 'Pick' },
      cell: ({ row }) => {
        const fp = fpOf(row.original)
        if (!fp) return null
        return (
          <input
            type="checkbox"
            aria-label={`Pick: ${summaryOf(row.original)}`}
            checked={checked.has(fp)}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => toggle(fp, event.target.checked)}
            className="mt-1 accent-[var(--fd-route)]"
          />
        )
      },
    },
    {
      id: 'severity',
      header: 'Finding',
      accessorFn: sevNumber,
      size: 420,
      minSize: 200,
      meta: { grow: true },
      enableHiding: false,
      sortDescFirst: false,
      cell: ({ row }) => <FindingCell finding={row.original} project={project} />,
    },
    {
      id: 'run',
      header: 'Run · task',
      accessorFn: (row) => `${row.run_id ?? ''} ${row.task ?? ''}`,
      size: 210,
      cell: ({ row }) => (
        <div className="min-w-0">
          <div className="truncate text-body text-ink">{row.original.task ?? row.original.kind ?? '—'}</div>
          <div className="truncate mono-meta text-muted-foreground">
            {row.original.run_id ?? ''}
            {row.original.at ? ` · ${clock(row.original.at)}` : ''}
          </div>
        </div>
      ),
    },
    {
      id: 'reviewer',
      header: 'Reviewer',
      accessorFn: (row) => row.reviewer ?? '',
      size: 150,
      cell: ({ row }) => <Model spec={row.original.reviewer} />,
    },
    {
      id: 'seen',
      header: 'Seen',
      accessorFn: (row) => row.count ?? 1,
      size: 64,
      sortDescFirst: false,
      meta: { align: 'end', title: 'Seen, in how many reviews' },
      cell: ({ getValue }) => <span className="mono-value text-ink">{`${getValue() as number}×`}</span>,
    },
    {
      id: 'status',
      header: 'State',
      accessorFn: (row) => row.status,
      size: 120,
      cell: ({ row }) => (
        <span className="inline-flex items-center gap-1.5">
          <Lamp state={LAMP[row.original.status] ?? 'off'} decorative />
          <span className={cn('label-small', isOpen(row.original) ? 'text-alert-ink' : 'text-muted-foreground')}>
            {STATE_WORD[row.original.status] ?? row.original.status}
          </span>
        </span>
      ),
    },
  ]
}

const ACTION_WORDS: Record<Action, { key: string; field?: string; placeholder?: string; title: (n: string) => string; text: string }> = {
  fix: {
    key: 'Mark fixed',
    field: 'Why, or the commit that fixed it',
    placeholder: 'fixed in 3f9a0c1, or how',
    title: (n) => `Mark ${n} fixed?`,
    text: 'forge records them as fixed, with this reason, in the project’s findings.',
  },
  dismiss: {
    key: 'Dismiss',
    field: 'Why it needs no work',
    placeholder: 'not a problem here because…',
    title: (n) => `Dismiss ${n}?`,
    text: 'forge records them as needing no work, with this reason. Reopen brings them back.',
  },
  reopen: { key: 'Reopen', title: (n) => `Reopen ${n}?`, text: 'forge marks them open again.' },
  'to-file': {
    key: 'File as an issue',
    field: 'Issue title (optional)',
    placeholder: 'forge writes one from the findings',
    title: (n) => `Keep ${n} to file as a GitHub issue?`,
    text: 'forge keeps a draft issue for them. Nothing goes to GitHub now: filing it is its own command, which shows itself first.',
  },
}

// Actions is the bar over the grid while findings are picked: what to do with them, and the reason or
// title the command needs, asked before the dialog shows the command.
function Actions({ project, rows, onDone, onClear }: { project: string; rows: Finding[]; onDone: () => void; onClear: () => void }) {
  const ask = useAsk()
  const [action, setAction] = useKept<Action | null>(`findings:${project}:do`, null)
  const [text, setText] = useKept(`findings:${project}:why`, '')
  const fps = [...new Set(rows.map(fpOf).filter((fp): fp is string => fp !== null))]
  const open = rows.filter(isOpen).length
  const n = `${fps.length} ${fps.length === 1 ? 'finding' : 'findings'}`

  const go = (which: Action, value: string) => {
    const words = ACTION_WORDS[which]
    let request: LibraryRequest
    switch (which) {
      case 'fix': {
        const commit = /^[0-9a-f]{7,40}$/.test(value.trim()) ? value.trim() : undefined
        request = commit ? { kind: 'findings.fix', project, fps, commit } : { kind: 'findings.fix', project, fps, reason: value }
        break
      }
      case 'dismiss':
        request = { kind: 'findings.dismiss', project, fps, reason: value }
        break
      case 'reopen':
        request = { kind: 'findings.reopen', project, fps }
        break
      case 'to-file':
        request = value.trim() ? { kind: 'findings.to-file', project, fps, title: value.trim() } : { kind: 'findings.to-file', project, fps }
        break
    }
    ask({ title: words.title(n), text: words.text, action: words.key, request, onDone: () => onDone(), closeOnDone: true })
    setAction(null)
    setText('')
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (action && (action === 'to-file' || text.trim())) go(action, text)
  }

  return (
    <div data-slot="finding-actions" className="flex flex-col gap-2 border-b border-rule bg-module-2 px-2.5 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-ink-strong">{n} picked</span>
        <span className="mono-meta text-muted-foreground">{open === rows.length ? 'all open' : `${open} open`}</span>
        <span className="flex-1" />
        {(['to-file', 'dismiss', 'fix'] as const).map((which) => (
          <Button key={which} size="sm" variant={action === which ? 'default' : 'outline'} onClick={() => setAction(action === which ? null : which)}>
            {ACTION_WORDS[which].key}
          </Button>
        ))}
        <Button size="sm" variant="outline" onClick={() => go('reopen', '')}>
          Reopen
        </Button>
        <Button size="sm" variant="ghost" onClick={onClear}>
          Clear
        </Button>
      </div>
      {action && action !== 'reopen' && (
        <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
          <label htmlFor="finding-action-text" className="label-small text-muted-foreground">
            {ACTION_WORDS[action].field}
          </label>
          <Input
            id="finding-action-text"
            size="sm"
            autoFocus
            value={text}
            maxLength={action === 'to-file' ? 200 : 2000}
            placeholder={ACTION_WORDS[action].placeholder}
            onChange={(e) => setText(e.target.value)}
            className="min-w-48 flex-1"
          />
          <Button size="sm" type="submit" disabled={action !== 'to-file' && !text.trim()}>
            Continue
          </Button>
        </form>
      )}
    </div>
  )
}
