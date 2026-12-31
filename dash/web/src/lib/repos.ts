// The repositories a run may start in: those that runs worked in, the most recent first, then the projects that no run
// worked in yet, and last the projects that are plain folders still: a run there needs a repository made of them first
// (workbench/ready-for-runs.ts). One whose folder is gone is not among them.
import { useLayoutEffect } from 'react'
import { repoName, repoOf, rootsOf } from './forge'
import { useRuns } from './live'
import { leanOn } from './plans'
import { usePrefsStore } from './prefs'
import { sameFolder, usePickedProject, useProjects } from './projects'

export interface Repo {
  path: string
  label: string
  plain: boolean // it is no repository yet
}

// useRepos are those repositories, and current, the one that is picked.
export function useRepos(current: string): Repo[] {
  const runs = useRuns().value?.runs ?? []
  const projects = useProjects()[0].value?.projects ?? []
  const latest = new Map<string, number>()
  for (const run of runs) {
    for (const path of rootsOf(run)) latest.set(path, Math.max(latest.get(path) ?? 0, run.updated ?? 0))
  }
  const plain = new Set<string>()
  for (const { root, exists, git } of projects) {
    if (!exists) latest.delete(root)
    else if (git === false) {
      plain.add(root)
      latest.set(root, -1)
    } else if (!latest.has(root)) latest.set(root, 0)
  }
  if (current && ![...latest.keys()].some((path) => sameFolder(path, current))) latest.set(current, Infinity)
  const paths = [...latest.entries()].sort((a, b) => b[1] - a[1]).map(([path]) => path)
  const names = new Map<string, number>()
  for (const path of paths) names.set(repoName(path), (names.get(repoName(path)) ?? 0) + 1)
  return paths.map((path) => ({ path, label: (names.get(repoName(path)) ?? 0) > 1 ? path : repoName(path), plain: plain.has(path) }))
}

// useRepoToStart puts a draft that has no repository in the one forge worked in last, of those it still finds, or in the
// picked project where it worked in none yet. It does so once: a run that starts elsewhere afterwards does not move what
// is being written.
export function useRepoToStart() {
  const prefs = usePrefsStore()
  const runs = useRuns().value?.runs
  const projects = useProjects()[0].value?.projects.filter((project) => project.exists && project.git !== false)
  const [picked] = usePickedProject(projects)
  const there = runs?.filter((run) => run.repo_branch && repoOf(run)) ?? []
  const last = there.length ? repoOf(there.reduce((a, b) => ((b.updated ?? 0) > (a.updated ?? 0) ? b : a))) : null
  const start = last ?? (runs && projects?.find((project) => project.id === picked)?.root) ?? null
  useLayoutEffect(() => {
    if (start) leanOn(prefs, start)
  }, [prefs, start])
}
