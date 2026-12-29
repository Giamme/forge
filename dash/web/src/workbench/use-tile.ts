// What a tile's tab, its keys and its menu know of the terminal in it.
import type { IDockviewPanel } from 'dockview-react'
import { useAppStatus, useTopic } from '@/lib/live'
import { namesOf } from '@/lib/terminal-names'
import { sessionOf, type TerminalInfo, type TerminalList } from '@/lib/terminals'
import { terminalOf } from './tiles'

export function useTileSession(panel: string): TerminalInfo | undefined {
  const list = useTopic<TerminalList>('terminals')
  const id = terminalOf(panel)
  return id ? sessionOf(list, id) : undefined
}

// useTileName is what notices, tips and keys call a tile: what tells its terminal from the others now.
export function useTileName(panel: IDockviewPanel): string {
  const session = useTileSession(panel.id)
  return session ? namesOf(session).short : (panel.title ?? panel.id)
}

// useNoTerminal says whether the app opens no terminal now: it is read-only.
export function useNoTerminal(): boolean {
  const list = useTopic<TerminalList>('terminals')
  const status = useAppStatus()
  return list?.read_only ?? status?.read_only ?? false
}
