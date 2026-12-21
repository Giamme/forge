// A terminal tile keeps how its terminal was started (params.launch: a command or a harness, and a
// folder), so that Start again can run it once more. That is the user's own record, in the user's own
// arrangements. A layout from elsewhere (a file someone sent, an extension's workspace) is not: a
// launch in it would be a command chosen by someone else, one click away behind Start again. So a
// layout read from a file keeps its tiles but not their launches (they show "This terminal is gone",
// with Close), and an export leaves them out too: the commands and folders are this machine's (Z32).
import type { SerializedDockview } from 'dockview-react'

// withoutLaunches is the arrangement with every panel's launch record taken out, in place.
export function withoutLaunches<T extends Pick<SerializedDockview, 'panels'>>(arrangement: T): T {
  for (const state of Object.values(arrangement.panels ?? {})) {
    const params = (state as { params?: Record<string, unknown> }).params
    if (params && typeof params === 'object' && 'launch' in params) delete params.launch
  }
  return arrangement
}
