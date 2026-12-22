// The choice to show notifications as the system's own too (the bell's list and Settings have it): it is on only
// once the browser allows it, and the browser's answer is read each time the choice is shown.
import { useState } from 'react'
import { inDesktop } from './desktop'
import { askForSystem, SYSTEM_KEY, systemPermission, type SystemPermission } from './notifications'
import { inAppWindow } from './outside'
import { usePref } from './prefs'

const isBool = (value: unknown): value is boolean => typeof value === 'boolean'

export interface SystemNotes {
  on: boolean
  off: boolean // it cannot be turned on here: says has why
  says: string | null
  choose(on: boolean): Promise<void>
}

export function useSystemNotes(): SystemNotes {
  const [system, setSystem] = usePref(SYSTEM_KEY, false, isBool)
  const [permission, setPermission] = useState<SystemPermission>(systemPermission)
  const on = system && permission === 'granted'
  const choose = async (next: boolean) => {
    if (!next) {
      setSystem(false)
      return
    }
    const answer = await askForSystem()
    setPermission(answer)
    setSystem(answer === 'granted')
  }
  return { on, off: permission === 'unsupported' || permission === 'denied', says: saysOf(permission, on), choose }
}

function saysOf(permission: SystemPermission, on: boolean): string | null {
  if (permission === 'denied') return 'The browser blocks them for this page: its site settings can allow them.'
  if (permission === 'unsupported')
    return inDesktop() ? 'The app’s window shows no system notifications here: the bell keeps them.' : 'This browser has no system notifications.'
  if (on) return `${inAppWindow() ? 'While the app’s window is not in front.' : 'While this tab is hidden.'} Nothing leaves this computer.`
  return null
}
