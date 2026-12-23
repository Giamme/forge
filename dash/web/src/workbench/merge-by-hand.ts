// mergeByHand is for a run that changed the same lines as the branch it should go into: a terminal in the repository
// with the merge typed, and not run. Once the user committed it, the run page says that the work is in.
import type { RunDetail } from '@/lib/forge'
import { openTerminal, showTerminal } from '@/lib/terminals'
import { fromHere } from './from-here'
import type { WorkbenchStore } from './store'
import { didNotStart } from './terminal-for'

export async function mergeByHand(store: WorkbenchStore, run: Pick<RunDetail, 'repo' | 'run_id'>) {
  const way = fromHere(store)
  try {
    const info = await openTerminal({ dir: run.repo ?? undefined, typed: `git merge forge/${run.run_id}-integration`, title: 'Merge by hand' })
    way.go(() => {
      store.openPanel('terminals')
      showTerminal(info.id)
    }, `${info.title} is open`)
  } catch (error) {
    didNotStart(error)
  }
}
