// Runs, the first tab of a project's page (Z14): how its runs ended over the last weeks beside the project's
// numbers, then the runs themselves, the ones at work first, and below them what the extensions say of the
// project. A press on a day keeps that day's runs in the table.
import { useCallback, useMemo } from 'react'
import { GridColumnsMenu } from '@/components/data-grid/columns-menu'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { aboutProject, aboutRun } from '@/lib/extension-pieces'
import type { RunSummary } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { useRuns } from '@/lib/live'
import type { ProjectRow } from '@/lib/projects'
import { endedOn } from '@/lib/results'
import { dayText } from '@/lib/runfilter'
import { hasWords } from '@/lib/runview'
import { useNow } from '@/lib/time'
import { useCommands } from '@/workbench/context'
import { NoProject } from '@/workbench/PickInPlace'
import { PieceSections } from '@/workbench/PieceSections'
import { runEntries } from '@/workbench/row-entries'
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
  if (!runs.value) return <p className="m-0 px-3 py-3 text-body text-muted-foreground" aria-busy={runs.loading}>Reading forge's runs.</p>
  return <ProjectRuns key={project.id} project={project} />
}

function ProjectRuns({ project }: { project: ProjectRow }) {
  const { runs, shown: picked, pick } = useRunsHere(project)
  const commands = useCommands()
  const now = useNow(60_000)
  const [day, setDay] = useKept<string | null>(`project:${project.id}:day`, null)
  const [text, setText] = useKept(`project:${project.id}:words`, '')
  const shown = useMemo(() => runs.filter((run) => hasWords(run, text) && (!day || endedOn(run, day))), [runs, text, day])
  const table = useRunTable(shown, 'repo', GRID)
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

  return (
    <div data-slot="project-runs" className="@container/runs flex h-full min-h-0 flex-col">
      {runs.length === 0 ? (
        <Empty className="min-h-0 flex-1">
          <EmptyIcon name="pulse" />
          <EmptyTitle>No run in {project.name} yet</EmptyTitle>
          <EmptyDescription>New run here starts one in this project.</EmptyDescription>
        </Empty>
      ) : (
        <>
          <div className="grid flex-none grid-cols-1 border-b border-rule @[720px]/runs:grid-cols-[minmax(0,1fr)_300px]">
            <RunActivity runs={runs} now={now} height={56} day={day} onDay={(key) => setDay(key === day ? null : key)} />
            <ProjectFacts project={project} runs={runs} now={now} className="border-t border-rule @[720px]/runs:border-t-0 @[720px]/runs:border-l" />
          </div>
          <div className="flex min-h-9 flex-none flex-wrap items-center gap-2 border-b border-rule px-2.5 py-1.5">
            <Input
              size="sm"
              type="search"
              aria-label="Find a run"
              placeholder="Find by goal or branch"
              value={text}
              onChange={(event) => setText(event.target.value)}
              className="min-w-[120px] flex-[0_1_240px]"
            />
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
        </>
      )}
      {row.menu}
      <PieceSections slot="project.sections" context={aboutProject(project.root)} className="max-h-[42%] flex-none overflow-auto" />
    </div>
  )
}

function runCount(shown: RunSummary[], all: RunSummary[]): string {
  const n = `${all.length} ${all.length === 1 ? 'run' : 'runs'}`
  return shown.length === all.length ? n : `${shown.length} of ${n}`
}
