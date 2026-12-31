// terminalFor opens a terminal from a page that is not Terminals: in the drawer, which shows it. It has the keys, unless
// the person went to write somewhere else while it started.
import { toast } from '@/components/ui/toast'
import { SHELL, type Launch } from '@/lib/launch'
import { askEnd } from '@/lib/terminal-asks'
import { showTerminal, type TerminalInfo } from '@/lib/terminals'
import { whyOf } from '@/lib/words'
import { fromHere } from './from-here'
import { keysFree } from './panel-focus'
import type { WorkbenchStore } from './store'
import type { TerminalLaunch } from './tiles'
import { startToType } from './type-ahead'

export async function terminalFor(store: WorkbenchStore, launch: TerminalLaunch) {
  const way = fromHere(store)
  const free = keysFree()
  await starting(async () => {
    const info = await startToType(launch)
    way.go(() => {
      store.openPanel('terminals')
      showTerminal(info.id, free())
    }, `${info.title} is open`)
  })
}

// tileFor opens a terminal on the Terminals page and goes there: for a session that is the point, not a help
// beside what the page shows.
export async function tileFor(store: WorkbenchStore, launch: TerminalLaunch) {
  const way = fromHere(store)
  await starting(async () => {
    const info = await startToType(launch)
    // Where the session that it goes on with is kept is not in the terminal's own answer (launchOf).
    const more = launch.home ? [launch] : []
    way.go(() => store.openInTerminals(info, ...more), `${info.title} is open in Terminals`)
  })
}

// showWhereItIs brings a terminal up where it is: its tile, on whichever view of Terminals has it, else the drawer of
// the page shown.
export function showWhereItIs(store: WorkbenchStore, id: string) {
  if (store.showTile(id)) return
  showTerminal(id) // before the panel opens: on the Terminals page it becomes a tile (store.ts openPanel)
  store.openPanel('terminals')
}

async function starting(open: () => Promise<void>) {
  try {
    await open()
  } catch (error) {
    didNotStart(error)
  }
}

// didNotStart says why a terminal did not start, once however often one tries.
export function didNotStart(error: unknown) {
  toast.add({ id: 'terminal-did-not-start', title: 'The terminal did not start', description: whyOf(error), data: { lamp: 'red' } })
}

// launchFrom is what a choice of the launcher starts: a harness with its model, or a shell, in a folder.
export function launchFrom({ harness, dir, model }: Launch): TerminalLaunch {
  if (harness === SHELL) return dir ? { dir } : {}
  return { harness, ...(dir ? { dir } : {}), ...(model ? { model } : {}) }
}

// endTile ends the terminal of a tile, after asking when that stops something, and takes the tile off its view.
export function endTile(store: WorkbenchStore, panel: string, session: TerminalInfo | undefined, from?: Element | null) {
  if (session) askEnd(session, () => store.tileEnded(panel), from)
  else store.tileEnded(panel)
}
