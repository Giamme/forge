// What the app asks about a terminal: whether to end it, and what to call it. The same dialog answers wherever it is
// asked from (a tile, its tab, the drawer, the sidebar, the palette): panels/terminal-asks.tsx, one for the page, so
// that it outlives the tile that goes with its terminal.
import { useSyncExternalStore } from 'react'
import { toast } from '@/components/ui/toast'
import { namesOf } from './terminal-names'
import { busyWith, closeTerminal, renameTerminal, type TerminalInfo } from './terminals'

export interface TerminalAsk {
  about: 'end' | 'name'
  session: TerminalInfo
  then?: () => void // once it has been ended
  home?: HTMLElement // where the dialog is drawn: the window it was asked from
}

let asked: TerminalAsk | null = null
const listeners = new Set<() => void>()

function set(next: TerminalAsk | null) {
  asked = next
  listeners.forEach((listener) => listener())
}

export function useTerminalAsk(): TerminalAsk | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => asked,
  )
}

export const answered = () => set(null)

const homeOf = (from?: Element | null) => (from && from.ownerDocument !== document ? from.ownerDocument.body : undefined)

// askEnd ends a terminal: at once when that stops nothing, else after asking.
export function askEnd(session: TerminalInfo, then?: () => void, from?: Element | null) {
  if (busyWith(session)) return set({ about: 'end', session, then, home: homeOf(from) })
  endTerminal(session)
  then?.()
}

// askName asks for a name of the person's own.
export function askName(session: TerminalInfo, from?: Element | null) {
  set({ about: 'name', session, home: homeOf(from) })
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function endTerminal(session: TerminalInfo) {
  closeTerminal(session.id).catch((error: unknown) => toast.add({ title: `${namesOf(session).name} did not end`, description: reason(error), data: { lamp: 'red' } }))
}

export function nameTerminal(session: TerminalInfo, name: string) {
  renameTerminal(session.id, name).catch((error: unknown) => toast.add({ title: `${namesOf(session).name} keeps its name`, description: reason(error), data: { lamp: 'red' } }))
}
