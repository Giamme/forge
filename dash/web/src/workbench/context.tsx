import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import { useSteady } from '@/lib/live'
import type { Scope } from './panels'
import type { ConvoPick, DiffPick, Picked, Selection } from './selection'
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

// usePickToDraw is useSelection for a panel that draws the picked run: when another run is picked, the pick before
// it stays until that run was read (useSteady), so the page's panels change together, once.
export function usePickToDraw(): [Picked, Selection] {
  const [picked, selection] = useSelection()
  return [useSteady(picked, picked.run), selection]
}

// usePickedPlan is the plan New run shows (null: a new goal), and the selection to change it with.
export function usePickedPlan(): [string | null, Selection] {
  const selection = useStore().selection
  return [useSyncExternalStore(selection.subscribe, selection.getPlan), selection]
}

// useChatPick is the planning chat the Chat panel shows (null: a new one), and the selection to change it with.
export function useChatPick(): [string | null, Selection] {
  const selection = useStore().selection
  return [useSyncExternalStore(selection.subscribe, selection.getChat), selection]
}

// useDiffPick is the diff the Diff panel shows (null: its default), and the selection to change it with.
export function useDiffPick(): [DiffPick | null, Selection] {
  const selection = useStore().selection
  return [useSyncExternalStore(selection.subscribe, selection.getDiff), selection]
}

// useConvoPick is the step the Conversation panel shows when one was picked (null: the picked task's
// step at work), and the selection to change it with.
export function useConvoPick(): [ConvoPick | null, Selection] {
  const selection = useStore().selection
  return [useSyncExternalStore(selection.subscribe, selection.getConvo), selection]
}

// useOpenConversation opens the Conversation panel at a step of run: a task's dwarf or reviewer (the task
// is picked too), or a final review's reviewer (task null), at one of its events if given.
export function useOpenConversation(run: string) {
  const store = useStore()
  return (task: string | null, execution: string, event: number | null = null) => {
    store.selection.pickTask(task, run)
    store.selection.pickConvo({ run, task, execution, event })
    store.openPanel('conversation')
  }
}

// usePageKey is the key of the page shown (its arrangement's): a component re-renders when it changes,
// not on every move.
export function usePageKey(): string {
  const store = useStore()
  return useSyncExternalStore(store.subscribe, () => store.key)
}

// useProjectInScope is the project that a tab with that scope is about (WorkbenchStore.projectInScope); undefined without one.
export function useProjectInScope(scope: Scope | undefined): string | null | undefined {
  const store = useStore()
  return useSyncExternalStore(store.subscribe, () => scope && store.projectInScope(scope))
}

// useAddress is the address shown, read again when it changes.
export function useAddress() {
  const store = useStore()
  return useSyncExternalStore(store.history.subscribe, store.history.current)
}
