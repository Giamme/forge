// Whether forge was updated under this window: the app that answers now is another build than the one the page came from.
// The window goes on with the code that it has. What it did not load yet went with the build before, and what the new app
// answers may be another thing than this code takes it for, so the window says so (workbench/AppUpdated.tsx, StatusBar.tsx).
import { useCallback, useSyncExternalStore } from 'react'
import { useSocket } from './live'

// buildOf is '' for an app that does not know its own build (internal/buildinfo).
const buildOf = (hello: unknown) => {
  const build = (hello as { build?: unknown } | null)?.build
  return typeof build === 'string' && build !== 'unknown' ? build : ''
}

export function useUpdated(): boolean {
  const socket = useSocket()
  const subscribe = useCallback((changed: () => void) => socket.onChange(changed), [socket])
  return useSyncExternalStore(subscribe, () => {
    const [came, now] = [buildOf(socket.came), buildOf(socket.hello)]
    return !!came && !!now && came !== now
  })
}
