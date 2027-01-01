// A run may work in several repositories, planned, reviewed and taken in as one: a branch of each gets its part, all of
// them or none. Here is what a sentence about its way into your branch says of those, where that of an ordinary run has the
// one branch.
import { repoName, repoOf, type RunDetail, type RunLanding, type RunRepo, type RunSummary, type TakeIn } from './forge'
import { sameFolder } from './projects'
import { listed, shared } from './words'

type Part = NonNullable<RunLanding['repos']>[number]

// startedFrom is the branch that a run started from; of several repositories the one that they share, null where they differ.
export const startedFrom = (run: Pick<RunSummary, 'repo_branch' | 'repos'>): string | null =>
  run.repos?.length ? shared(run.repos.map((repo) => repo.branch)) : (run.repo_branch ?? null)

// namesOf are the names that forge gives the repositories of one run by their folders (scripts/forge_repos.py): of two that
// are called the same, shop/api and blog/api, the folder around says which is which.
export function namesOf(folders: readonly string[]): string[] {
  const names = folders.map(repoName)
  const same = (name: string) => names.filter((one) => one.toLowerCase() === name.toLowerCase()).length > 1
  return names.map((name, n) => (same(name) ? `${repoName(folders[n].replace(/[\\/]+[^\\/]+[\\/]*$/, ''))}-${name}` : name))
}

// ownNames are the files that a goal for several repositories names, as one of them has its own: web/src/app.ts is
// src/app.ts in web.
export const ownNames = (names: readonly string[], repo: string): string[] => names.map((name) => (name.startsWith(`${repo}/`) ? name.slice(repo.length + 1) : name))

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

// intoText is where a run goes, for a key: its branch, or the repositories that do not have its work yet; null when nobody said.
export function intoText(landing: RunLanding | null | undefined): string | null {
  if (!landing?.repos) return landing?.branch ?? null
  const lacks = waitingOf(landing)
  return landing.branch ? reposIn((lacks.length ? lacks : landing.repos).map((part) => part.name)) : null
}

// hasPart says which of a run's repositories has its work already: one where the user merged it by hand, say.
export function hasPart(landing: RunLanding | null | undefined): string | null {
  const has = landing?.repos?.filter((part) => part.has).map((part) => part.name) ?? []
  return has.length ? `${listed(has)} ${has.length === 1 ? 'has its part' : 'have their parts'} already.` : null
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

// ownRepo is the one of a run's several repositories that a project has, by its folder.
export const ownRepo = <R extends Pick<RunRepo, 'root' | 'path'>>(run: { repos?: R[] }, project: string | null | undefined): R | null =>
  run.repos?.find((repo) => sameFolder(rootOf(repo), project)) ?? null

// runIn is a run as a project has it, by its folder: one that works in several repositories has a branch in each, and its work
// lands in each. Where it does not work it is what it is, a run of its first one.
export function runIn<R extends Placed & Pick<RunSummary, 'repo_branch' | 'landed'>>(run: R, project: string | null | undefined): R {
  const own = ownRepo(run, project)
  if (!own) return run
  return { ...run, repo: own.path, repo_root: own.root ?? null, repo_worktree: own.worktree ?? null, repo_branch: own.branch ?? null, landed: own.landed }
}

// detailIn is that for all that forge knows of a run: where its part of the work began there, and where it stands.
export function detailIn(run: RunDetail, project: string | null | undefined): RunDetail {
  const own = ownRepo(run, project)
  const { integration } = run
  return own && integration ? { ...runIn(run, project), integration: { ...integration, base: own.base ?? null, accepted: own.accepted ?? null } } : runIn(run, project)
}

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

// failText says that a run's checks fail, of several repositories in which: "the checks of api fail".
export function failText(run: Pick<RunDetail, 'repos'>): string {
  const names = run.repos?.filter((repo) => repo.verification?.status === 'FAIL').map((repo) => repo.name) ?? []
  return `the checks${names.length ? ` of ${reposIn(names)}` : ''} fail`
}

// folderOf is the folder of one of a run's repositories, or of its only one.
export const folderOf = (run: Pick<RunDetail, 'repo' | 'repos'>, name?: string | null): string | null => run.repos?.find((repo) => repo.name === name)?.path ?? run.repo
