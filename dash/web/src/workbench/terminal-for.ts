// terminalFor opens a terminal from a page that is not Terminals: in the drawer, which shows it.
import { toast } from '@/components/ui/toast'
import { showTerminal } from '@/lib/terminals'
import type { WorkbenchStore } from './store'
import { startTerminal, type TerminalLaunch } from './tiles'

export async function terminalFor(store: WorkbenchStore, launch: TerminalLaunch) {
  await starting(async () => {
    const info = await startTerminal(launch)
    store.openPanel('terminals')
    showTerminal(info.id)
  })
}

// tileFor opens a terminal on the Terminals page and goes there: for a session that is the point, not a help
// beside what the page shows.
export async function tileFor(store: WorkbenchStore, launch: TerminalLaunch) {
  await starting(async () => store.openInTerminals(await startTerminal(launch)))
}

async function starting(open: () => Promise<void>) {
  try {
    await open()
  } catch (error) {
    toast.add({ title: 'The terminal did not start', description: error instanceof Error ? error.message : String(error), data: { lamp: 'red' } })
  }
}
