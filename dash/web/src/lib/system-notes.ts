// The choice to show notifications as the system's own too (the bell's list and Settings have it): it is on only
// once the browser allows it, and the browser's answer is read each time the choice is shown. In the app's window on macOS
// and Linux it is the window that shows them, in Forge's name (dash/window/notes.go).
import { useEffect, useReducer, useSyncExternalStore } from 'react'
import { desktop, hearWindow, inDesktop, tellNotes, useDesktop } from './desktop'
import { askForSystem, SYSTEM_KEY, systemPermission, windowNotifies, type SystemPermission } from './notifications'
import { inAppWindow } from './outside'
import { usePref, type PrefsStore } from './prefs'

// inFront says whether the person looks at this window now.
export const inFront = () => document.visibilityState === 'visible' && document.hasFocus()

// tellSystem shows a note as the system's own, when the user chose that and the browser allows it, and answers how to take it
// back. A press on it brings the window to the front, and whoever uses useSystemPress hears of it. Of several windows that
// tell the same note, one shows it.
export function tellSystem(prefs: PrefsStore, note: { id: string; title: string; body?: string }): (() => void) | null {
  if (prefs.get(SYSTEM_KEY) !== true || systemPermission() !== 'granted') return null
  if (windowNotifies()) {
    tellNotes({ show: note })
    return () => tellNotes({ gone: [note.id] })
  }
  try {
    const shown = new Notification(note.title, { body: note.body ?? '', tag: note.id, icon: '/favicon.svg' })
    shown.onclick = () => {
      window.focus()
      press(note.id)
      shown.close()
    }
    return () => shown.close()
  } catch {
    return null // some systems allow notifications only from a service worker: the bell and the title still say it
  }
}

// The note that the person pressed, until someone took it. The press can be what started the app: then nobody is there yet
// who knows the note.
let pressed: string | null = null
const listeners = new Set<() => void>()

function press(id: string | null) {
  pressed = id
  for (const listener of listeners) listener()
}

hearWindow((ask) => {
  if (ask.kind === 'note' && ask.id) press(ask.id)
})

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// useSystemPress calls open with the id of a note that the person pressed, as soon as ready.
export function useSystemPress(ready: boolean, open: (id: string) => void) {
  const id = useSyncExternalStore(subscribe, () => pressed)
  useEffect(() => {
    if (!ready || id === null) return
    press(null)
    open(id)
  }, [ready, id, open])
}

const isBool = (value: unknown): value is boolean => typeof value === 'boolean'

// Whether the system asked the person since this page is here.
let asked = false

export interface SystemNotes {
  on: boolean
  off: boolean // it cannot be turned on here: says has why
  asks: boolean // the system asks the person now
  says: string | null
  choose(on: boolean): Promise<void>
}

export function useSystemNotes(): SystemNotes {
  const [system, setSystem] = usePref(SYSTEM_KEY, false, isBool)
  useDesktop() // the window says when the person has answered
  const [, again] = useReducer((n: number) => n + 1, 0)
  const permission = systemPermission()
  const on = system && permission === 'granted'
  const asks = system && asked && permission === 'default'
  const choose = async (next: boolean) => {
    if (!next) {
      setSystem(false)
      return
    }
    const answer = await askForSystem()
    asked = answer === 'default' && windowNotifies() // the browser's answer is there by now
    setSystem(answer === 'granted' || asked)
    again()
  }
  return { on, off: permission === 'unsupported' || permission === 'denied', asks, says: saysOf(permission, on, asks), choose }
}

function saysOf(permission: SystemPermission, on: boolean, asks: boolean): string | null {
  if (permission === 'denied')
    return windowNotifies() ? 'macOS blocks them for Forge: System Settings can allow them, under Notifications.' : 'The browser blocks them for this page: its site settings can allow them.'
  if (permission === 'unsupported') {
    if (!inDesktop()) return 'This browser has no system notifications.'
    return desktop()?.os === 'linux' ? 'Nothing on this desktop shows notifications: the bell keeps them.' : 'The app’s window shows no system notifications here: the bell keeps them.'
  }
  if (asks) return 'macOS asks you whether Forge may.'
  if (on) return `${inAppWindow() ? 'While the app’s window is not in front.' : 'While this tab is hidden.'} Nothing leaves this computer.`
  return null
}
