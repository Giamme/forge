// Worktrees (H5, #344, board 18 left): every worktree forge's runs made, in any repository or in the one
// whose page this is, with its state and size, as forge-ui's Worktrees screen reads them (/api/worktrees).
// forge's own rules say what can go (worktreesview.js removable): a failed or finished task's worktree, or a
// folder left where one was. Only those can be ticked. Removing runs `forge worktrees rm PATH…` through the
// confirm dialog: its dry run first, then the removal, never with --force; deleting the merged branches too
// is the dialog's choice. The detail pane shows the one in focus (worktree-detail.tsx).
import { useCallback, useMemo, useState } from 'react'
import { GridColumnsMenu } from '@/components/data-grid/columns-menu'
import { DataGrid } from '@/components/data-grid/data-grid'
import { useDataGrid, type GridColumn } from '@/components/data-grid/grid'
import { CommandLine } from '@/components/command-line'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useAsk } from '@/lib/ask'
import { outputJSON, type CommandState } from '@/lib/commands'
import { useWorktreeFilter, useWorktrees, useWorktreesView, type WorktreeRow, type WorktreesView } from '@/lib/housekeeping'
import { useKept } from '@/lib/kept'
import { useRuns } from '@/lib/live'
import { sameFolder } from '@/lib/projects'
import { ago, useNow } from '@/lib/time'
import { cn, shellWord } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { terminalFor } from '@/workbench/terminal-for'
import { Bar, Choices, Copy, Foot, Say } from './library-parts'
import { usePickedWorktree, useProjectHere } from './use-project'
import { WorktreeState } from './worktree-parts'
import { worktreeName } from './worktree-name'

const NONE: string[] = []

export default function WorktreesPanel() {
  const { project, own } = useProjectHere()
  // On a project's own page, its worktrees alone.
  const only = own ? project?.root : undefined
  const { view, failure } = useWorktreesView()
  const [version, setVersion] = useState(0)
  const { live, again } = useWorktrees(version)
  const runs = useRuns()
  const filter = useWorktreeFilter()
  const [ticked, setTicked] = useKept<string[]>('worktrees:ticked', NONE)
  const [picked, setPicked] = usePickedWorktree()
  const [reading, setReading] = useState(false)
  const ask = useAsk()
  const commands = useCommands()
  const now = useNow(10_000)

  const all = live.value?.rows
  const rows = useMemo(() => (all ?? []).filter((row) => !only || sameFolder(row.repo, only)), [all, only])
  const repo = only ? '' : filter.repo
  const goals = useMemo(() => new Map((runs.value?.runs ?? []).map((run) => [run.key, run.goal])), [runs.value])
  const inRepo = useMemo(() => (view ? view.filterRows(rows, { repo }) : []), [view, rows, repo])
  const shown = useMemo(() => (view ? view.filterRows(rows, { repo, status: filter.show === 'disk' ? 'disk' : 'all' }) : []), [view, rows, repo, filter.show])
  // What can go by forge's rules, and what of it stays ticked: a row that is not shown is not removed.
  const can = useMemo(() => (view ? shown.filter((row) => view.removable(row)).map((row) => row.path) : NONE), [view, shown])
  const chosen = useMemo(() => ticked.filter((path) => can.includes(path)), [can, ticked])
  const toggle = useCallback((path: string) => setTicked((list) => (list.includes(path) ? list.filter((p) => p !== path) : [...list, path])), [setTicked])
  const columns = useMemo(
    () =>
      view
        ? worktreeColumns(view, {
            goals,
            ticked: chosen,
            toggle,
            now,
            steps: shown.some((row) => row.status === 'dirty' || (row.commands.length > 0 && !view.removable(row))),
            onStatus: (row) => void terminalFor(commands, { command: ['git', '-C', row.path, 'status'], title: `git status · ${worktreeName(row)}` }),
          })
        : [],
    [view, goals, chosen, toggle, now, commands, shown],
  )
  const table = useDataGrid({ id: 'worktrees', columns, data: shown, getRowId: (row) => row.path })

  if (!view || !live.value) {
    if (failure) return <Say alert>Could not load forge-ui's worktree rules: {failure}</Say>
    if (live.error) return <Say alert>Could not read the worktrees: {live.error}</Say>
    return <Say busy>Reading the worktrees.</Say>
  }

  const answer = live.value
  const repos = [...new Set([...(answer.repos ?? []), ...rows.map((row) => row.repo).filter((repo): repo is string => !!repo)])].sort()
  const onDisk = inRepo.filter((row) => row.status !== 'removed').length
  const sums = view.totals(shown)
  const picks = shown.filter((row) => chosen.includes(row.path))
  const bytes = picks.reduce((n, row) => n + (row.size ?? 0), 0)
  const finished = picks.filter((row) => row.status === 'finished' && row.branch)
  const merged = finished.filter((row) => row.merged)
  const line = ['forge', 'worktrees', 'rm', ...chosen.map(shellWord), '--dry-run'].join(' ')
  const readAgain = async () => {
    setReading(true)
    try {
      await again()
    } finally {
      setReading(false)
    }
  }

  const remove = () =>
    ask({
      title: view.confirmQuestion(chosen.length),
      text: 'Each worktree goes as git removes one, without --force: git refuses one with changes it would lose.',
      action: 'Remove',
      destructive: true,
      dryRun: true,
      request: { kind: 'worktrees.rm', paths: chosen },
      choice: merged.length
        ? {
            label: merged.length === 1 ? 'Also delete its merged branch' : `Also delete the ${merged.length} merged branches`,
            hint: 'git branch -d, which refuses a branch that is not merged',
            apply: (request, on) => ({ ...request, branches: on }),
          }
        : undefined,
      summary: (state) => <RemovalSummary state={state} view={view} />,
      onDone: () => {
        setTicked(NONE)
        setVersion((n) => n + 1)
      },
    })

  return (
    <div data-slot="worktrees" className="flex h-full min-h-0 flex-col">
      <Bar>
        <Choices
          label="Show"
          value={filter.show}
          onChange={filter.setShow}
          options={[
            { value: 'disk', label: 'On disk', count: onDisk },
            { value: 'all', label: 'All', count: inRepo.length },
          ]}
        />
        {!only && (
          <label className="flex min-w-0 items-center gap-1.5">
            <span className="label-small text-muted-foreground">Repository</span>
            <NativeSelect size="sm" value={filter.repo} onChange={(e) => filter.setRepo(e.target.value)} className="min-w-0">
              <NativeSelectOption value="">all {repos.length}</NativeSelectOption>
              {repos.map((repo) => (
                <NativeSelectOption key={repo} value={repo}>
                  {view.repoName(repo)}
                </NativeSelectOption>
              ))}
              {filter.repo && !repos.includes(filter.repo) && <NativeSelectOption value={filter.repo}>{view.repoName(filter.repo)}</NativeSelectOption>}
            </NativeSelect>
          </label>
        )}
        {can.length > 0 && (
          <Button size="sm" variant="outline" disabled={chosen.length === can.length} onClick={() => setTicked(can)}>
            Tick all that can go
            <span className="font-mono text-[11px] text-muted-foreground">{can.length}</span>
          </Button>
        )}
        <span className="flex-1" />
        {answer.computed !== undefined && <span className="mono-meta text-muted-foreground">read {ago(now - answer.computed * 1000)}</span>}
        <GridColumnsMenu table={table} id="worktrees" />
        <Tip label="Read git and the run dirs again now">
          <Button variant="ghost" size="icon-sm" aria-label="Read the worktrees again" disabled={reading} onClick={() => void readAgain()}>
            <Icon name="refresh" size={14} />
          </Button>
        </Tip>
      </Bar>
      {[...(answer.notes ?? []), ...(answer.truncated ? ['only the first rows are listed'] : [])].map((note) => (
        <p key={note} className="m-0 border-b border-rule px-3 py-1.5 mono-meta text-warn-ink">
          {note}
        </p>
      ))}
      <div className="min-h-0 flex-1">
        <DataGrid
          table={table}
          label="Worktrees"
          selected={picked}
          onSelect={setPicked}
          onTick={(row) => view.removable(row) && toggle(row.path)}
          rowHeight={50}
          empty={
            filter.show === 'disk' && inRepo.length > 0 ? (
              <Empty>
                <EmptyIcon name="branch" />
                <EmptyTitle>No worktree is on disk</EmptyTitle>
                <EmptyDescription>Each task works in a copy of the repository of its own, and forge takes it away once its work is merged.</EmptyDescription>
                <Button variant="outline" size="sm" onClick={() => filter.setShow('all')}>
                  Show all {inRepo.length} there were
                </Button>
              </Empty>
            ) : (
              <Say>{filter.show === 'disk' ? 'No worktree of forge is on disk here.' : 'forge knows no worktree here.'}</Say>
            )
          }
        />
      </div>
      {chosen.length > 0 ? (
        <div className="flex flex-none flex-wrap items-center gap-x-3 gap-y-2 border-t border-rule bg-panel-head px-3 py-2.5">
          <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-1">
            <span className="font-semibold text-ink-strong" role="status">
              {chosen.length} selected · {view.humanBytes(bytes)}
              {finished.length > 0 && ` · ${branchWords(merged.length, finished.length)}`}
            </span>
            <CommandLine command={line} />
          </div>
          <Button onClick={remove}>Remove</Button>
          <Button variant="outline" onClick={() => setTicked(NONE)}>
            Clear
          </Button>
        </div>
      ) : (
        <Foot>
          <span role="status">
            {sums.onDisk} on disk, {view.humanBytes(sums.bytes)}
            {sums.pending > 0 && `, measuring ${sums.pending}`}
          </span>
          <span className="flex-1" />
          <span>{can.length ? 'Tick the failed and finished ones to remove them. Never with --force.' : 'None of these can go yet.'}</span>
        </Foot>
      )}
    </div>
  )
}

function branchWords(merged: number, of: number): string {
  if (of === 1) return merged ? 'its branch is merged' : 'its branch is not merged'
  if (merged === of) return of === 2 ? 'both branches are merged' : `all ${of} branches are merged`
  return `${merged} of ${of} branches are merged`
}

// RemovalSummary is what `forge worktrees rm --json` reported, in forge-ui's words.
function RemovalSummary({ state, view }: { state: CommandState; view: WorktreesView }) {
  const answer = outputJSON(state)[0] as { dry_run?: boolean } | undefined
  if (!answer) return null
  if (answer.dry_run) return <span>{view.summaryText(answer)}</span>
  const lines = view.resultLines(answer)
  if (!lines.length) return <span className="text-muted-foreground">Nothing was removed.</span>
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {lines.map((line) => (
        <li key={line.path} className={cn('flex flex-col', line.status === 'removed' ? 'text-ink' : 'text-warn-ink')}>
          <span className="font-mono text-[12px] wrap-anywhere">{line.path}</span>
          <span className="mono-meta">{line.reason ? `${line.status} (${line.reason})` : line.status}</span>
        </li>
      ))}
    </ul>
  )
}

interface Cells {
  goals: Map<string, string | null>
  ticked: string[]
  toggle: (path: string) => void
  now: number
  steps: boolean // some row has a next step to offer
  onStatus: (row: WorktreeRow) => void
}

function worktreeColumns(view: WorktreesView, cells: Cells): GridColumn<WorktreeRow>[] {
  return [
    {
      id: 'worktree',
      header: 'Worktree',
      accessorFn: worktreeName,
      size: 280,
      minSize: 180,
      meta: { grow: true },
      enableHiding: false,
      cell: ({ row: { original: w } }) => (
        <span className="flex min-w-0 items-start gap-2" title={w.path}>
          {view.removable(w) ? (
            <input
              type="checkbox"
              aria-label={`Select ${w.path}`}
              checked={cells.ticked.includes(w.path)}
              onChange={() => cells.toggle(w.path)}
              onClick={(e) => e.stopPropagation()}
              className="mt-1 accent-[var(--fd-route)]"
            />
          ) : (
            <span className="w-[13px] flex-none" />
          )}
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-body font-semibold text-ink-strong">{worktreeName(w)}</span>
            <span className="truncate mono-meta text-muted-foreground">{w.branch ?? view.shortPath(w.path)}</span>
          </span>
        </span>
      ),
    },
    {
      id: 'run',
      header: 'Run',
      accessorFn: (row) => (row.run && cells.goals.get(row.run)) || row.run_id || '',
      size: 210,
      meta: { drop: 2 },
      cell: ({ row: { original: w } }) => {
        const goal = (w.run && cells.goals.get(w.run)) || w.run_id
        return (
          <span className="block truncate text-[13px] text-ink-2" title={goal ?? undefined}>
            {goal ?? <span className="text-muted-foreground">None of forge's</span>}
          </span>
        )
      },
    },
    {
      id: 'status',
      header: 'State',
      accessorFn: (row) => view.STATUSES.indexOf(row.status),
      size: 164,
      sortFn: 'basic',
      cell: ({ row: { original: w } }) => {
        const why = view.blockReason(w)
        const tip = [w.note, why && why !== view.label(w.status) ? `cannot be removed: ${why}` : null].filter(Boolean).join('\n')
        return (
          <span className="flex" title={tip || undefined}>
            <WorktreeState view={view} row={w} />
          </span>
        )
      },
    },
    {
      id: 'commit',
      header: 'Commit',
      accessorFn: (row) => row.commit?.time ?? row.created ?? -1,
      size: 96,
      sortFn: 'basic',
      meta: { align: 'end', drop: 3, title: 'How long ago its last commit was made' },
      cell: ({ row: { original: w } }) => {
        const at = w.commit?.time ?? w.created
        return (
          <span className="block mono-meta text-muted-foreground" title={w.commit ? `${w.commit.sha.slice(0, 12)} ${w.commit.subject ?? ''}` : at ? 'created' : undefined}>
            {at ? ago(cells.now - at * 1000) : w.head ? w.head.slice(0, 7) : '—'}
          </span>
        )
      },
    },
    {
      id: 'size',
      header: 'Size',
      accessorFn: (row) => row.size ?? -1,
      size: 84,
      sortFn: 'basic',
      meta: { align: 'end' },
      cell: ({ row: { original: w } }) => {
        const there = w.status !== 'removed' && w.status !== 'missing'
        return <span className="block mono-meta text-ink-2">{typeof w.size === 'number' ? view.humanBytes(w.size) : there ? 'measuring' : '—'}</span>
      },
    },
    ...(cells.steps ? [stepColumn(view, cells)] : []),
  ]
}

// stepColumn is what forge offers to do about a worktree that cannot just go.
function stepColumn(view: WorktreesView, cells: Cells): GridColumn<WorktreeRow> {
  return {
    id: 'step',
    header: '',
    size: 118,
    enableSorting: false,
    meta: { align: 'end', drop: 4, title: 'What to do' },
    cell: ({ row: { original: w } }) => {
      if (w.status === 'dirty')
        return (
          <Button
            variant="ghost"
            size="sm"
            onClick={(e) => {
              e.stopPropagation()
              cells.onStatus(w)
            }}
          >
            Show status
          </Button>
        )
      const first = w.commands[0]
      if (!first || view.removable(w)) return null
      return <Copy command={first.command} title={first.label}>{w.status === 'missing' ? 'Copy prune' : 'Copy command'}</Copy>
    },
  }
}
