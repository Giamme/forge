// Runs, the first tab of a project's page (Z14): the runs forge made in the picked project, the newest
// first. A click picks a run (or opens it where nothing on screen follows the pick), Enter opens it.
import { useCallback, useMemo } from 'react'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { aboutProject } from '@/lib/extension-pieces'
import { useRuns } from '@/lib/live'
import { runsIn, usePickedProject, useProjects } from '@/lib/projects'
import { useNow } from '@/lib/time'
import { useCommands, useSelection } from '@/workbench/context'
import { NoProject } from '@/workbench/PickInPlace'
import { PieceSections } from '@/workbench/PieceSections'
import { RunListbox } from './run-parts'

export default function ProjectRunsPanel() {
  const [list] = useProjects()
  const [picked] = usePickedProject(list.value?.projects)
  const project = list.value?.projects.find((p) => p.id === picked)
  const runs = useRuns()
  const [selected, selection] = useSelection()
  const commands = useCommands()
  const now = useNow(10_000)
  const all = runs.value?.runs
  const mine = useMemo(() => (project && all ? runsIn(all, project.root) : []), [project, all])
  const pick = useCallback((key: string) => selection.pickRun(key), [selection])
  const open = useCallback((key: string) => commands.openRun(key), [commands])
  const click = useCallback((key: string) => (commands.showsRun() ? pick(key) : open(key)), [commands, pick, open])
  if (!project) return list.loading ? <p className="m-0 px-3 py-3 text-body text-muted-foreground">Reading the projects.</p> : <NoProject />
  if (!all) return <p className="m-0 px-3 py-3 text-body text-muted-foreground" aria-busy={runs.loading}>Reading forge's runs.</p>
  return (
    <div data-slot="project-runs" className="h-full min-h-0 overflow-auto">
      {mine.length ? (
        <RunListbox label={`Runs in ${project.name}`} runs={mine} picked={selected.run} now={now} onPick={pick} onOpen={open} onClick={click} />
      ) : (
        <Empty>
          <EmptyIcon name="pulse" />
          <EmptyTitle>No run in {project.name} yet</EmptyTitle>
          <EmptyDescription>New run here starts one in this project.</EmptyDescription>
        </Empty>
      )}
      <PieceSections slot="project.sections" context={aboutProject(project.root)} />
    </div>
  )
}
