// terminalFor opens a terminal from a page that is not Terminals: in the drawer, which shows it.
import { toast } from '@/components/ui/toast'
import { showTerminal } from '@/lib/terminals'
import type { WorkbenchStore } from './store'
import { startTerminal, type TerminalLaunch } from './tiles'

export async function terminalFor(store: WorkbenchStore, launch: TerminalLaunch) {
  try {
    const info = await startTerminal(launch)
    store.openPanel('terminals')
    showTerminal(info.id)
  } catch (error) {
    toast.add({ title: 'The terminal did not start', description: error instanceof Error ? error.message : String(error), data: { lamp: 'red' } })
  }
}
