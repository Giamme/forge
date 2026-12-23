// Quit, and the first close of the desktop window (workbench/Quit.tsx shows both questions).
import { useSyncExternalStore } from 'react'
import { windowCommand } from './desktop'
import { useSocketState } from './live'
import { usePref, usePrefsLoaded } from './prefs'
import type { TerminalInfo } from './terminals'

// The setting that says the first close of the window was explained.
export const CLOSE_NOTICED_KEY = 'app.close-noticed'

export type Asked = 'quit' | 'close' | null
let asked: Asked = null
const listeners = new Set<() => void>()
export function setAsked(next: Asked) {
  asked = next
  for (const listener of listeners) listener()
}

// askQuit opens the Quit question.
export function askQuit() {
  setAsked('quit')
}

// useCloseWindow is what the window's close key does: the first time, it says that the app keeps
// running and offers Quit; afterwards it closes the window. It closes it at once, too, while nobody knows whether that
// was said (the settings are still on their way) or whether the app runs at all (it does not answer).
export function useCloseWindow(): () => void {
  const [noticed] = usePref(CLOSE_NOTICED_KEY, false, (v): v is boolean => typeof v === 'boolean')
  const loaded = usePrefsLoaded()
  const connection = useSocketState()
  return () => (noticed || !loaded || connection !== 'open' ? windowCommand('close') : setAsked('close'))
}

// terminalWords names the running terminals: "2 terminals (claude, bash)".
export function terminalWords(sessions: TerminalInfo[]): string {
  const names = sessions.map((s) => s.title || s.command[0] || 'a shell')
  const shown = names.length > 4 ? [...names.slice(0, 4), `${names.length - 4} more`] : names
  return `${sessions.length === 1 ? '1 terminal' : `${sessions.length} terminals`} (${shown.join(', ')})`
}

// useAsked is which question is open, if any.
export function useAsked(): Asked {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => asked,
  )
}
