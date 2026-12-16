import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import type { WorkbenchStore } from './store'

const WorkbenchContext = createContext<WorkbenchStore | null>(null)

export function WorkbenchProvider({ store, children }: { store: WorkbenchStore; children: ReactNode }) {
  return <WorkbenchContext.Provider value={store}>{children}</WorkbenchContext.Provider>
}

// useWorkbench is the workbench store; the component re-renders whenever the layout changes.
export function useWorkbench(): WorkbenchStore {
  const store = useContext(WorkbenchContext)
  if (!store) throw new Error('useWorkbench outside a WorkbenchProvider')
  useSyncExternalStore(store.subscribe, store.getVersion)
  return store
}
