// Worktrees (H5, #344, board 18 left): every worktree forge's runs made, in any repository, with its
// state and size, as forge-ui's Worktrees screen reads them (/api/worktrees). forge's own rules say what
// can go (worktreesview.js removable): a failed or finished task's worktree, or a folder left where one
// was. Only those can be ticked. Removing runs `forge worktrees rm PATH…` through the confirm dialog: its
// dry run first, then the removal, never with --force; deleting the merged branches too is the dialog's
// choice.
import { useCallback, useMemo, useState } from 'react'
import { DataGrid } from '@/components/data-grid/data-grid'
import { useDataGrid, type GridColumn } from '@/components/data-grid/grid'
import { CommandLine } from '@/components/command-line'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { toast } from '@/components/ui/toast'
import { useAsk } from '@/lib/ask'
import { outputJSON, type CommandState } from '@/lib/commands'
import { useWorktreeFilter, useWorktrees, useWorktreesView, type WorktreeRow, type WorktreesView } from '@/lib/housekeeping'
import { useRuns } from '@/lib/live'
import { openTerminal, showTerminal } from '@/lib/terminals'
import { ago, span, useNow } from '@/lib/time'
import { cn, shellWord } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { Bar, Choices, Copy, Foot, Say } from './library-parts'

// worktreesview.js LAMP, in the app's lamps.
const LAMP: Record<string, LampState> = {
  in_use: 'amber',
  dirty: 'hollow-amber',
  locked: 'hollow-amber',
  needed: 'hollow-green',
  failed: 'red',
  finished: 'green',
  missing: 'off',
  foreign: 'off',
  unknown: 'off',
  removed: 'off',
}

export default function WorktreesPanel() {
  const { view, failure } = useWorktreesView()
  const [version, setVersion] = useState(0)
  const { live, again } = useWorktrees(version)
  const runs = useRuns()
  const filter = useWorktreeFilter()
  const [ticked, setTicked] = useState<string[]>([])
  const [picked, setPicked] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const ask = useAsk()
  const commands = useCommands()
  const now = useNow(10_000)

  const rows = useMemo(() => live.value?.rows ?? [], [live.value])
  const goals = useMemo(() => new Map((runs.value?.runs ?? []).map((run) => [run.key, run.goal])), [runs.value])
  const inRepo = useMemo(() => (view ? view.filterRows(rows, { repo: filter.repo }) : []), [view, rows, filter.repo])
  const shown = useMemo(
    () => (view ? view.filterRows(rows, { repo: filter.repo, status: filter.show === 'disk' ? 'disk' : 'all' }) : []),
    [view, rows, filter.repo, filter.show],
  )
  // What stays ticked: rows still shown that forge's rules let go.
  const chosen = useMemo(() => {
    const can = new Set(view ? shown.filter((row) => view.removable(row)).map((row) => row.path) : [])
    return ticked.filter((path) => can.has(path))
  }, [view, shown, ticked])
  const toggle = useCallback(
    (path: string, on: boolean) => setTicked((list) => (on ? [...list.filter((p) => p !== path), path] : list.filter((p) => p !== path))),
    [],
  )
  const columns = useMemo(
    () =>
      view
        ? worktreeColumns(view, {
            goals,
            ticked: chosen,
            toggle,
            nowS: now / 1000,
            onStatus: (row) => void showStatus(row, commands.openPanel),
          })
        : [],
    [view, goals, chosen, toggle, now, commands],
  )
  const table = useDataGrid({ id: 'worktrees', columns, data: shown, getRowId: (row) => row.path })

  if (!view || !live.value) {
    if (failure) return <Say alert>Could not load forge-ui's worktree rules: {failure}</Say>
    if (live.error) return <Say alert>Could not read the worktrees: {live.error}</Say>
    return <Say busy>Reading the worktrees…</Say>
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
        setTicked([])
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
        <span className="flex-1" />
        {answer.computed !== undefined && <span className="mono-meta text-muted-foreground">read {ago(now - answer.computed * 1000)}</span>}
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
          empty={
            filter.show === 'disk' && inRepo.length > 0 ? (
              <Say>
                None is on disk now.{' '}
                <Button variant="link" size="sm" className="underline" onClick={() => filter.setShow('all')}>
                  Show all {inRepo.length}
                </Button>
              </Say>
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
          <Button variant="outline" onClick={() => setTicked([])}>
            Clear
          </Button>
        </div>
      ) : (
        <Foot>
          <span role="status">
            {sums.onDisk} on disk · {view.humanBytes(sums.bytes)}
            {sums.pending > 0 && ` · measuring ${sums.pending}`}
          </span>
          <span>{shown.some((row) => view.removable(row)) ? 'tick the failed and finished ones to remove them' : 'nothing here can be removed'}</span>
          <span className="flex-1" />
          <span>never uses --force</span>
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

// showStatus opens a terminal that runs `git status` in a worktree with uncommitted changes.
async function showStatus(row: WorktreeRow, openPanel: (id: 'terminals') => void) {
  try {
    const info = await openTerminal({ command: ['git', '-C', row.path, 'status'], title: `git status · ${row.path.split('/').pop()}` })
    openPanel('terminals')
    showTerminal(info.id)
  } catch (error) {
    toast.add({ title: 'Could not open a terminal', description: error instanceof Error ? error.message : String(error), data: { lamp: 'red' } })
  }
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
          <span className="font-mono text-[12px] break-all">{line.path}</span>
          <span className="mono-meta">{line.reason ? `${line.status} (${line.reason})` : line.status}</span>
        </li>
      ))}
    </ul>
  )
}

interface Cells {
  goals: Map<string, string | null>
  ticked: string[]
  toggle: (path: string, on: boolean) => void
  nowS: number
  onStatus: (row: WorktreeRow) => void
}

function worktreeColumns(view: WorktreesView, cells: Cells): GridColumn<WorktreeRow>[] {
  return [
    {
      id: 'worktree',
      header: 'Worktree',
      accessorFn: (row) => view.shortPath(row.path),
      size: 300,
      minSize: 180,
      meta: { grow: true },
      enableHiding: false,
      cell: ({ row }) => {
        const w = row.original
        const can = view.removable(w)
        return (
          <span className="flex min-w-0 items-start gap-2" title={w.path}>
            {can ? (
              <input
                type="checkbox"
                aria-label={`Select ${w.path}`}
                checked={cells.ticked.includes(w.path)}
                onChange={(e) => cells.toggle(w.path, e.target.checked)}
                onClick={(e) => e.stopPropagation()}
                className="mt-0.5 accent-[var(--fd-route)]"
              />
            ) : (
              <span className="w-[13px] flex-none" />
            )}
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-mono text-[12px] text-ink-strong">{view.shortPath(w.path)}</span>
              {w.branch && (
                <span className="truncate mono-meta text-muted-foreground">
                  {w.branch}
                  {w.merged ? ' · merged' : ''}
                </span>
              )}
            </span>
          </span>
        )
      },
    },
    {
      id: 'run',
      header: 'Run · task',
      accessorFn: (row) => `${(row.run && cells.goals.get(row.run)) || row.run_id || ''} ${row.task ?? ''}`,
      size: 240,
      cell: ({ row }) => {
        const w = row.original
        const goal = (w.run && cells.goals.get(w.run)) || w.run_id
        const part = w.task ?? (w.kind && w.kind !== 'task' ? w.kind : null)
        return (
          <span className="truncate text-ink" title={w.run_id ?? undefined}>
            {goal ?? <span className="text-muted-foreground">none</span>}
            {part && <span className="text-muted-foreground"> · {part}</span>}
          </span>
        )
      },
    },
    {
      id: 'status',
      header: 'Status',
      accessorFn: (row) => view.STATUSES.indexOf(row.status),
      size: 190,
      cell: ({ row }) => {
        const w = row.original
        const why = view.blockReason(w)
        const tip = [w.note, why && why !== view.label(w.status) ? `cannot be removed: ${why}` : null].filter(Boolean).join('\n')
        return (
          <span className="flex min-w-0 items-center gap-1.5" title={tip || undefined}>
            <Lamp state={LAMP[w.status] ?? 'off'} decorative pulse={w.status === 'in_use'} />
            <span className="truncate text-ink">{view.label(w.status)}</span>
            {w.derived && <span className="mono-meta text-muted-foreground">derived</span>}
          </span>
        )
      },
    },
    {
      id: 'commit',
      header: 'Commit',
      accessorFn: (row) => row.commit?.time ?? row.created ?? -1,
      size: 80,
      meta: { align: 'end', title: 'How long ago its last commit was made' },
      cell: ({ row }) => {
        const w = row.original
        const at = w.commit?.time ?? w.created
        if (!at) return <span className="mono-meta text-muted-foreground">{w.head ? w.head.slice(0, 7) : '—'}</span>
        return (
          <span className="mono-meta text-ink-2" title={w.commit ? `${w.commit.sha.slice(0, 12)} ${w.commit.subject ?? ''}` : 'created'}>
            {span(cells.nowS - at)}
          </span>
        )
      },
    },
    {
      id: 'size',
      header: 'Size',
      accessorFn: (row) => row.size ?? -1,
      size: 84,
      meta: { align: 'end' },
      cell: ({ row }) => {
        const w = row.original
        const there = w.status !== 'removed' && w.status !== 'missing'
        if (typeof w.size === 'number') return <span className="mono-meta text-ink">{view.humanBytes(w.size)}</span>
        return <span className="mono-meta text-muted-foreground">{there ? 'measuring' : '—'}</span>
      },
    },
    {
      id: 'step',
      header: '',
      size: 120,
      enableSorting: false,
      meta: { align: 'end', title: 'What to do' },
      cell: ({ row }) => {
        const w = row.original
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
    },
  ]
}
