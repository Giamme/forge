// What in an arrangement is bound to this machine, and to the person at it. A layout from elsewhere (a file someone sent,
// an extension's workspace) comes without that, and an export leaves it out.
//
// A terminal tile keeps how its terminal was started (params.launch: a command or a harness, and a folder), so that Start
// again can run it once more. In a layout from elsewhere a launch would be a command chosen by someone else, one click away
// behind Start again: such tiles show "This terminal is gone", with Close (Z32).
//
// The tab of a document (documents.ts) keeps the folder of its project and stays about that one, whichever is picked. In a
// layout from elsewhere somebody else would have chosen the project: such a tab is about the picked one.
import type { SerializedDockview } from 'dockview-react'

// forElsewhere is the arrangement with all that taken out of its panels, in place.
export function forElsewhere<T extends Pick<SerializedDockview, 'panels'>>(arrangement: T): T {
  for (const state of Object.values(arrangement.panels ?? {})) {
    const params = (state as { params?: Record<string, unknown> }).params
    if (!params || typeof params !== 'object') continue
    delete params.launch
    if ('document' in params) delete params.project
  }
  return arrangement
}
