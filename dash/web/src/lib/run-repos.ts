// A run may work in several repositories, planned, reviewed and taken in as one: a branch of each gets its part, all of
// them or none. Here is what a sentence about its way into your branch says of those, where that of an ordinary run has the
// one branch.
import { repoOf, type RunDetail, type RunLanding, type RunRepo, type RunSummary, type TakeIn } from './forge'
import { listed, shared } from './words'

type Part = NonNullable<RunLanding['repos']>[number]

// startedFrom is the branch that a run started from; of several repositories the one that they share, null where they differ.
export const startedFrom = (run: Pick<RunSummary, 'repo_branch' | 'repos'>): string | null =>
  run.repos?.length ? shared(run.repos.map((repo) => repo.branch)) : (run.repo_branch ?? null)

const MANY = 3 // repositories: more are counted, not named

// reposIn names repositories in a sentence: "web and api", "4 repositories".
export const reposIn = (names: readonly string[]): string => (names.length > MANY ? `${names.length} repositories` : listed(names))

// branchesIn names a branch of each: "main of web and api", "main of web and develop of api"; null where one of them has none.
export function branchesIn(parts: readonly { name: string; branch?: string | null }[]): string | null {
  const by = new Map<string, string[]>()
  for (const { name, branch } of parts) {
    if (!branch) return null
    by.set(branch, [...(by.get(branch) ?? []), name])
  }
  return by.size ? listed([...by].map(([branch, names]) => `${branch} of ${reposIn(names)}`)) : null
}

// waitingOf are those of a run's repositories that do not have its work yet.
export const waitingOf = (landing: RunLanding | null | undefined): Part[] => landing?.repos?.filter((part) => part.has !== true) ?? []

// intoText is where a run goes, for a key: its branch, or the repositories; null when nobody said.
export function intoText(landing: RunLanding | null | undefined): string | null {
  if (!landing?.repos) return landing?.branch ?? null
  return landing.branch ? reposIn(landing.repos.map((part) => part.name)) : null
}

// inText is where all of a run's work is: "main", or "main of web and api". now: what git said last does not count any more.
export function inText(run: Pick<RunDetail, 'landed' | 'repos'>, landing: RunLanding | null | undefined): string {
  if (!run.repos) return landing?.branch ?? run.landed?.branch ?? 'your branch'
  const landed = run.repos.flatMap(({ name, changed, landed }) => (changed ? [{ name, branch: landed?.branch }] : []))
  return branchesIn(landing?.repos ?? landed) ?? 'your branches'
}

// triedText is the branch that a try to take a run in was about: of several repositories that of the one that stood in the
// way, "main of api"; null where nobody knows.
export function triedText(tried: Pick<TakeIn, 'branch' | 'repo' | 'repos'>): string | null {
  if (!tried.repos) return tried.branch
  const at = tried.repos.find((part) => part.name === tried.repo)
  return branchesIn(at ? [at] : tried.repos)
}

// repoOfTask is where one of a run's tasks works, or a part of one, which is in its task's: null in a run that has one
// repository alone.
export function repoOfTask(run: Pick<RunSummary, 'repos' | 'task_statuses'>, task: string): RunRepo | null {
  const name = run.repos && run.task_statuses.find(({ id }) => id === task.split('/')[0])?.repo
  return run.repos?.find((repo) => repo.name === name) ?? null
}

type Placed = Pick<RunSummary, 'repo' | 'repo_root' | 'repos'>

// rootOf is the folder of a repository's project: its own folder may be a worktree of that.
export const rootOf = (repo: Pick<RunRepo, 'root' | 'path'>): string => repo.root ?? repo.path

// projectIn is the project that has one of a run's repositories, by its folder; without a name the run's own, which is that
// of its first one.
export function projectIn(run: Placed, name?: string | null): string {
  const repo = run.repos?.find((one) => one.name === name)
  return repo ? rootOf(repo) : (repoOf(run) ?? '')
}

// projectOf is the project that a task of a run is of, by its folder.
export const projectOf = (run: Placed & Pick<RunSummary, 'task_statuses'>, task: string): string => projectIn(run, repoOfTask(run, task)?.name)

// Of several repositories the run as a whole puts the name of its own one in front of a file.
const repoIn = (repos: Placed['repos'], path: string) => repos?.find(({ name }) => path.startsWith(`${name}/`))

// ownPath is a file of the whole run as its repository has it, and the diff of a task.
export function ownPath(repos: Placed['repos'], path: string): string {
  const repo = repoIn(repos, path)
  return repo ? path.slice(repo.name.length + 1) : path
}

// fileIn is that with the folder of the project that has the file.
export const fileIn = (run: Placed, path: string): { project: string; file: string } => ({ project: projectIn(run, repoIn(run.repos, path)?.name), file: ownPath(run.repos, path) })

// bareOf are those of a run's repositories that it changed and that have no checks to run.
export const bareOf = (run: Pick<RunDetail, 'repos'>): string[] =>
  run.repos?.filter((repo) => repo.changed && repo.verification?.status === 'UNVERIFIED').map((repo) => repo.name) ?? []

// folderOf is the folder of one of a run's repositories, or of its only one.
export const folderOf = (run: Pick<RunDetail, 'repo' | 'repos'>, name?: string | null): string | null => run.repos?.find((repo) => repo.name === name)?.path ?? run.repo
