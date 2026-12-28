// What a person does with their own git goes to a terminal in the run's repository, with the line typed, and not run. Once
// it is done, the page says so by itself. So does the command that signs one in to a harness.
import { pullLine, saveLine, switchLine } from '@/lib/checkout'
import { commitLine } from '@/lib/commit-line'
import type { Remote, RunDetail, RunLanding } from '@/lib/forge'
import { signInLabel, signInLine } from '@/lib/stops'
import { openTerminal, showTerminal } from '@/lib/terminals'
import { fromHere } from './from-here'
import type { WorkbenchStore } from './store'
import { didNotStart } from './terminal-for'

// mergeByHand is for a run that changed the same lines as the branch it should go into.
export const mergeByHand = (store: WorkbenchStore, run: Pick<RunDetail, 'repo' | 'run_id'>) => typedIn(store, run.repo, `git merge forge/${run.run_id}-integration`, 'Merge by hand')

// commitByHand is for a run of one task, which left its change in the user's files.
export const commitByHand = (store: WorkbenchStore, run: Pick<RunDetail, 'goal' | 'repo' | 'repo_root'>, landing: Pick<RunLanding, 'alone' | 'dirty'>) =>
  typedIn(store, run.repo, commitLine(run, landing), 'Commit')

// saveByHand is for what a run that is about to start would not see: those paths, or else all that is not committed.
export const saveByHand = (store: WorkbenchStore, folder: string, named: readonly string[], inside?: boolean) => typedIn(store, folder, saveLine(named, inside), 'Commit')

// switchByHand is for a run that is to work on what another branch has.
export const switchByHand = (store: WorkbenchStore, folder: string, branch: string) => typedIn(store, folder, switchLine(branch), `Switch to ${branch}`)

// pullByHand is for a branch that lacks what the server's has: what a run is about, or the work of a run that was merged there.
export const pullByHand = (store: WorkbenchStore, folder: string | null, branch: string, remote?: Remote | null) => typedIn(store, folder, pullLine(branch, remote), `Bring ${branch} up to date`)

// signIn is for a harness that nobody is signed in to, or no longer: it asks for the account in the browser, or right there.
export const signIn = (store: WorkbenchStore, harness: string, dir: string | null = null) => typedIn(store, dir, signInLine(harness), signInLabel(harness))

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
