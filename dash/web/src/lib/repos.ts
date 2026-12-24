// The repositories a run may start in: those that runs worked in, the most recent first, then the projects that no run
// worked in yet. One whose folder is gone is not among them.
import { useLayoutEffect } from 'react'
import { repoName, repoOf, sameFolder } from './forge'
import { useRuns } from './live'
import { leanOn } from './plans'
import { usePrefsStore } from './prefs'
import { usePickedProject, useProjects } from './projects'

// useRepos are those repositories, and current, the one that is picked.
export function useRepos(current: string): { path: string; label: string }[] {
  const runs = useRuns().value?.runs ?? []
  const projects = useProjects()[0].value?.projects ?? []
  const latest = new Map<string, number>()
  for (const run of runs) {
    const path = repoOf(run)
    if (path) latest.set(path, Math.max(latest.get(path) ?? 0, run.updated ?? 0))
  }
  for (const { root, exists } of projects) {
    if (!exists) latest.delete(root)
    else if (!latest.has(root)) latest.set(root, 0)
  }
  // The picked one stands there once, also when runs write its folder another way (C:/src, C:\src).
  const known = [...latest.keys()].find((path) => sameFolder(path, current))
  if (current && known !== current) {
    latest.set(current, known ? latest.get(known)! : Infinity)
    if (known) latest.delete(known)
  }
  const paths = [...latest.entries()].sort((a, b) => b[1] - a[1]).map(([path]) => path)
  const names = new Map<string, number>()
  for (const path of paths) names.set(repoName(path), (names.get(repoName(path)) ?? 0) + 1)
  return paths.map((path) => ({ path, label: (names.get(repoName(path)) ?? 0) > 1 ? path : repoName(path) }))
}

// useRepoToStart puts a draft that has no repository in the one forge worked in last, of those it still finds, or in the
// picked project where it worked in none yet. It does so once: a run that starts elsewhere afterwards does not move what
// is being written.
export function useRepoToStart() {
  const prefs = usePrefsStore()
  const runs = useRuns().value?.runs
  const projects = useProjects()[0].value?.projects.filter((project) => project.exists)
  const [picked] = usePickedProject(projects)
  const there = runs?.filter((run) => run.repo_branch && repoOf(run)) ?? []
  const last = there.length ? repoOf(there.reduce((a, b) => ((b.updated ?? 0) > (a.updated ?? 0) ? b : a))) : null
  const start = last ?? (runs && projects?.find((project) => project.id === picked)?.root) ?? null
  useLayoutEffect(() => {
    if (start) leanOn(prefs, start)
  }, [prefs, start])
}
