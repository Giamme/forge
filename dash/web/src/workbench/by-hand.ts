// What a person does themselves goes to a terminal with the line typed, and not run: with their own git, in the run's
// repository, or a command that the app cannot run for them. Once it is done, the page says so by itself.
import { commitLine } from '@/lib/commit-line'
import type { RunDetail, RunLanding } from '@/lib/forge'
import { openTerminal, showTerminal } from '@/lib/terminals'
import { fromHere } from './from-here'
import type { WorkbenchStore } from './store'
import { didNotStart } from './terminal-for'

// mergeByHand is for a run that changed the same lines as the branch it should go into.
export const mergeByHand = (store: WorkbenchStore, run: Pick<RunDetail, 'repo' | 'run_id'>) => typedIn(store, run.repo, `git merge forge/${run.run_id}-integration`, 'Merge by hand')

// commitByHand is for a run of one task, which left its change in the user's files.
export const commitByHand = (store: WorkbenchStore, run: Pick<RunDetail, 'goal' | 'repo' | 'repo_root'>, landing: Pick<RunLanding, 'alone' | 'dirty'>) =>
  typedIn(store, run.repo, commitLine(run, landing), 'Commit')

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
