// All projects (H1, board 14 left): the repositories forge's runs worked in, the ones at work first and then
// the newest. Each says what it does now, how its last runs ended, its open findings and how much forge
// learned there. Its name, Enter or a double click opens its page.
import { useMemo, useRef } from 'react'
import { DataGrid } from '@/components/data-grid/data-grid'
import { useDataGrid, type GridColumn } from '@/components/data-grid/grid'
import { Lamp } from '@/components/forge/lamp'
import { Strip } from '@/components/forge/strip'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { aboutProject } from '@/lib/extension-pieces'
import { waitingOnYou, type RunSummary } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { useRuns } from '@/lib/live'
import { useDraft } from '@/lib/plans'
import { runsIn, useProjects, type ProjectRow } from '@/lib/projects'
import { countWords, ENDINGS, endingOf, ENDING_LAMP } from '@/lib/results'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { AreaEmpty } from '@/workbench/AreaEmpty'
import { useCommands } from '@/workbench/context'
import { projectHref } from '@/workbench/pages'
import { PieceMarks, RowKeys } from '@/workbench/Pieces'
import { projectEntries } from '@/workbench/row-entries'
import { useRowSlot } from '@/workbench/use-pieces'
import { useRowMenu } from '@/workbench/use-row-menu'
import { AddressLink } from './home-parts'
import { Say } from './library-parts'

const LAST = 12 // how many of a project's last runs show how they ended

interface Row extends ProjectRow {
  recent: RunSummary[] // its last runs that ended, the oldest first
  waits: number // what waits for you there
}

export default function ProjectsPanel() {
  const [list, again] = useProjects()
  const runs = useRuns().value?.runs
  const commands = useCommands()
  const [, change] = useDraft()
  const [text, setText] = useKept('projects:words', '')
  const [picked, pick] = useKept<string | null>('projects:row', null)
  const projects = list.value?.projects
  const rows = useMemo(() => {
    const words = text.trim().toLowerCase()
    return [...(projects ?? [])]
      .filter((p) => !words || `${p.name} ${p.root}`.toLowerCase().includes(words))
      .sort((a, b) => b.live - a.live || (b.last ?? 0) - (a.last ?? 0))
      .map((p): Row => {
        const mine = runsIn(runs ?? [], p.root)
        return { ...p, recent: mine.filter(endingOf).slice(0, LAST).reverse(), waits: mine.reduce((sum, run) => sum + waitingOnYou(run), 0) }
      })
  }, [projects, runs, text])
  const table = useDataGrid({ id: 'projects', columns: COLUMNS, data: rows, getRowId: (row) => row.id })
  const open = (id: string) => commands.openProject(id)
  const row = useRowMenu(
    'project.row',
    (id) => {
      const project = projects?.find((p) => p.id === id)
      if (!project) return null
      const startHere = () => {
        change({ repo: project.root })
        commands.go('#/new/describe')
      }
      return { context: aboutProject(project.root), own: projectEntries(project, () => open(id), startHere) }
    },
    picked,
  )

  if (!projects) {
    return (
      <Say busy={list.loading} alert={!!list.error}>
        {list.error ? `forge could not list the projects: ${list.error}.` : 'Reading the projects.'}
      </Say>
    )
  }
  if (!projects.length) return <AreaEmpty area="projects" className="h-full" />
  return (
    <div data-slot="projects" className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2 border-b border-rule px-2.5 py-1.5">
        <Input size="sm" type="search" aria-label="Find a project" placeholder="Find by name or folder" value={text} onChange={(event) => setText(event.target.value)} className="min-w-[120px] flex-[0_1_260px]" />
        <span className="flex-1" />
        <span aria-live="polite" className="mono-meta text-muted-foreground">
          {rows.length < projects.length ? `${rows.length} of ` : ''}
          {projects.length} {projects.length === 1 ? 'project' : 'projects'}
        </span>
        <Tip label="Read the projects again">
          <Button variant="ghost" size="icon-sm" aria-label="Read the projects again" onClick={again}>
            <Icon name="refresh" size={14} />
          </Button>
        </Tip>
      </div>
      <div className="min-h-0 flex-1">
        <DataGrid
          table={table}
          label="Projects"
          selected={picked}
          onSelect={pick}
          onActivate={(project) => open(project.id)}
          onContextMenu={row.onContextMenu}
          rowHeight={50}
          empty={<Say>No project has these words.</Say>}
        />
      </div>
      {row.menu}
    </div>
  )
}

function NameCell({ project }: { project: Row }) {
  const cell = useRef<HTMLDivElement>(null)
  const placed = useRowSlot('project.row', aboutProject(project.root), cell)
  return (
    <div ref={cell} className="relative min-w-0">
      <div className="flex min-w-0 items-center gap-2">
        <AddressLink href={projectHref(project.id)} className="min-w-0 truncate text-[14px] font-semibold text-ink-strong">
          {project.name}
        </AddressLink>
        <PieceMarks placed={placed} plain />
      </div>
      <div className="truncate mono-meta text-muted-foreground" title={project.root}>
        {project.root}
      </div>
      <RowKeys placed={placed} className="top-1 right-0" />
    </div>
  )
}

// NowCell is what a project does now, in words: a run at work, something that waits for you, or nothing.
function NowCell({ project: { exists, live, waits } }: { project: Row }) {
  const [state, word] = !exists
    ? (['hollow-red', 'Folder gone'] as const)
    : waits > 0
      ? (['hollow-amber', waits === 1 ? '1 needs you' : `${waits} need you`] as const)
      : live > 0
        ? (['amber', live === 1 ? '1 run at work' : `${live} runs at work`] as const)
        : (['off', 'Idle'] as const)
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Lamp state={state} decorative />
      <span className={cn('truncate text-[13px]', !exists || waits > 0 ? 'text-alert-ink' : live > 0 ? 'text-ink' : 'text-muted-foreground')}>{word}</span>
    </span>
  )
}

function LastCell({ at }: { at: number | null | undefined }) {
  const now = useNow(60_000)
  return <span className="block mono-meta text-muted-foreground">{at ? ago(now - at * 1000) : 'never'}</span>
}

// endedWords says how some runs ended: "of its last 12 runs, 10 finished, 2 failed".
function endedWords(runs: RunSummary[]): string {
  const counts = { finished: 0, stopped: 0, failed: 0 }
  for (const run of runs) counts[endingOf(run)!]++
  return `Its last ${runs.length === 1 ? 'run' : `${runs.length} runs`}: ${countWords(counts)}`
}

const number = (n: number | null | undefined) => (n ? <span className="font-mono text-[13px] text-ink">{n}</span> : <span className="mono-meta text-muted-foreground">0</span>)

const COLUMNS: GridColumn<Row>[] = [
  {
    id: 'name',
    header: 'Project',
    accessorFn: (row) => row.name.toLowerCase(),
    size: 280,
    minSize: 180,
    enableHiding: false,
    meta: { grow: true },
    cell: ({ row }) => <NameCell project={row.original} />,
  },
  {
    id: 'now',
    header: 'Now',
    accessorFn: (row) => (row.waits > 0 ? 3 : row.live > 0 ? 2 : row.exists ? 1 : 0),
    size: 132,
    sortFn: 'basic',
    cell: ({ row }) => <NowCell project={row.original} />,
  },
  {
    id: 'ended',
    header: 'Last runs',
    accessorFn: (row) => row.recent.filter((run) => endingOf(run) === ENDINGS[0]).length / Math.max(1, row.recent.length),
    size: 178,
    sortFn: 'basic',
    meta: { title: 'How its last runs ended, the newest last', drop: 3 },
    cell: ({ row: { original: p } }) =>
      p.recent.length > 0 && (
        <span className="flex py-[7px]" title={endedWords(p.recent)}>
          <Strip tasks={p.recent.map((run) => ENDING_LAMP[endingOf(run)!])} count={false} label={endedWords(p.recent)} />
        </span>
      ),
  },
  {
    id: 'runs',
    header: 'Runs',
    accessorFn: (row) => row.runs,
    size: 72,
    sortFn: 'basic',
    meta: { align: 'end', drop: 2 },
    cell: ({ row }) => <span className="block">{number(row.original.runs)}</span>,
  },
  {
    id: 'findings',
    header: 'Open findings',
    accessorFn: (row) => row.open_findings ?? 0,
    size: 118,
    sortFn: 'basic',
    meta: { align: 'end', drop: 1 },
    cell: ({ row: { original: p } }) => (
      <span className="block">
        {p.open_findings ? (
          <AddressLink href={projectHref(p.id, 'findings')} title="See them">
            {number(p.open_findings)}
          </AddressLink>
        ) : (
          number(0)
        )}
      </span>
    ),
  },
  {
    id: 'memory',
    header: 'Memory',
    accessorFn: (row) => row.memory_lines ?? 0,
    size: 84,
    sortFn: 'basic',
    meta: { align: 'end', title: 'Lines of memory: what forge learned there', drop: 4 },
    cell: ({ row }) => <span className="block">{number(row.original.memory_lines)}</span>,
  },
  {
    id: 'last',
    header: 'Last run',
    accessorFn: (row) => row.last ?? 0,
    size: 104,
    sortFn: 'basic',
    meta: { align: 'end' },
    cell: ({ row }) => <LastCell at={row.original.last} />,
  },
]
