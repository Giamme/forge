// Runs, the first tab of a project's page (Z14): how its runs ended over the last weeks beside the project's
// numbers, then the runs themselves, the ones at work first, and below them what the extensions say of the
// project. A press on a day keeps that day's runs in the table.
import { useCallback, useMemo, type CSSProperties } from 'react'
import { GridColumnsMenu } from '@/components/data-grid/columns-menu'
import { Icon } from '@/components/icons'
import { Reading } from '@/components/say'
import { SearchField } from '@/components/search-field'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { aboutProject, aboutRun } from '@/lib/extension-pieces'
import type { RunSummary } from '@/lib/forge'
import { useLookAgain } from '@/lib/fresh'
import { useKept } from '@/lib/kept'
import { useForgeData, useRuns } from '@/lib/live'
import { onlyOpened } from '@/lib/opened-folders'
import { PROJECTS, type ProjectRow } from '@/lib/projects'
import { endedOn } from '@/lib/results'
import { dayText } from '@/lib/runfilter'
import { hasWords } from '@/lib/runview'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { takeOff } from '@/workbench/open-folder'
import { NoProject } from '@/workbench/PickInPlace'
import { PieceSections } from '@/workbench/PieceSections'
import { useReadyForRuns, useRunHere } from '@/workbench/ready-for-runs'
import { runEntries } from '@/workbench/row-entries'
import { useSections } from '@/workbench/use-pieces'
import { useRowMenu } from '@/workbench/use-row-menu'
import { ProjectFacts } from './project-facts'
import { RunActivity } from './run-activity'
import { useRunTable } from './run-columns'
import { RunTable } from './run-table'
import { useProjectHere, useRunsHere } from './use-project'

const GRID = 'project-runs' // the settings key of the table's columns

export default function ProjectRunsPanel() {
  const { project, loading } = useProjectHere()
  const runs = useRuns()
  if (!project) return <NoProject busy={loading} />
  if (!runs.value) return <Reading what="the runs" error={runs.error} />
  return <ProjectRuns key={project.id} project={project} />
}

// listRoom is how high the list of so many runs is, in pixels: its head, a row with its line for each, and some air below.
const listRoom = (runs: number) => 33 + 35 * runs + 20

function ProjectRuns({ project }: { project: ProjectRow }) {
  const { runs, shown: picked, pick } = useRunsHere(project)
  const commands = useCommands()
  const data = useForgeData()
  const makeReady = useReadyForRuns()
  const runHere = useRunHere(commands)
  const now = useNow(60_000)
  const [day, setDay] = useKept<string | null>(`project:${project.id}:day`, null)
  const [text, setText] = useKept(`project:${project.id}:words`, '')
  const shown = useMemo(() => runs.filter((run) => hasWords(run, text) && (!day || endedOn(run, day))), [runs, text, day])
  const table = useRunTable(shown, 'repo', GRID)
  const about = aboutProject(project.root)
  const sections = useSections('project.sections', about).length > 0
  const open = useCallback((key: string) => commands.openRun(key), [commands])
  const row = useRowMenu(
    'runs.row',
    (key) => {
      const run = runs.find((r) => r.key === key)
      return run ? { context: aboutRun(run), own: runEntries(commands, run) } : null
    },
    picked,
  )
  const clear = () => {
    setDay(null)
    setText('')
  }
  const plain = project.exists && project.git === false
  // Somebody may run git init in a terminal too, and nothing tells the app of it.
  useLookAgain((since) => plain && data.refresh(PROJECTS, since), project.root)

  return (
    <div data-slot="project-runs" className="@container/runs flex h-full min-h-0 flex-col">
      {runs.length > 0 && (
        <>
          <div className="grid flex-none grid-cols-1 border-b border-rule @[720px]/runs:grid-cols-[minmax(0,1fr)_300px]">
            <RunActivity runs={runs} now={now} height={56} day={day} onDay={(key) => setDay(key === day ? null : key)} />
            <ProjectFacts project={project} runs={runs} now={now} className="border-t border-rule @[720px]/runs:border-t-0 @[720px]/runs:border-l" />
          </div>
          <div className="flex min-h-9 flex-none flex-wrap items-center gap-2 border-b border-rule px-2.5 py-1.5">
            <SearchField label="Find a run" placeholder="Find by goal or branch" value={text} onValue={setText} />
            {day && (
              <Button size="sm" variant="outline" onClick={() => setDay(null)} aria-label={`Ended ${dayText(day)}: show every day`}>
                Ended {dayText(day)}
                <Icon name="close" size={12} />
              </Button>
            )}
            <span className="flex-1" />
            <span aria-live="polite" className="mono-meta text-muted-foreground">
              {runCount(shown, runs)}
            </span>
            <GridColumnsMenu table={table} id={GRID} />
          </div>
        </>
      )}
      {/* The sections get half of what is left, and what a short list of runs does not need. The list counts every run, not
          those that were found: nothing moves while somebody types. */}
      <div className="flex min-h-0 flex-1 flex-col" style={{ '--runs-room': `${listRoom(runs.length)}px` } as CSSProperties}>
        {runs.length === 0 ? (
          // Its key stays where it is while the sections come in below it, one by one.
          <Empty className={sections ? 'h-[min(58%,320px)] flex-none' : 'min-h-0 flex-1'}>
            <EmptyIcon name={project.exists ? 'pulse' : 'folder'} />
            <EmptyTitle>{project.exists ? `No run in ${project.name} yet` : `The folder of ${project.name} is gone`}</EmptyTitle>
            {!project.exists && <EmptyDescription>It was moved, renamed or deleted. Once it is back, a run can start here.</EmptyDescription>}
            {plain && <EmptyDescription>A run needs a git repository, and this folder is none yet.</EmptyDescription>}
            {(project.exists || onlyOpened(project)) && (
              <EmptyContent>
                {project.exists && (
                  // One key for both: whoever has just made it a repository has the next step under their hand.
                  <Button size="sm" onClick={() => (plain ? makeReady(project.root) : runHere(project))}>
                    {plain ? 'Make it a repository' : 'New run here'}
                  </Button>
                )}
                {onlyOpened(project) && (
                  <Button size="sm" variant="ghost" onClick={() => void takeOff(commands, data, project)}>
                    Take it off the list
                  </Button>
                )}
              </EmptyContent>
            )}
          </Empty>
        ) : (
          <div className="flex min-h-[140px] flex-1 flex-col">
            {shown.length === 0 ? (
              <Empty>
                <EmptyIcon name="filter" />
                <EmptyTitle>No run matches</EmptyTitle>
                <Button variant="outline" size="sm" onClick={clear}>
                  Show all {runs.length}
                </Button>
              </Empty>
            ) : (
              <RunTable table={table} runs={shown} group="none" label={`Runs in ${project.name}`} picked={picked} onPick={pick} onOpen={open} onContextMenu={row.onContextMenu} />
            )}
          </div>
        )}
        <PieceSections slot="project.sections" context={about} className={cn('overflow-auto', runs.length ? 'max-h-[max(50%,calc(100%-var(--runs-room)))] flex-none' : 'min-h-0 flex-1')} />
      </div>
      {row.menu}
    </div>
  )
}

function runCount(shown: RunSummary[], all: RunSummary[]): string {
  const n = `${all.length} ${all.length === 1 ? 'run' : 'runs'}`
  return shown.length === all.length ? n : `${shown.length} of ${n}`
}
