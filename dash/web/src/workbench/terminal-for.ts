// terminalFor opens a terminal from a page that is not Terminals: in the drawer, which shows it.
import { toast } from '@/components/ui/toast'
import { SHELL, type Launch } from '@/lib/launch'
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
    didNotStart(error)
  }
}

// didNotStart says why a terminal did not start.
export function didNotStart(error: unknown) {
  toast.add({ title: 'The terminal did not start', description: error instanceof Error ? error.message : String(error), data: { lamp: 'red' } })
}

// launchFrom is what a choice of the launcher starts: a harness with its model, or a shell, in a folder.
export function launchFrom({ harness, dir, model }: Launch): TerminalLaunch {
  if (harness === SHELL) return dir ? { dir } : {}
  return { harness, ...(dir ? { dir } : {}), ...(model ? { model } : {}) }
}
