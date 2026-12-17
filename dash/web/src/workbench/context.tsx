import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import type { DiffPick, Picked, Selection } from './selection'
import type { WorkbenchStore } from './store'

const WorkbenchContext = createContext<WorkbenchStore | null>(null)

export function WorkbenchProvider({ store, children }: { store: WorkbenchStore; children: ReactNode }) {
  return <WorkbenchContext.Provider value={store}>{children}</WorkbenchContext.Provider>
}

function useStore(): WorkbenchStore {
  const store = useContext(WorkbenchContext)
  if (!store) throw new Error('useWorkbench outside a WorkbenchProvider')
  return store
}

// useWorkbench is the workbench store; the component re-renders whenever the layout changes.
export function useWorkbench(): WorkbenchStore {
  const store = useStore()
  useSyncExternalStore(store.subscribe, store.getVersion)
  return store
}

// useCommands is the workbench store for a component that only acts on it (opens a panel, switches
// layout): it does not re-render when the layout changes.
export function useCommands(): WorkbenchStore {
  return useStore()
}

// useSelection is the picked run and task, and the store to change them with.
export function useSelection(): [Picked, Selection] {
  const selection = useStore().selection
  return [useSyncExternalStore(selection.subscribe, selection.get), selection]
}

// usePickedPlan is the plan New run shows (null: a new goal), and the selection to change it with.
export function usePickedPlan(): [string | null, Selection] {
  const selection = useStore().selection
  return [useSyncExternalStore(selection.subscribe, selection.getPlan), selection]
}

// useDiffPick is the diff the Diff panel shows (null: its default), and the selection to change it with.
export function useDiffPick(): [DiffPick | null, Selection] {
  const selection = useStore().selection
  return [useSyncExternalStore(selection.subscribe, selection.getDiff), selection]
}

// useLayoutId is the current layout's id: a component re-renders when it changes, not on every move.
export function useLayoutId(): string {
  const store = useStore()
  return useSyncExternalStore(store.subscribe, () => store.layout)
}
