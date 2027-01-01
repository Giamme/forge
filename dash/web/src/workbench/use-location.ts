// Where a panel stands on the page: in the main area, or in a dock at one of its sides.
import { useSyncExternalStore } from 'react'
import type { DockviewPanelApi } from 'dockview-react'

type Location = DockviewPanelApi['location']

export function useLocation<T>(api: DockviewPanelApi, read: (at: Location) => T): T {
  return useSyncExternalStore(
    (changed) => {
      const subscription = api.onDidLocationChange(changed)
      return () => subscription.dispose()
    },
    () => read(api.location),
  )
}

export const typeOf = ({ type }: Location) => type

// sideOf is the side of the window where a dock has it: the detail pane's is right.
export const sideOf = (at: Location) => (at.type === 'edge' ? at.position : undefined)
