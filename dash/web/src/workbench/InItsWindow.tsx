// A panel in a window of its own has its menus, tips and dialogs there: they are drawn in the window the
// panel is in, where what opened them is.
import { useCallback, useSyncExternalStore, type ReactNode } from 'react'
import type { DockviewPanelApi } from 'dockview-react'
import { PopupHome } from '@/components/ui/popup-home'

export function InItsWindow({ api, children }: { api: DockviewPanelApi; children: ReactNode }) {
  const moved = useCallback(
    (listener: () => void) => {
      const subscription = api.onDidLocationChange(listener)
      return () => subscription.dispose()
    },
    [api],
  )
  const own = useSyncExternalStore(moved, () => api.getWindow())
  return <PopupHome value={own === window ? undefined : own.document.body}>{children}</PopupHome>
}
