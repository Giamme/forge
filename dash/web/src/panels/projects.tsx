// All projects (H1, board 14 left): the repositories forge's runs worked in and the folders that were opened, the ones at
// work first and then the newest. Each says what it does now, how its last runs ended, its open findings and how much
// forge learned there. Its name, Enter or a double click opens its page.
import { useMemo, useRef } from 'react'
import { GridColumnsMenu } from '@/components/data-grid/columns-menu'
import { DataGrid } from '@/components/data-grid/data-grid'
import { useDataGrid, type GridColumn } from '@/components/data-grid/grid'
import { Lamp } from '@/components/forge/lamp'
import { Strip } from '@/components/forge/strip'
import { Icon } from '@/components/icons'
import { AgainKey } from '@/components/again-key'
import { FolderDrop } from '@/components/folder-drop'
import { Reading, Say } from '@/components/say'
import { SearchField } from '@/components/search-field'
import { Button } from '@/components/ui/button'
import { aboutProject } from '@/lib/extension-pieces'
import type { RunSummary } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { useForgeData, useRuns } from '@/lib/live'
import { onlyOpened } from '@/lib/opened-folders'
import { useDraft } from '@/lib/plans'
import { runsIn, useProjectNow, useProjects, workFirst, type ProjectNow, type ProjectRow } from '@/lib/projects'
import { countWords, ENDINGS, endingOf, ENDING_LAMP } from '@/lib/results'
import { shortPath } from '@/lib/short-path'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { AreaEmpty } from '@/workbench/AreaEmpty'
import { useCommands } from '@/workbench/context'
import { BELOW_PIECES } from '@/workbench/mark-room'
import { openDropped, takeOff } from '@/workbench/open-folder'
import { projectHref } from '@/workbench/pages'
import { RowPieces } from '@/workbench/Pieces'
import { projectEntries } from '@/workbench/row-entries'
import { useRowSlot } from '@/workbench/use-pieces'
import { useRowMenu } from '@/workbench/use-row-menu'
import { AddressLink } from './home-parts'

const LAST = 12 // how many of a project's last runs show how they ended

interface Row extends ProjectRow {
  recent: RunSummary[] // its last runs that ended, the oldest first
  now: ProjectNow
}

export default function ProjectsPanel() {
  const commands = useCommands()
  const data = useForgeData()
  return (
    <FolderDrop says="Drop a folder to open it as a project" onFolders={(paths) => void openDropped(commands, data, paths)} className="h-full">
      <ProjectsList />
    </FolderDrop>
  )
}

function ProjectsList() {
  const [list, again] = useProjects()
  const runs = useRuns().value?.runs
  const commands = useCommands()
  const data = useForgeData()
  const [, change] = useDraft()
  const [text, setText] = useKept('projects:words', '')
  const [picked, pick] = useKept<string | null>('projects:row', null)
  const nowOf = useProjectNow()
  const projects = list.value?.projects
  const rows = useMemo(() => {
    const words = text.trim().toLowerCase()
    return [...(projects ?? [])]
      .filter((p) => !words || `${p.name} ${p.root}`.toLowerCase().includes(words))
      .sort(workFirst)
      .map((p): Row => ({ ...p, recent: runsIn(runs ?? [], p.root).filter(endingOf).slice(0, LAST).reverse(), now: nowOf(p) }))
  }, [projects, runs, text, nowOf])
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
      const off = onlyOpened(project) ? () => void takeOff(commands, data, project) : undefined
      return { context: aboutProject(project.root), own: projectEntries(project, () => open(id), startHere, off) }
    },
    picked,
  )

  if (!projects) return <Reading what="the projects" error={list.error} />
  if (!projects.length) return <AreaEmpty area="projects" className="h-full" />
  return (
    <div data-slot="projects" className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2 border-b border-rule px-2.5 py-1.5">
        <SearchField label="Find a project" placeholder="Find by name or folder" value={text} onValue={setText} />
        <span className="flex-1" />
        <span aria-live="polite" className="mono-meta text-muted-foreground">
          {rows.length < projects.length ? `${rows.length} of ` : ''}
          {projects.length} {projects.length === 1 ? 'project' : 'projects'}
        </span>
        <Button size="sm" variant="ghost" onClick={() => commands.setOpeningFolder(true)}>
          <Icon name="folder" size={14} />
          Open a folder
        </Button>
        <GridColumnsMenu table={table} id="projects" />
        <AgainKey label="Read the projects again" onAgain={again} />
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

const NAME = 150 // px of the cell for enough of the project's name

function NameCell({ project }: { project: Row }) {
  const cell = useRef<HTMLDivElement>(null)
  const placed = useRowSlot('project.row', aboutProject(project.root), cell)
  return (
    <div ref={cell} className="group/cell @container relative grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center">
      <AddressLink href={projectHref(project.id)} className="max-w-full justify-self-start truncate text-[14px] font-semibold text-ink-strong">
        {project.name}
      </AddressLink>
      <RowPieces placed={placed} beside={NAME} className="ml-2" />
      <div className={cn('truncate mono-code text-muted-foreground', BELOW_PIECES)} title={project.root}>
        {shortPath(project.root)}
      </div>
    </div>
  )
}

function NowCell({ now: { lamp, word, alert } }: { now: ProjectNow }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Lamp state={lamp} decorative />
      <span className={cn('truncate text-[13px]', alert ? 'text-alert-ink' : lamp === 'off' ? 'text-muted-foreground' : 'text-ink')}>{word}</span>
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

const number = (n: number | null | undefined) => (n ? <span className="text-[13px] tabular-nums text-ink">{n}</span> : <span className="mono-meta text-muted-foreground">0</span>)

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
    accessorFn: ({ exists, live, now }) => (!exists ? 0 : now.waits > 0 ? 3 : live > 0 ? 2 : 1),
    size: 132,
    sortFn: 'basic',
    cell: ({ row }) => <NowCell now={row.original.now} />,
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
        ) : p.open_findings === null ? (
          <span className="text-muted-foreground" title="forge still counts them">
            …
          </span>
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
