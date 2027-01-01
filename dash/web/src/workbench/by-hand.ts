// What a person does themselves goes to a terminal with the line typed, and not run: with their own git, in the run's
// repository, or a command that the app cannot run for them, such as the one that signs them in to a harness. Once it is
// done, the page says so by itself.
import { pullLine, saveLine, switchLine } from '@/lib/checkout'
import { commitLine } from '@/lib/commit-line'
import type { Remote, RunDetail, RunLanding } from '@/lib/forge'
import { lastTry } from '@/lib/next'
import { folderOf, waitingOf } from '@/lib/run-repos'
import { signInLabel, signInLine } from '@/lib/stops'
import { openTerminal, showTerminal } from '@/lib/terminals'
import { fromHere } from './from-here'
import type { WorkbenchStore } from './store'
import { didNotStart } from './terminal-for'

// mergeByHand is for a run that changed the same lines as the branch it should go into: of several repositories, in the one
// where it did. Its work has a branch of the same name in each.
export const mergeByHand = (store: WorkbenchStore, run: Pick<RunDetail, 'repo' | 'repos' | 'run_id' | 'integration' | 'tasks'>) =>
  typedIn(store, folderOf(run, lastTry(run)?.repo), `git merge forge/${run.run_id}-integration`, 'Merge by hand')

// commitByHand is for a run of one task, which left its change in the user's files.
export const commitByHand = (store: WorkbenchStore, run: Pick<RunDetail, 'goal' | 'repo' | 'repo_root'>, landing: Pick<RunLanding, 'alone' | 'dirty'>) =>
  typedIn(store, run.repo, commitLine(run, landing), 'Commit')

// saveByHand is for what a run that is about to start would not see: those paths, or else all that is not committed.
export const saveByHand = (store: WorkbenchStore, folder: string, named: readonly string[], inside?: boolean) => typedIn(store, folder, saveLine(named, inside), 'Commit')

// switchByHand is for a run that is to work on what another branch has.
export const switchByHand = (store: WorkbenchStore, folder: string, branch: string) => typedIn(store, folder, switchLine(branch), `Switch to ${branch}`)

// pullByHand is for a branch that lacks what the server's has: what a run is about, or the work of a run that was merged there.
export const pullByHand = (store: WorkbenchStore, folder: string | null, branch: string, remote?: Remote | null) => typedIn(store, folder, pullLine(branch, remote), `Bring ${branch} up to date`)

// catchUpByHand is that for a run that was merged there, of several repositories in each one that lacks its part.
export function catchUpByHand(store: WorkbenchStore, run: Pick<RunDetail, 'repo' | 'repos'>, landing: RunLanding) {
  const [first, ...more] = waitingOf(landing)
  if (!first) return landing.branch ? pullByHand(store, run.repo, landing.branch, landing.remote) : undefined
  const lines = more.map(({ name, branch, remote }) => pullLine(branch ?? '', remote, folderOf(run, name) ?? undefined))
  return typedIn(store, folderOf(run, first.name), [pullLine(first.branch ?? '', first.remote), ...lines].join('; '), more.length ? 'Bring your branches up to date' : `Bring ${first.branch} up to date`)
}

// signIn is for a harness that nobody is signed in to, or no longer: it asks for the account in the browser, or right there.
export const signIn = (store: WorkbenchStore, harness: string, dir: string | null = null) => typedIn(store, dir, signInLine(harness), signInLabel(harness))

// runByHand is for a command that asks the person something, such as an administrator's password.
export const runByHand = (store: WorkbenchStore, line: string, title: string) => typedIn(store, null, line, title)

async function typedIn(store: WorkbenchStore, dir: string | null, typed: string, title: string) {
  const way = fromHere(store)
  try {
    const info = await openTerminal({ dir: dir ?? undefined, typed, title })
    way.go(() => {
      store.openPanel('terminals')
      showTerminal(info.id)
    }, `${info.title} is open`)
  } catch (error) {
    didNotStart(error)
  }
}
