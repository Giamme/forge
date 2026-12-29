// The project a panel is about, and what of it is picked: the panels of a project's page share these, so that
// the detail pane shows what the tab in front has picked.
import { useCallback, useMemo } from 'react'
import type { RunSummary } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { useRuns } from '@/lib/live'
import { ALL_FINDINGS, runsIn, usePickedProject, useProjects, type FindingFilter, type ProjectRow } from '@/lib/projects'
import { orderRuns } from '@/lib/runview'
import { useNow } from '@/lib/time'
import { usePageKey, useProjectInScope, useSelection } from '@/workbench/context'

// useProjectHere is the project the project panels show: on a project's own page that one, whichever is picked meanwhile in
// another window, and elsewhere the one picked. own says that the page is the project's: its name is in the header there, and
// the panels need no pick of their own.
export function useProjectHere(): { project: ProjectRow | undefined; projects: ProjectRow[] | undefined; loading: boolean; own: boolean } {
  const [list] = useProjects()
  const projects = list.value?.projects
  const [picked] = usePickedProject(projects)
  const own = usePageKey() === 'projects/project'
  const here = useProjectInScope('project') ?? picked
  return { project: projects?.find((p) => p.id === here), projects, loading: list.loading, own }
}

// useRunsHere is a project's runs, the ones at work first, and the one shown: the picked run when it is one
// of them, else the first.
export function useRunsHere(project: ProjectRow | undefined): { runs: RunSummary[]; shown: string | null; pick: (key: string) => void } {
  const all = useRuns().value?.runs
  const [picked, selection] = useSelection()
  const now = useNow(60_000)
  const runs = useMemo(() => (project && all ? orderRuns(runsIn(all, project.root), 'all', '', now) : []), [project, all, now])
  const shown = runs.some((run) => run.key === picked.run) ? picked.run : (runs[0]?.key ?? null)
  return { runs, shown, pick: useCallback((key: string) => selection.pickRun(key), [selection]) }
}

// useFindingsPick is which findings of a project are listed, and the one picked, by its key.
export function useFindingsPick(project: string | null) {
  const [filter, setFilter] = useKept<FindingFilter>(`findings:${project}:filter`, ALL_FINDINGS)
  const [picked, pick] = useKept<string | null>(`findings:${project}:picked`, null)
  return { filter, setFilter, picked, pick }
}

// usePickedWorktree is the worktree picked in Worktrees, by its path.
export function usePickedWorktree() {
  return useKept<string | null>('worktrees:picked', null)
}
